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
          'earth-local': {
            type: 'image',
            url: '/data/earth-bluemarble-2k.webp',
            coordinates: [
              [-180, 85.051129],
              [180, 85.051129],
              [180, -85.051129],
              [-180, -85.051129],
            ],
          },
        },
        layers: [
          {
            id: 'space-bg',
            type: 'background',
            paint: { 'background-color': '#02040a' },
          },
          {
            id: 'nasa-earth',
            type: 'raster',
            source: 'earth-local',
            paint: { 'raster-fade-duration': 0 },
          },
        ],
      },
      center: [42, 16],
      zoom: 0.48,
      pitch: 10,
      bearing: -8,
    });
    mapRef.current = map;

    map.on('load', () => {
      try {
        map.setProjection({ type: 'globe' });
        const m = map as maplibregl.Map & { setSky?: (s: Record<string, unknown>) => void };
        m.setSky?.({
          'sky-color': '#02040a',
          'sky-horizon-blend': 0.08,
          'horizon-color': '#1e40af',
          'horizon-fog-blend': 0.12,
          'fog-color': '#02040a',
          'fog-ground-blend': 0.0,
          'atmosphere-blend': 0.38,
        });
      } catch {
        // Fallback to flat canvas if WebGL context restricts projection
      }
      setReady(true);
      map.flyTo({
        center: [100.6054, 13.6967],
        zoom: 2.35,
        pitch: 18,
        bearing: -12,
        duration: 5200,
        curve: 1.35,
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
