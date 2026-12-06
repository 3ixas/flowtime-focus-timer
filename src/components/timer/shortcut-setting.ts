// The Mac's single-key shortcuts can be turned off on this device (WCAG 2.2,
// 2.1.4 Character Key Shortcuts): speech input can type a lone letter by
// accident. Shared by the shortcut listener and the row in Settings.

const KEY = "flowtime.singleKeyShortcuts";

/** A Mac, not an iPad, which reports itself as a Mac but with touch. */
export const isMac = () => navigator.userAgent.includes("Macintosh") && navigator.maxTouchPoints === 0;

/** On unless turned off here. Without storage they stay on, as by default. */
export function shortcutsOn(): boolean {
  try {
    return localStorage.getItem(KEY) !== "off";
  } catch {
    return true;
  }
}

/** Returns whether the choice was kept. */
export function setShortcutsOn(on: boolean): boolean {
  try {
    if (on) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, "off");
    return true;
  } catch {
    return false;
  }
}
