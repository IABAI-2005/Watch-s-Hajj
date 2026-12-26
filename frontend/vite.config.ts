import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Emit the list of built static assets so the service worker can precache the
// complete app shell on install (works for direct deep links like /p/<code>).
function swAssetManifestPlugin(): Plugin {
  return {
    name: 'spw-sw-asset-manifest',
    apply: 'build',
    generateBundle(_options, bundle) {
      const files = Object.keys(bundle).filter(
        (fileName) =>
          !fileName.endsWith('.map') &&
          (fileName.endsWith('.js') || fileName.endsWith('.css'))
      );
      this.emitFile({
        type: 'asset',
        fileName: 'sw-manifest.json',
        source: JSON.stringify({ files })
      });
    }
  };
}

// VITE_BASE_PATH lets the same source deploy to a GitHub Pages project subpath
// (e.g. /Watch-s-Hajj/) while local full-stack builds keep serving from "/".
const basePath = process.env.VITE_BASE_PATH || '/';

export default defineConfig({
  base: basePath,
  plugins: [react(), tailwindcss(), swAssetManifestPlugin()],
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://127.0.0.1:3000'
    }
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true
  }
});
