import { defineConfig } from 'vite';

// Relative base so the built game runs from any folder (GitHub Pages, a sub-path, a file server).
export default defineConfig({
  base: './',
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
  preview: { host: '127.0.0.1', port: 4173 },
  build: {
    target: 'es2022',
    outDir: 'dist',
    chunkSizeWarningLimit: 2500,
  },
});
