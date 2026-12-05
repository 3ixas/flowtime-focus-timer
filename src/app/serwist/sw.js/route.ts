import { randomUUID } from "node:crypto";
import { createSerwistRoute } from "@serwist/turbopack";
import { cacheLife } from "next/cache";

// One year, longer than any deploy lives: the worker is built once, at build time.
const YEAR = 31_536_000;

// Builds the service worker from src/sw.ts. It precaches the build's scripts,
// styles and fonts plus the timer route's HTML, so the app opens with no network.
//
// "use cache" is what lets Cache Components prerender this route. Without it the
// build work counts as request-time, and on Vercel the function would rebuild the
// worker on each request with no .next/static to read.
async function buildServiceWorker() {
  "use cache";
  cacheLife({ stale: YEAR, revalidate: YEAR, expire: YEAR + 1 });
  const serwist = createSerwistRoute({
    swSrc: "src/sw.ts",
    // Serwist's default leaves out fonts; next/font self-hosts them here.
    globPatterns: [".next/static/**/*.{js,css,woff2}"],
    // A new revision every build: the HTML names hashed chunks, so a stale copy
    // would point at chunks the new worker no longer holds.
    additionalPrecacheEntries: [{ url: "/", revision: randomUUID() }],
    useNativeEsbuild: true,
  });
  const response = await serwist.GET(new Request("http://localhost/serwist/sw.js"), {
    params: Promise.resolve({ path: "sw.js" }),
  });
  return response.text();
}

export async function GET() {
  return new Response(await buildServiceWorker(), {
    headers: {
      "Content-Type": "application/javascript; charset=utf-8",
      // Never cached on the way, so each deploy's worker reaches the browser.
      "Cache-Control": "no-cache, no-store, must-revalidate",
      // Lets the worker at /serwist/sw.js control the whole app.
      "Service-Worker-Allowed": "/",
    },
  });
}
