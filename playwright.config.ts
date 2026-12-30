import { defineConfig } from '@playwright/test';
const webkit = process.env.LWPDF_WEBKIT === '1';
export default defineConfig({
  // The memory benchmark and simulated pen input use the Chromium DevTools Protocol.
  grepInvert: webkit ? /large PDF benchmark|stylus input/ : undefined,
  testDir: 'tests/browser',
  timeout: 60000,
  expect: { timeout: 15000 },
  workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:4173',
    headless: true,
    viewport: { width: 1180, height: 820 },
    browserName: webkit ? 'webkit' : 'chromium',
    launchOptions: webkit
      ? {}
      : {
          executablePath:
            process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE === ''
              ? undefined
              : (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ?? '/usr/bin/chromium'),
          args: ['--no-sandbox'],
        },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'npm run preview -- --port 4173',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: !process.env.CI,
  },
});
