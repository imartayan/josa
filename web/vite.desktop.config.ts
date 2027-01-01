import baseConfig from './vite.config.ts';

export default {
  ...baseConfig,
  build: {
    ...baseConfig.build,
    outDir: 'dist-desktop',
    emptyOutDir: true,
    copyPublicDir: false,
  },
};
