import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    include: ["tests/**/*.test.ts", "src/**/*.test.{ts,tsx}"],
    // Local dates are part of the rules (a Session belongs to its start day).
    env: { TZ: "Europe/London" },
  },
});
