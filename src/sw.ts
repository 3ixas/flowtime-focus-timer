/// <reference lib="esnext" />
/// <reference lib="webworker" />
import type { PrecacheEntry, SerwistGlobalConfig } from "serwist";
import { Serwist } from "serwist";

declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    // Replaced at build time with the precache manifest.
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}

declare const self: ServiceWorkerGlobalScope;

// The app shell only: precached files are served from the cache, everything
// else goes to the network untouched. No runtime caching, so later API and sync
// requests never get a stale cached answer.
const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  precacheOptions: {
    // On Vercel, Next.js adds ?dpl=<deployment id> to scripts, styles and fonts;
    // the precache holds them without it. A menu command's `action` opens the
    // same precached timer. The rest is Serwist's default.
    ignoreURLParametersMatching: [/^dpl$/, /^action$/, /^utm_/, /^fbclid$/],
  },
  skipWaiting: true,
  clientsClaim: true,
});

serwist.addEventListeners();
