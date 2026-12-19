import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: './tests/e2e',
  globalSetup: ['./tests/synthetic/setup.ts', './tests/e2e/checkElectronExit.ts'],
  workers: 1,
  timeout: 45_000,
  reporter: 'list',
})
