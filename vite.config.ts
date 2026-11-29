import { defineConfig } from 'vitest/config';

export default defineConfig({
  server: { port: 5175 },
  build: { target: 'es2022', sourcemap: false, chunkSizeWarningLimit: 900 },
  test: { environment: 'node', include: ['test/**/*.test.ts'] },
});
