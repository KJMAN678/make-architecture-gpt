import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: './e2e',
  timeout: 40000,
  workers: 1,
  outputDir: '../test-results',
  reporter: 'list',
  use: {
    actionTimeout: 5500,
    locale: 'ja-JP',
    viewport: { width: 1440, height: 960 },
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    launchOptions: { executablePath: process.env.MAG_TEST_CHROME },
  },
})
