import { defineConfig, devices } from "@playwright/test";

const PORT = 3100;

// WebKit only: Flowtime targets Safari on iPhone and Mac. Runs against the
// production build, so `npm run build` comes first.
export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI
    ? [["github"], ["list"], ["html", { open: "never" }]]
    : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
  },
  projects: [
    { name: "iPhone", use: { ...devices["iPhone 15"] } },
    { name: "Mac Safari", use: { ...devices["Desktop Safari"] } },
  ],
  webServer: {
    command: `npm run start -- --port ${PORT}`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
  },
});
