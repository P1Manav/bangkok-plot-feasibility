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
    rollupOptions: {
      output: {
        manualChunks: {
          'react-vendor': ['react', 'react-dom', 'zustand', 'comlink'],
          maplibre: ['maplibre-gl'],
          draw: ['terra-draw', 'terra-draw-maplibre-gl-adapter'],
          turf: ['@turf/turf'],
        },
      },
    },
  },
});
