import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { useAppStore } from '../store/useAppStore';
import { PLOT_PRESETS } from '../utils/presets';
import landingSample from '../utils/landingSample.json';
import { formatNumber } from '../utils/format';

const LazyLandingGlobeHero = lazy(() => import('./LandingGlobeHero'));

function canMountIdleGlobe(): boolean {
  if (typeof window === 'undefined') return false;
  if (!window.matchMedia?.('(min-width: 1024px)').matches) return false;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return false;
  const nav = navigator as Navigator & { connection?: { saveData?: boolean } };
  if (nav.connection?.saveData) return false;
  if ((navigator.hardwareConcurrency ?? 4) < 4) return false;
  try {
    const c = document.createElement('canvas');
    return Boolean(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

export default function LandingPage() {
  const theme = useAppStore((s) => s.theme);
  const setTheme = useAppStore((s) => s.setTheme);
  const openAppView = useAppStore((s) => s.openAppView);
  const hasEnteredApp = useAppStore((s) => s.hasEnteredApp);
  const plotRingLngLat = useAppStore((s) => s.plotRingLngLat);
  const previewCardRef = useRef<HTMLDivElement | null>(null);
  const [mountGlobe, setMountGlobe] = useState(false);

  useEffect(() => {
    if (mountGlobe || !canMountIdleGlobe()) return;
    let idleTimer: number | null = null;
    let idleHandle: number | null = null;
    const trigger = () => {
      if (typeof window.requestIdleCallback === 'function') {
        idleHandle = window.requestIdleCallback(() => setMountGlobe(true), { timeout: 2000 });
      } else {
        setMountGlobe(true);
      }
    };
    const el = previewCardRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      idleTimer = window.setTimeout(trigger, 3600);
    } else {
      const obs = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting)) {
            idleTimer = window.setTimeout(trigger, 3600);
            obs.disconnect();
          }
        },
        { threshold: 0.2 }
      );
      obs.observe(el);
      return () => {
        obs.disconnect();
        if (idleTimer !== null) window.clearTimeout(idleTimer);
        if (idleHandle !== null && typeof window.cancelIdleCallback === 'function') {
          window.cancelIdleCallback(idleHandle);
        }
      };
    }
    return () => {
      if (idleTimer !== null) window.clearTimeout(idleTimer);
      if (idleHandle !== null && typeof window.cancelIdleCallback === 'function') {
        window.cancelIdleCallback(idleHandle);
      }
    };
  }, [mountGlobe]);

  const canResume = hasEnteredApp && plotRingLngLat.length >= 3;
  const p2013 = landingSample.packs[0];
  const p4th = landingSample.packs[1];

  return (
    <div className="landing-page" data-testid="landing-page">
      <header className="landing-nav">
        <a
          href="/"
          className="brand-link"
          onClick={(e) => {
            e.preventDefault();
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
        >
          <span className="brand-mark" aria-hidden="true">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
              <path d="M3 3h10v4H7v6H3V3z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
              <path d="M7 7l6-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </span>
          <span>
            <span className="brand-title">Bangkok Plot Feasibility</span>
            <span className="brand-sub" style={{ display: 'block' }}>
              Phra Khanong · Sukhumvit 81–101/1
            </span>
          </span>
        </a>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            type="button"
            className="btn"
            onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}
            aria-label="Toggle color theme"
          >
            {theme === 'light' ? 'Dark' : 'Light'}
          </button>
          <button
            type="button"
            className="btn primary"
            onClick={() => openAppView()}
            data-testid="landing-nav-launch"
          >
            Open 3D Tool
          </button>
        </div>
      </header>

      <main className="landing-main">
        {/* 1. Hero + architectural 3D massing preview */}
        <section className="landing-hero">
          <div className="landing-hero-copy">
            <div className="landing-eyebrow mono">
              BANGKOK ZONING FEASIBILITY · PHRA KHANONG (SUKHUMVIT SOI 81–101/1)
            </div>
            <h1 className="landing-h1">
              Test Bangkok zoning massing &amp; GFA budgets in 3D before drafting.
            </h1>
            <p className="landing-lead">
              Draw any parcel along Phra Khanong (Sukhumvit Soi 81–101/1), verify road ROW frontages against BMA records, and inspect exact 3D setbacks, 2x road height planes, and concept floorplates in seconds.
            </p>
            <div className="landing-cta-row">
              <button
                type="button"
                className="btn primary landing-cta-main"
                onClick={() => openAppView()}
                data-testid="landing-cta-launch"
              >
                {canResume ? 'Start Fresh Preset' : 'Try the 3D Tool'}
              </button>
              {canResume && (
                <button
                  type="button"
                  className="btn landing-cta-sec"
                  onClick={() => openAppView()}
                  data-testid="landing-resume-btn"
                >
                  Resume your plot
                </button>
              )}
              <a
                href="#app"
                className="landing-quick-link"
                onClick={(e) => {
                  e.preventDefault();
                  openAppView({ presetId: 'soi-6m' });
                }}
              >
                Try 6 m Soi cap demo
              </a>
            </div>
          </div>

          <div
            ref={previewCardRef}
            className="landing-preview-card"
            aria-label="Architectural 3D setback and height-plane diagram"
            onPointerEnter={() => {
              if (!mountGlobe && canMountIdleGlobe()) setMountGlobe(true);
            }}
          >
            <div className="landing-preview-stage">
              <svg viewBox="0 0 360 250" className="landing-iso-svg" role="img" aria-label="Isometric diagram showing parcel setbacks, 2x height plane, and podium plus tower massing">
              <defs>
                <linearGradient id="landRoof" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.92" />
                  <stop offset="100%" stopColor="var(--accent-ink)" stopOpacity="0.96" />
                </linearGradient>
                <linearGradient id="landLeft" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#d97736" stopOpacity="0.88" />
                  <stop offset="100%" stopColor="#9c420b" stopOpacity="0.92" />
                </linearGradient>
                <linearGradient id="landRight" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#f3a46c" stopOpacity="0.82" />
                  <stop offset="100%" stopColor="#c45c1c" stopOpacity="0.88" />
                </linearGradient>
              </defs>
              {/* Road reserve strip */}
              <polygon points="24,185 170,235 205,220 59,170" fill="var(--surface-muted)" stroke="var(--border-strong)" strokeWidth="1" />
              <text x="86" y="205" fill="var(--text-muted)" fontSize="9.5" fontFamily="IBM Plex Mono, monospace">31m BMA ROW</text>

              {/* Plot boundary */}
              <polygon points="64,166 196,212 314,160 182,114" fill="var(--accent-soft)" stroke="var(--accent)" strokeWidth="1.6" strokeDasharray="4 3" />

              {/* Podium slab */}
              <g className="iso-float">
                <polygon points="94,154 188,186 188,162 94,130" fill="url(#landLeft)" stroke="rgba(255,255,255,0.28)" strokeWidth="0.8" />
                <polygon points="188,186 276,147 276,123 188,162" fill="url(#landRight)" stroke="rgba(255,255,255,0.28)" strokeWidth="0.8" />
                <polygon points="94,130 188,162 276,123 182,91" fill="url(#landRoof)" stroke="rgba(255,255,255,0.35)" strokeWidth="0.8" />

                {/* Upper tower mass */}
                <polygon points="122,126 190,149 190,62 122,39" fill="url(#landLeft)" stroke="rgba(255,255,255,0.35)" strokeWidth="0.8" />
                <polygon points="190,149 252,121 252,34 190,62" fill="url(#landRight)" stroke="rgba(255,255,255,0.35)" strokeWidth="0.8" />
                <polygon points="122,39 190,62 252,34 184,11" fill="url(#landRoof)" stroke="rgba(255,255,255,0.45)" strokeWidth="0.9" />
              </g>

              {/* 2x height plane diagonal guide + non-overlapping callout pill */}
              <line x1="24" y1="185" x2="255" y2="28" stroke="var(--pass)" strokeWidth="1.4" strokeDasharray="3 3" />
              <g transform="translate(8, 12)">
                <rect x="0" y="0" width="98" height="18" rx="4" fill="var(--bg-elevated)" fillOpacity="0.92" stroke="var(--pass)" strokeWidth="0.9" />
                <text x="7" y="12.5" fill="var(--pass)" fontSize="9" fontWeight="600" fontFamily="IBM Plex Mono, monospace">2x Height Plane</text>
              </g>
              <line x1="94" y1="30" x2="122" y2="75" stroke="var(--pass)" strokeWidth="1" strokeDasharray="2 2" strokeOpacity="0.7" />
            </svg>
              {mountGlobe && (
                <Suspense fallback={null}>
                  <LazyLandingGlobeHero theme={theme} />
                </Suspense>
              )}
            </div>
            <div className="landing-preview-caption">
              <span>Interactive 3D globe-to-parcel massing · Phra Khanong zoning</span>
            </div>
          </div>
        </section>

        {/* 2. Engine-computed sample comparison */}
        <section className="landing-section" aria-label="Sample parcel metrics">
          <div className="landing-section-head">
            <h2 className="landing-h2">Sample parcel: {landingSample.presetLabel}</h2>
            <span className="mono landing-meta">
              {formatNumber(landingSample.plotAreaSqm)} m² · {landingSample.maxRoadWidthM} m Sukhumvit frontage · {landingSample.nearestStationM} m to Bang Chak BTS
            </span>
          </div>
          <div className="landing-compare-grid">
            <div className="landing-card">
              <div className="landing-card-top">
                <span className="landing-card-title">2013 Enacted · Zone {p2013.zoneCode}</span>
                <span className="badge verified">{p2013.legalStatus}</span>
              </div>
              <div className="landing-metric-row mono">
                <div><span className="metric-k">Base FAR</span><strong>{p2013.baseFar.toFixed(1)}:1</strong></div>
                <div><span className="metric-k">Max Zoning GFA</span><strong>{formatNumber(p2013.maxAllowedGfaSqm)} m²</strong></div>
                <div><span className="metric-k">Concept B GFA</span><strong>{formatNumber(p2013.conceptBGfaSqm)} m²</strong></div>
                <div><span className="metric-k">Envelope Ht</span><strong>{p2013.conceptBHeightM.toFixed(1)} m ({p2013.conceptBFloors}F)</strong></div>
              </div>
            </div>

            <div className="landing-card">
              <div className="landing-card-top">
                <span className="landing-card-title">4th Draft East · Zone {p4th.zoneCode}</span>
                <span className="badge draft">{p4th.legalStatus}</span>
              </div>
              <div className="landing-metric-row mono">
                <div><span className="metric-k">Base FAR</span><strong>{p4th.baseFar.toFixed(1)}:1</strong></div>
                <div><span className="metric-k">Max Zoning GFA</span><strong>{formatNumber(p4th.maxAllowedGfaSqm)} m²</strong></div>
                <div><span className="metric-k">Concept B GFA</span><strong>{formatNumber(p4th.conceptBGfaSqm)} m²</strong></div>
                <div><span className="metric-k">Envelope Ht</span><strong>{p4th.conceptBHeightM.toFixed(1)} m ({p4th.conceptBFloors}F)</strong></div>
              </div>
            </div>
          </div>

          <div className="landing-presets-row">
            <span className="landing-meta">Open straight into a road-derived parcel:</span>
            {PLOT_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                className="btn compact"
                onClick={() => openAppView({ presetId: p.id })}
                data-testid={`landing-preset-${p.id}`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </section>

        {/* 3. How it works (3 steps) */}
        <section className="landing-section">
          <h2 className="landing-h2">How it works</h2>
          <div className="landing-steps-grid">
            <div className="landing-card">
              <div className="landing-step-num mono">01</div>
              <h3 className="landing-h3">Draw or select a plot</h3>
              <p>Sketch a custom polygon directly over Phra Khanong streets and context buildings, or load a preset aligned to real Sukhumvit &amp; soi reserves.</p>
            </div>
            <div className="landing-card">
              <div className="landing-step-num mono">02</div>
              <h3 className="landing-h3">Confirm road ROW edges</h3>
              <p>Edges touching mapped streets inherit BMA ROAD_BMA widths (`verified`) or calibrated estimates (`±m` sensitivity sweep before high-rise unlocks).</p>
            </div>
            <div className="landing-card">
              <div className="landing-step-num mono">03</div>
              <h3 className="landing-h3">Inspect 3D massing &amp; rules</h3>
              <p>Compare Podium, High-Rise, Courtyard, and Maximum Envelope across Condo, Office, Hotel, or Mixed-Use — or print a traceable A4 brief.</p>
            </div>
          </div>
        </section>

        {/* 4. Trust & Scope Limits */}
        <section className="landing-section landing-trust">
          <h2 className="landing-h2">Trust, citations &amp; scope limits</h2>
          <div className="landing-trust-grid">
            <div className="landing-card">
              <h3 className="landing-h3">Geographic &amp; legal scope</h3>
              <p>
                Covers <strong>Phra Khanong (Sukhumvit Soi 81–101/1)</strong> only: enacted Bangkok Comprehensive Plan <strong>B.E. 2556 (ย.7-21)</strong> and the <strong>4th Draft</strong> east/west sub-zones (<strong>ย.10-5</strong> FAR 5.5 / <strong>ย.9-26</strong> West FAR 5.0), approved by Committee on 9 April 2026 and pending final Gazette enactment. Parcels outside mapped bounds are disabled cleanly rather than extrapolated.
              </p>
            </div>
            <div className="landing-card">
              <h3 className="landing-h3">Honesty vocabulary &amp; caveats</h3>
              <p>
                <strong>141 rule parameters</strong> carry verified Thai Gazette/regulation quotes checked automatically at build time. Unresolved legal questions (whole-building vs per-wall setback band, private basement/podium parking FAR exclusion) and engineering assumptions carry visible <span className="badge unverified">unverified</span> or <span className="badge assumption">assumption</span> badges and live delta toggles. Concept feasibility only — not a statutory permit submission.
              </p>
            </div>
          </div>

          <details className="landing-card landing-imago-card" data-testid="landing-imago-card">
            <summary className="landing-imago-head" style={{ cursor: 'pointer', listStyle: 'none' }}>
              <div>
                <h3 className="landing-h3">Global-to-Bangkok context (CC0 IMAGO Pseudo-AuthaGraph) ▾</h3>
                <p className="landing-meta" style={{ margin: '2px 0 0' }}>
                  Equal-area unfolded world projection highlighting Phra Khanong&apos;s OpenFreeMap Liberty + 8,336 Google Open Buildings 2.5D scene (expand to preview).
                </p>
              </div>
              <button
                type="button"
                className="btn compact"
                onClick={(e) => {
                  e.preventDefault();
                  openAppView();
                }}
              >
                Open 3D Globe →
              </button>
            </summary>
            <div className="landing-imago-stage" style={{ marginTop: 10 }}>
              <img
                src="/data/world-imago-cc0.svg"
                width={2048}
                height={887}
                loading="lazy"
                decoding="async"
                alt="Unfolded IMAGO pseudo-AuthaGraph world projection highlighting Thailand and Bangkok"
                className="landing-imago-img"
              />
              <span
                className="landing-imago-pin"
                style={{ left: '26.52%', top: '58.64%' }}
                title="Bangkok · Phra Khanong (13.70°N, 100.61°E)"
              >
                <span className="landing-imago-pin-ring" aria-hidden="true" />
                <span className="landing-imago-pin-label mono">Bangkok 13.7°N</span>
              </span>
            </div>
            <div className="landing-imago-foot mono">
              IMAGO pseudo-AuthaGraph projection SVG by Justinkunimune (Wikimedia Commons, CC0 1.0 Public Domain · Natural Earth borders)
            </div>
          </details>

          <details className="landing-tech-details" data-testid="landing-tech-details">
            <summary>How it&apos;s built &amp; technical specs</summary>
            <div className="landing-tech-body">
              Polygon setback offsetting, height planes, and floor reconciliation run client-side in TypeScript inside a Comlink Web Worker via <code>clipper2-ts</code> projected in <code>EPSG:32647</code> (UTM Zone 47N metres), keeping 320-plot fuzz evaluation under <code>45 ms</code> p95 with zero runtime backend or API keys. 3D rendering combines MapLibre GL JS 5.24 globe projection, bundled NASA Earth Observatory Blue Marble imagery (with optional online GIBS enhancement), OpenFreeMap Liberty vector tiles (with offline local vector fallback), Google Open Buildings 2.5D Temporal (<code>2023-06-30</code>, CC BY 4.0), BMA <code>ROAD_BMA</code> road widths calibrated via Leave-One-Out Cross-Validation (<code>MAE 0.93 m</code>), and a lazy-loaded <code>three.js</code> soft-shadow architectural site layer. Automated build verification runs <code>verify:quotes</code>, semantic <code>build:presets</code>, 45 Vitest specs, and 9 Playwright WebGL E2E suites.
            </div>
          </details>

          <footer className="landing-build-footer mono" data-testid="build-stamp">
            <span>Build {__BUILD_SHA__}</span>
            <span>·</span>
            <span>{__BUILD_DATE__}</span>
            <span>·</span>
            <span>Free CC0 / CC BY 4.0 / ODbL / NASA Public Domain sources · Concept feasibility only</span>
          </footer>
        </section>
      </main>
    </div>
  );
}
