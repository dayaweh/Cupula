import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: [
      'packages/domain/src/recurrence.test.ts',
      'packages/domain/src/calendar-time.test.ts',
      'packages/domain/src/finance/{money,months,card,balances,budgets,categories,account-balance,recurrences,reports}.test.ts',
      'packages/domain/src/habits/{stats,schedule}.test.ts',
      'packages/domain/src/goals/progress.test.ts',
      'packages/domain/src/people/{dates,cadence,contact}.test.ts',
      'packages/domain/src/projects/{progress,status,roles}.test.ts',
      'packages/domain/src/travel/{budget,rates,dates,status}.test.ts',
      'packages/domain/src/dreams/{horizon,status,revisit}.test.ts',
    ],
    environment: 'node',
    setupFiles: ['test-support/fixed-clock.setup.ts', 'test-support/network-guard.setup.ts'],
    testTimeout: 20_000,
  },
});
