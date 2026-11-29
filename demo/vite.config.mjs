import { defineConfig } from '../node_modules/vite/dist/node/index.js';
import { resolve } from 'node:path';

// Capture-only config: the video uses PNG samples, so the unavailable PDF runtime
// is replaced by a stub. Fonts fall back to the app's system font stack.
export default defineConfig({
  server: { host: '127.0.0.1', port: 5175, strictPort: true },
  resolve: { alias: [
    { find: /^@fontsource-variable\/.*/, replacement: resolve('demo/video/empty.css') },
    { find: /^pdfjs-dist(?:\/.*)?$/, replacement: resolve('demo/video/pdf-stub.js') },
  ] },
});
