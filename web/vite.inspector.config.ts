import path from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    target: 'es2022',
    outDir: 'dist-engine',
    emptyOutDir: false,
    copyPublicDir: false,
    lib: {
      entry: path.resolve(import.meta.dirname, 'src/inspector.ts'),
      formats: ['es'],
      fileName: () => 'josa-inspector.mjs',
    },
    rolldownOptions: {
      output: {
        codeSplitting: false,
      },
    },
  },
});
