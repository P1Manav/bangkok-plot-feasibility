import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  worker: {
    format: 'es',
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    // MapLibre GL JS (lazy-loaded into its own async chunk) is ~1,054 kB minified (~285 kB gzip)
    // and cannot be sub-split further without losing WebGL shader workers; keeping warning limit at
    // 1,100 kB documents this intentional third-party ceiling while keeping the main entry < 500 kB.
    chunkSizeWarningLimit: 1100,
    rollupOptions: {
      output: {
        manualChunks(id) {
          const nid = id.replace(/\\/g, '/');
          if (
            nid.includes('/node_modules/react/') ||
            nid.includes('/node_modules/react-dom/') ||
            nid.includes('/node_modules/zustand/') ||
            nid.includes('/node_modules/comlink/')
          ) {
            return 'react-vendor';
          }
          if (nid.includes('/node_modules/maplibre-gl/')) return 'maplibre';
          if (
            nid.includes('/node_modules/terra-draw/') ||
            nid.includes('/node_modules/terra-draw-maplibre-gl-adapter/')
          ) {
            return 'draw';
          }
          if (nid.includes('/node_modules/@turf/')) return 'turf';
          if (nid.includes('/node_modules/proj4/')) return 'geo-proj';
          if (nid.includes('/rules/plan')) return 'rules-data';
        },
      },
    },
  },
});
