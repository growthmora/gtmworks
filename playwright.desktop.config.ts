import { randomBytes } from 'node:crypto';
import { defineConfig } from '@playwright/test';

// The Desktop program (#5782), started as a person starts it: `npm ci --prefix desktop`, then `npm run test:desktop`, under a
// display (`xvfb-run -a` where there is none). `stand-in` needs nothing else and is run on the packaged program on Windows
// too; `installs` starts two whole test installs, lanes 0 and 1 (tests/lane.mjs), which .github/workflows/desktop.yml and
// desktop/README.md say how to make first.
process.env.GTMWORKS_TEST_RUN ||= randomBytes(8).toString('hex');
export default defineConfig({
  testDir: './desktop/tests',
  timeout: 60000,
  expect: { timeout: 10000 },
  workers: 4,
  retries: 0,
  outputDir: 'test-results/desktop',
  reporter: [['list'], ['html', { outputFolder: 'playwright-report/desktop', open: 'never' }], ...(process.env.CI ? [['github'] as const] : [])],
  projects: [
    { name: 'stand-in', testMatch: /(program|waiting|updates)\.spec\.ts/, fullyParallel: true },
    { name: 'installs', testMatch: 'installs.spec.ts', workers: 1, timeout: 600000 },
  ],
});
