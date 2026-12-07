import { defineConfig } from '@playwright/test';

// The permanent acceptance test "THE SIGNAL BELOW" (docs/catalog/requests/acceptance-signal-below-2026-12-07.md).
// It builds a three-mission campaign through the visible editor, one spec per step, each spec
// saving a backup (.sfm) through the app's Backup button into .agents/acceptance/ and the next
// spec opening it again with Open → Import. The normal suite (playwright.config.ts) never runs these.
//
// Build and serve your own copy first, then run with SFM_PORT, for example:
//   npx vite build --bypass-lock --outDir .agents/acceptance/dist
//   npx vite preview --outDir .agents/acceptance/dist --port 5267 --strictPort --bypass-lock
//   SFM_PORT=5267 npx playwright test -c playwright.acceptance.config.ts --output=.agents/acceptance/pw-out
// Browser settings are the main config's.
const port = Number(process.env.SFM_PORT ?? 5267);

export default defineConfig({
  testDir: 'tests/acceptance',
  // Building a mission by hand takes many minutes; each spec sets its own longer limit where it needs one.
  timeout: 20 * 60_000,
  expect: { timeout: 10_000 },
  workers: 1,
  // The specs depend on each other's backups, so they run in file order and never in parallel.
  fullyParallel: false,
  reporter: [['list']],
  use: {
    channel: 'chrome',
    headless: true,
    viewport: { width: 1600, height: 940 },
    baseURL: `http://localhost:${port}`,
    acceptDownloads: true,
    // A click on something that never appears fails after a minute instead of waiting for the whole test.
    actionTimeout: 60_000,
  },
  webServer: {
    command: `npx vite preview --outDir ${process.env.SFM_DIST ?? '.agents/acceptance/dist'} --port ${port} --strictPort`,
    url: `http://localhost:${port}`,
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
