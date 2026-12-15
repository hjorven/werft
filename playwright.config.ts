import { defineConfig, devices } from '@playwright/test';

// WebKit laeuft in der CI (npx playwright install --with-deps). Lokal ohne WebKit: E2E_NO_WEBKIT=1.
const webkit = !process.env.E2E_NO_WEBKIT;
// Firefox ebenso nur, wenn installiert (CI). Lokal ohne Firefox: E2E_NO_FIREFOX=1.
const firefox = !process.env.E2E_NO_FIREFOX;
const ffGl = { launchOptions: { firefoxUserPrefs: { 'webgl.force-enabled': true } } };
const swiftshader = { launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } };

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: { baseURL: 'http://localhost:4173', trace: 'off' },
  webServer: { command: 'npm run preview -- --strictPort', url: 'http://localhost:4173', reuseExistingServer: true, timeout: 60_000 },
  projects: [
    { name: 'pc', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 }, ...swiftshader } },
    { name: 'tablet', use: { ...devices['Desktop Chrome'], viewport: { width: 820, height: 1180 }, hasTouch: true, ...swiftshader } },
    { name: 'phone', use: { ...devices['Pixel 7'], ...swiftshader } },
    { name: 'phone-flat', use: { ...devices['Desktop Chrome'], viewport: { width: 844, height: 390 }, hasTouch: true, ...swiftshader } },
    ...(webkit ? [
      { name: 'iphone-webkit', use: { ...devices['iPhone 15'] } },
      { name: 'ipad-webkit', use: { ...devices['iPad (gen 7)'] } },
    ] : []),
    ...(firefox ? [
      { name: 'pc-firefox', use: { ...devices['Desktop Firefox'], viewport: { width: 1440, height: 900 }, ...ffGl } },
      { name: 'phone-firefox', use: { ...devices['Desktop Firefox'], viewport: { width: 412, height: 860 }, hasTouch: true, ...ffGl } },
    ] : []),
  ],
});
