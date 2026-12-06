import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Workflow's own routes live under /.well-known/workflow/; a Next.js proxy
// (formerly middleware) running on them breaks every Alert run. Flowtime has
// no proxy yet: whichever slice adds one must keep them out of its matcher.
const PROXY_FILES = ["proxy.ts", "src/proxy.ts", "middleware.ts", "src/middleware.ts"];

describe("Next.js proxy", () => {
  it("never runs on Workflow's routes", () => {
    for (const file of PROXY_FILES.filter((path) => existsSync(path))) {
      const source = readFileSync(file, "utf8");
      expect(source, `${file} must export a matcher`).toMatch(/matcher/);
      expect(source, `${file}'s matcher must exclude .well-known/workflow/`).toMatch(/\.well-known\/workflow\//);
    }
  });
});
