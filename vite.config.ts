import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: './',
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: false,
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          const norm = id.replace(/\\/g, '/');
          if (norm.includes('/node_modules/three/')) {
            return 'vendor-three';
          }
          if (
            norm.includes('/node_modules/react/') ||
            norm.includes('/node_modules/react-dom/') ||
            norm.includes('/node_modules/scheduler/') ||
            norm.includes('/node_modules/zustand/')
          ) {
            return 'vendor-react';
          }
          if (norm.includes('/src/content/floors/')) {
            return 'floors-data';
          }
          if (norm.endsWith('/src/ui/Modals.tsx')) {
            return 'ui-modals';
          }
          if (norm.includes('/src/audio/')) {
            return 'audio-engine';
          }
          return undefined;
        },
      },
    },
  },
});
