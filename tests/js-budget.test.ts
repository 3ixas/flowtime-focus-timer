import { describe, expect, it } from "vitest";
import { BUDGET_BYTES, gzippedSize, measure, routeScripts } from "../scripts/check-js-budget.ts";

const html = `<!DOCTYPE html><html><head>
<link rel="preload" as="script" fetchPriority="low" href="/_next/static/chunks/a.js"/>
<link rel="stylesheet" href="/_next/static/chunks/style.css"/>
<link rel="preload" as="font" href="/_next/static/media/font.woff2"/>
</head><body>
<script src="/_next/static/chunks/a.js" async=""></script>
<script src="/_next/static/chunks/b.js" async=""></script>
<script src="/_next/static/chunks/polyfill.js" noModule=""></script>
<script src="https://example.com/outside.js"></script>
<script>self.__next_f.push([1,""])</script>
</body></html>`;

describe("routeScripts", () => {
  it("lists each first-party script once and skips noModule, CSS and fonts", () => {
    expect(routeScripts(html)).toEqual([
      "/_next/static/chunks/a.js",
      "/_next/static/chunks/b.js",
    ]);
  });

  it("strips the deployment query Next.js adds on Vercel", () => {
    const withDeploymentId = html.replaceAll(".js\"", ".js?dpl=dpl_123\"");
    expect(routeScripts(withDeploymentId)).toEqual([
      "/_next/static/chunks/a.js",
      "/_next/static/chunks/b.js",
    ]);
  });
});

describe("measure", () => {
  const files: Record<string, Uint8Array> = {
    "/_next/static/chunks/a.js": new TextEncoder().encode("a".repeat(1000)),
    "/_next/static/chunks/b.js": new TextEncoder().encode("let b = 1;"),
  };
  const read = (url: string) => files[url];
  const expected =
    gzippedSize(files["/_next/static/chunks/a.js"]) +
    gzippedSize(files["/_next/static/chunks/b.js"]);

  it("sums the gzipped size of the route's scripts", () => {
    const result = measure(html, read);
    expect(result.total).toBe(expected);
    expect(result.withinBudget).toBe(true);
  });

  it("passes at exactly the budget and fails one byte over", () => {
    expect(measure(html, read, expected).withinBudget).toBe(true);
    expect(measure(html, read, expected - 1).withinBudget).toBe(false);
  });

  it("refuses a page with no scripts rather than passing it", () => {
    expect(() => measure("<html></html>", read)).toThrow(/No route scripts/);
  });

  it("uses the spec's 150 kB bar", () => {
    expect(BUDGET_BYTES).toBe(150_000);
  });
});
