import { fileURLToPath } from 'node:url';
import { defineConfig, mergeConfig } from 'vite';
import baseConfig from './vite.config.ts';

export default mergeConfig(
  baseConfig,
  defineConfig({
    base: '/Cupula/',
    resolve: {
      alias: {
        vitest: fileURLToPath(new URL('./src/demo/vitest.ts', import.meta.url)),
      },
    },
    build: {
      outDir: 'dist-demo',
      manifest: false,
      rolldownOptions: {
        input: fileURLToPath(new URL('./demo.html', import.meta.url)),
      },
    },
  }),
);
