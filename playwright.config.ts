import { defineConfig } from '@playwright/test';

// End-to-end tests run the built app (npm run build) in the installed Google
// Chrome, one test at a time. Each test gets a fresh browser profile, so
// IndexedDB starts empty. SFM_PORT picks another port, so two copies of the
// project can run their tests at the same time.
const port = Number(process.env.SFM_PORT ?? 5191);

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  workers: 1,
  reporter: [['list']],
  use: {
    channel: 'chrome',
    headless: true,
    viewport: { width: 1600, height: 940 },
    baseURL: `http://localhost:${port}`,
    acceptDownloads: true,
  },
  webServer: {
    command: `npx vite preview --port ${port} --strictPort`,
    url: `http://localhost:${port}`,
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
