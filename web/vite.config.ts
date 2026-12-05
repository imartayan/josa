import path from 'node:path';
import { defineConfig } from 'vite';

const coreDist = path.resolve(import.meta.dirname, '../core/build/dist/js/productionLibrary');

export default defineConfig({
  base: './',
  resolve: {
    alias: {
      'josa-core': path.join(coreDist, 'josa-core.mjs'),
    },
  },
  server: {
    fs: {
      allow: [path.resolve(import.meta.dirname, '..')],
    },
  },
  worker: {
    format: 'es',
  },
  build: {
    target: 'es2022',
  },
});
