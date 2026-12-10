import { defineConfig } from 'vite';

// base './' keeps the build portable: works on GitHub Pages sub-paths and Netlify alike.
export default defineConfig({
  base: './',
  build: { target: 'es2020', assetsInlineLimit: 0 },
  test: { include: ['tests/unit/**/*.test.ts'], environment: 'node' },
} as never);
