import { defineConfig } from '@playwright/test';

// End-to-end tests run the built app (npm run build) in the installed Google
// Chrome, one test at a time. Each test gets a fresh browser profile, so
// IndexedDB starts empty.
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  workers: 1,
  reporter: [['list']],
  use: {
    channel: 'chrome',
    headless: true,
    viewport: { width: 1600, height: 940 },
    baseURL: 'http://localhost:5191',
    acceptDownloads: true,
  },
  webServer: {
    command: 'npx vite preview --port 5191 --strictPort',
    url: 'http://localhost:5191',
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
