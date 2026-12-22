import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: [
      'packages/*/src/**/*.test.ts',
      'apps/*/src/**/*.test.ts',
      'tests/{integration,regression,security,performance}/**/*.test.ts',
    ],
    environment: 'node',
  },
});
