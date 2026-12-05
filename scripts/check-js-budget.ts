// Fails the build when the timer route's JavaScript is over budget.
// Measures what a browser loads for the route's first view: every script the
// prerendered HTML references, gzipped. `noModule` scripts are skipped because
// the browsers Flowtime supports (Safari on iPhone and Mac) never run them.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

// 150 kB, decimal: the bar in the spec's Quality gates (#20, decision 7).
export const BUDGET_BYTES = 150_000;

// The timer route. Its prerendered HTML lists the scripts it loads.
const ROUTE_HTML = join(".next", "server", "app", "index.html");

const TAG = /<(script|link)\b[^>]*>/gi;
const ATTR = (name: string) => new RegExp(`\\b${name}=["']([^"']*)["']`, "i");

export function routeScripts(html: string): string[] {
  const found = new Set<string>();
  for (const [tag, kind] of html.matchAll(TAG)) {
    const isScript = kind.toLowerCase() === "script";
    if (isScript && /\bnomodule\b/i.test(tag)) continue;
    if (!isScript && ATTR("as").exec(tag)?.[1] !== "script") continue;
    // Drop any query: with a deployment ID (Vercel), Next.js appends ?dpl=<id>.
    const url = ATTR(isScript ? "src" : "href").exec(tag)?.[1]?.split("?")[0];
    if (url?.startsWith("/_next/static/") && url.endsWith(".js")) found.add(url);
  }
  return [...found].sort();
}

export function gzippedSize(source: Uint8Array): number {
  return gzipSync(source).byteLength;
}

export interface BudgetResult {
  files: { url: string; bytes: number }[];
  total: number;
  withinBudget: boolean;
}

export function measure(
  html: string,
  read: (url: string) => Uint8Array,
  budget = BUDGET_BYTES,
): BudgetResult {
  const files = routeScripts(html).map((url) => ({
    url,
    bytes: gzippedSize(read(url)),
  }));
  if (files.length === 0) {
    throw new Error("No route scripts found: the HTML or the build layout changed.");
  }
  const total = files.reduce((sum, file) => sum + file.bytes, 0);
  return { files, total, withinBudget: total <= budget };
}

const kB = (bytes: number) => `${(bytes / 1000).toFixed(1)} kB`;

if (import.meta.main) {
  let html: string;
  try {
    html = readFileSync(ROUTE_HTML, "utf8");
  } catch {
    console.error(
      `JS budget: ${ROUTE_HTML} not found. Run next build first; if the timer route is no longer prerendered, update this check.`,
    );
    process.exit(1);
  }
  const result = measure(html, (url) =>
    readFileSync(join(".next", url.slice("/_next/".length))),
  );
  for (const file of result.files) console.log(`  ${kB(file.bytes).padStart(9)}  ${file.url}`);
  const summary = `JS budget: timer route ${kB(result.total)} gzipped of ${kB(BUDGET_BYTES)}`;
  if (!result.withinBudget) {
    console.error(`${summary}. Over budget by ${kB(result.total - BUDGET_BYTES)}.`);
    process.exit(1);
  }
  console.log(`${summary}.`);
}
