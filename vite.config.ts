import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// Everything the editor needs is bundled locally (fonts, textures) so the app
// works offline and can be inlined into one HTML file by tools/single-file.mjs.
export default defineConfig({
  plugins: [react()],
  base: './',
  build: {
    outDir: 'dist',
    // Inline every picture and font as a data: URL so one HTML file is enough.
    assetsInlineLimit: 100_000_000,
    cssCodeSplit: false,
    sourcemap: false,
  },
  server: { port: 5190, strictPort: true },
  preview: { port: 5191, strictPort: true },
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
});
