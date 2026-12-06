import { useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';

interface Props {
  theme: 'light' | 'dark';
}

export default function LandingGlobeHero({ theme }: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;

    const map = new maplibregl.Map({
      container: el,
      interactive: false,
      attributionControl: false,
      style: {
        version: 8,
        sources: {
          nasa: {
            type: 'raster',
            tiles: [
              'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_NextGeneration/default/GoogleMapsCompatible_Level8/{z}/{y}/{x}.jpeg',
            ],
            tileSize: 256,
            maxzoom: 8,
          },
        },
        layers: [
          {
            id: 'space-bg',
            type: 'background',
            paint: { 'background-color': theme === 'dark' ? '#070b14' : '#0f172a' },
          },
          {
            id: 'nasa-earth',
            type: 'raster',
            source: 'nasa',
          },
        ],
      },
      center: [32, 18],
      zoom: 1.55,
      pitch: 14,
      bearing: -10,
    });
    mapRef.current = map;

    map.on('load', () => {
      try {
        map.setProjection({ type: 'globe' });
        const m = map as maplibregl.Map & { setSky?: (s: Record<string, unknown>) => void };
        m.setSky?.({
          'sky-color': '#09111f',
          'horizon-color': '#38bdf8',
          'atmosphere-blend': 0.9,
          'sky-horizon-blend': 0.65,
        });
      } catch {
        // Fallback to flat canvas if WebGL context restricts projection
      }
      setReady(true);
      map.flyTo({
        center: [100.6054, 13.6967],
        zoom: 3.85,
        pitch: 24,
        bearing: -16,
        duration: 5200,
        curve: 1.4,
        essential: false,
      });
    });

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, [theme]);

  return (
    <div
      ref={containerRef}
      className={`landing-globe-canvas ${ready ? 'is-ready' : ''}`}
      data-testid="landing-globe-hero"
      aria-hidden="true"
    />
  );
}
