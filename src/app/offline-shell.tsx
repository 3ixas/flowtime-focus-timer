"use client";

import { useEffect } from "react";

// Installs the service worker that precaches the app shell, and asks the
// browser to keep this origin's storage (the local store lives in IndexedDB) so
// Safari doesn't evict it. Renders nothing.
export function OfflineShell() {
  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/serwist/sw.js", { scope: "/", updateViaCache: "none" })
        .catch((error: unknown) => console.error("Service worker registration failed", error));
    }
    requestPersistentStorage().catch((error: unknown) =>
      console.error("Persistent storage request failed", error),
    );
  }, []);
  return null;
}

async function requestPersistentStorage() {
  const storage = navigator.storage;
  if (!storage?.persist || !storage.persisted || (await storage.persisted())) return;
  await storage.persist();
}
