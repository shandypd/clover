import { defineConfig } from 'vitest/config'

/**
 * Moments from real use in a real browser, on the app in dist/ and the dev app in dist-dev/. Run
 * `pnpm build` and `pnpm build:dev` first. The files run
 * side by side, so add a moment to the file of its subject, and split one that grows much longer.
 */
export default defineConfig({
  test: { include: ['e2e/**/*.test.ts'], testTimeout: 30_000, hookTimeout: 30_000 },
})
