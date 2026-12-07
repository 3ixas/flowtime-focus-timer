/// <reference lib="esnext" />
/// <reference lib="webworker" />
import type { PrecacheEntry, SerwistGlobalConfig } from "serwist";
import { Serwist } from "serwist";
import { notificationOf } from "@/lib/alerts/push";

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

// Alerts arrive as Declarative Web Push, which Safari shows without this
// worker. This is the fallback: a browser without declarative push hands the
// same message here, and Safari hands a `mutable` one here first, showing its
// own copy only if none is shown. Either way exactly one notification shows.
self.addEventListener("push", (event) => {
  let data: unknown = null;
  try {
    data = event.data?.json();
  } catch {
    // Not JSON: not one of ours.
  }
  const notification = notificationOf(data);
  if (!notification) return;
  event.waitUntil(
    self.registration.showNotification(notification.title, {
      body: notification.body,
      silent: notification.silent,
      data: { navigate: notification.navigate },
    }),
  );
});

// A tap on a notification this worker showed opens the app, which lands on the
// current state. (A declarative one navigates without this.)
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.navigate ?? "/", self.location.origin);
  // Only this app: a payload never sends the tap elsewhere.
  if (url.origin !== self.location.origin) url.href = self.location.origin;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const open = windows.find((client) => new URL(client.url).origin === url.origin);
      if (open) await open.focus();
      else await self.clients.openWindow(url.href);
    })(),
  );
});
