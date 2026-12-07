import { fileURLToPath } from "node:url";
import { workflow } from "@workflow/vitest";
import { defineConfig } from "vitest/config";

// The Alert service against a local Supabase (`supabase start`) and a fake
// push endpoint, with the Alert workflow running in-process.
export default defineConfig({
  plugins: [workflow()],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    include: ["tests/**/*.integration.test.ts"],
    testTimeout: 60_000,
    hookTimeout: 60_000,
    // One file at a time: they share the local Supabase.
    fileParallelism: false,
    // The fake push endpoint's certificate is self-signed.
    env: { NODE_TLS_REJECT_UNAUTHORIZED: "0" },
  },
});
