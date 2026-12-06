import path from 'node:path';
import { defineConfig } from 'vite';

const coreDist = path.resolve(import.meta.dirname, '../core/build/dist/js/productionLibrary');

export default defineConfig({
  resolve: {
    alias: {
      'josa-core': path.join(coreDist, 'josa-core.mjs'),
    },
  },
  build: {
    target: 'es2022',
    outDir: 'dist-engine',
    emptyOutDir: true,
    copyPublicDir: false,
    lib: {
      entry: path.resolve(import.meta.dirname, 'src/engine.ts'),
      formats: ['es'],
      fileName: () => 'josa-engine.mjs',
    },
    rolldownOptions: {
      output: {
        codeSplitting: false,
      },
    },
  },
});
