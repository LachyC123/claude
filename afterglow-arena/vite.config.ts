import { defineConfig } from 'vite';
export default defineConfig({
  root: '.',
  build: { outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 1500 },
  server: { host: true },
});
