import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    target: 'es2020',
    outDir: 'dist',
    sourcemap: false,
  },
  worker: {
    format: 'es',
  },
  test: {
    // tests/style.test.ts reads the style sheet, which is empty in tests otherwise
    css: true,
  },
});
