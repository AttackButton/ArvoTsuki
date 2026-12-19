import { defineConfig } from 'vitest/config'
export default defineConfig({
  test: {
    globalSetup: './tests/synthetic/setup.ts',
    exclude: ['node_modules/**', 'dist/**', 'release/**', 'tests/e2e/**'],
    environment: 'jsdom',
  },
})
