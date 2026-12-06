import { withSerwist } from "@serwist/turbopack";
import type { NextConfig } from "next";
import { withWorkflow } from "workflow/next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

// Serwist keeps esbuild, which bundles the service worker at build time, out of
// the server bundle. Workflow compiles the Alert workflows ("use workflow",
// "use step") and serves their routes under /.well-known/workflow/.
export default withWorkflow(withSerwist(nextConfig));
