import { defineConfig } from 'vite';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const __dirname = fileURLToPath(new URL('.', import.meta.url));

// Served by GitHub Pages at https://uinmgmapp.github.io/assets/ (same site as the portal,
// so the portal's sign-in carries over).
export default defineConfig({
  root: resolve(__dirname, 'src'),
  base: '/assets/',
  build: {
    outDir: resolve(__dirname, 'dist'),
    emptyOutDir: true,
    sourcemap: false,
    assetsDir: 'static',
  },
});
