import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    testTimeout: 60_000,
    hookTimeout: 60_000,
    projects: [
      {
        test: {
          name: 'node',
          include: [
            'packages/*/src/**/*.test.ts',
            'apps/server/src/**/*.test.ts',
            'scripts/**/*.test.ts',
            'test-support/**/*.test.ts',
          ],
          exclude: ['packages/ui/**', '**/node_modules/**'],
          environment: 'node',
          setupFiles: ['test-support/fixed-clock.setup.ts', 'test-support/network-guard.setup.ts'],
          testTimeout: 60_000,
          hookTimeout: 60_000,
        },
      },
      {
        plugins: [react()],
        test: {
          name: 'web',
          include: [
            'packages/ui/src/**/*.test.{ts,tsx}',
            'packages/editor/src/**/*.test.tsx',
            'packages/i18n/src/**/*.test.tsx',
            'apps/web/src/**/*.test.{ts,tsx}',
          ],
          environment: 'jsdom',
          setupFiles: [
            'test-support/fixed-clock.setup.ts',
            'test-support/network-guard.setup.ts',
            'packages/ui/src/test/setup.ts',
          ],
          testTimeout: 60_000,
          hookTimeout: 60_000,
        },
      },
    ],
  },
});
