import { randomUUID } from "node:crypto";
import { defineConfig, devices } from "@playwright/test";

const port = 3100;
const baseURL = `http://127.0.0.1:${port}`;

/**
 * Browser-test foundation. Latest desktop Chrome only, per MVP decision D011.
 */
export default defineConfig({
  testDir: "./tests/e2e",
  // Headless WebGL scenes under full parallelism need headroom beyond the
  // 30s default; the readiness gate waits for the correct active camera.
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: "list",
  // Stability mitigation after the Prompt 6 acceptance round-1 timeouts at
  // download.saveAs. Working hypothesis: uncapped workers run several
  // software-WebGL Chromiums at once and, on a cold, contended machine, the
  // heaviest export tests exhaust their budget. The original failure was NOT
  // directly reproduced locally (renderer-starvation, parallel-download and
  // CPU-saturation probes all completed), so this is a contention-reducing
  // mitigation — not a proven root cause — chosen over retries, looser
  // tolerances or higher timeouts.
  workers: 2,
  use: {
    ...devices["Desktop Chrome"],
    channel: "chrome",
    baseURL,
  },
  webServer: {
    // Reusing a developer's server bypasses these overrides. File settings
    // take precedence over the environment, so each run gets a fresh path.
    command: `npm run start -- --port ${port}`,
    url: baseURL,
    reuseExistingServer: false,
    env: {
      PROVIDER_SETTINGS_PATH: `test-results/e2e-provider-settings-${randomUUID()}.json`,
      IMAGE_PROVIDER: "mock",
      ARK_API_KEY: "",
      DASHSCOPE_API_KEY: "",
      DASHSCOPE_BASE_URL: "",
      SEEDREAM_MODEL: "",
      SEEDREAM_SIZE: "",
    },
    timeout: 180_000,
  },
});
