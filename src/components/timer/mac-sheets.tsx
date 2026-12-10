// The Mac's extras (DESIGN.md, Mac): the shortcut list, the login-item step
// and Float. Loaded with the timer's sheets, so the timer's first load stays
// within its budget.
import { useEffect, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useDismissableSheet } from "./dismissable-sheet";
import { isMac, shortcutsOn } from "./shortcut-setting";

export type Shortcut = "primary" | "history" | "shortcuts";

/**
 * Single-key shortcuts (DESIGN.md, Mac): Space, H and ?, with no modifier and
 * never while typing in a field, on a Mac, unless turned off in Settings. An
 * open sheet keeps its keys: Escape closes the dismissable ones itself.
 * Returns a function that stops listening.
 */
export function listenForShortcuts(view: Window, onShortcut: (key: Shortcut) => void) {
  if (!isMac()) return () => {};
  const listener = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
    // Read on each key, so turning them off applies in every window at once.
    if (!shortcutsOn()) return;
    // The Float window is another document: no `instanceof Element` across them.
    const target = event.target as Element;
    if (target.closest?.("input, textarea, select, [contenteditable]")) return;
    if ((target.ownerDocument ?? document).querySelector("dialog[open]")) return;
    if (event.key === " ") {
      // On a focused button, Space presses that button.
      if (target.closest?.("button, a")) return;
      event.preventDefault();
      onShortcut("primary");
    } else if (event.key === "h" || event.key === "H") {
      onShortcut("history");
    } else if (event.key === "?") {
      onShortcut("shortcuts");
    }
  };
  view.addEventListener("keydown", listener);
  return () => view.removeEventListener("keydown", listener);
}

const SHORTCUTS: [key: string, does: string][] = [
  ["Space", "The main button"],
  ["H", "History"],
  ["Esc", "Close a sheet"],
  ["?", "These shortcuts"],
];

/** The shortcut list, opened by "?". */
export function ShortcutsSheet({ onClose }: { onClose: () => void }) {
  return (
    <InfoSheet id="shortcuts-title" title="Keyboard shortcuts" onClose={onClose}>
      <dl className="my-5 flex flex-col">
        {SHORTCUTS.map(([key, does]) => (
          <div key={key} className="flex min-h-11 items-center justify-between gap-4 text-base">
            <dt>{does}</dt>
            <dd>
              <kbd className="inline-flex h-7 min-w-7 items-center justify-center rounded-lg border border-line px-2 font-sans text-[15px] font-medium">
                {key}
              </kbd>
            </dd>
          </div>
        ))}
      </dl>
    </InfoSheet>
  );
}

/** Suggests opening the Dock app at login, once: shown, it isn't offered again. */
export function LoginItemSheet({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    try {
      localStorage.setItem(LOGIN_ITEM_OFFERED, "1");
    } catch {
      // Not offered again this time anyway; offerLoginItem finds no storage.
    }
  }, []);
  return (
    <InfoSheet id="login-item-title" title="Open Flowtime at login" onClose={onClose}>
      <ol className="my-5 flex list-decimal flex-col gap-2 pl-5 text-base">
        <li>Control-click Flowtime in the Dock.</li>
        <li>Choose Options, then Open at Login.</li>
      </ol>
    </InfoSheet>
  );
}

/** A dismissable sheet of words or steps, closed by its one button: Done unless named. */
export function InfoSheet({
  id,
  title,
  done = "Done",
  onClose,
  children,
}: {
  id: string;
  title: string;
  done?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  // The title takes focus, not Done: in the glance the sheet scrolls, and it
  // opens at its top.
  const { dialogProps, pullProps, close } = useDismissableSheet(onClose, (dialog) =>
    dialog.querySelector("h2")?.focus(),
  );
  return (
    <dialog {...dialogProps} className="sheet" aria-labelledby={id}>
      <div className="sheet-body">
        <div className="sheet-pull -mx-6 -mt-2.5 px-6 pt-2.5" {...pullProps}>
          <div aria-hidden="true" className="sheet-grab mx-auto mb-[18px] h-[5px] w-[38px] rounded-full bg-line" />
          <h2 id={id} tabIndex={-1} className="text-[22px] font-semibold tracking-[-0.01em] outline-none">
            {title}
          </h2>
        </div>
        {children}
        <button
          type="button"
          className="flex h-14 w-full items-center justify-center rounded-button bg-ink text-[17px] font-semibold text-on-ink"
          onClick={close}
        >
          {done}
        </button>
      </div>
    </dialog>
  );
}

const LOGIN_ITEM_OFFERED = "flowtime.loginItemOffered";

/** Whether to suggest a login item: in the Dock app on a Mac, until it has been shown once. */
export function offerLoginItem(): boolean {
  if (!isMac() || !window.matchMedia("(display-mode: standalone)").matches) return false;
  try {
    return localStorage.getItem(LOGIN_ITEM_OFFERED) === null;
  } catch {
    // Without storage it would be offered on every open.
    return false;
  }
}

interface DocumentPictureInPicture {
  requestWindow(options: {
    width: number;
    height: number;
    preferInitialWindowPlacement?: boolean;
  }): Promise<Window>;
}

const pictureInPicture = () =>
  (window as Window & { documentPictureInPicture?: DocumentPictureInPicture })
    .documentPictureInPicture;

/** Float exists only where Document Picture-in-Picture does: not in Safari (checked 2026-12-06). */
const canFloat = () => pictureInPicture() !== undefined;

/** Float, where it exists: opens the Float window at the glance's size. */
export function FloatButton({ onOpen }: { onOpen: (float: Window) => void }) {
  if (!canFloat()) return null;
  return (
    <button
      type="button"
      className="timer-float glance-hidden ml-1 flex h-11 items-center rounded-[14px] px-2.5 text-[15px] font-medium"
      onClick={() => openFloat().then(onOpen, () => {})}
    >
      Float
    </button>
  );
}

/**
 * The timer in the Float window, and in its place here a way back. Closing the
 * Float window, or Bring back, returns the timer.
 */
export function Floating({
  float,
  onClosed,
  children,
}: {
  float: Window;
  onClosed: (float: null) => void;
  children: ReactNode;
}) {
  useEffect(() => {
    const closed = () => onClosed(null);
    float.addEventListener("pagehide", closed);
    return () => float.removeEventListener("pagehide", closed);
  }, [float, onClosed]);
  return (
    <>
      {createPortal(children, float.document.body)}
      <main className="flex flex-1 flex-col items-center justify-center gap-2">
        <h1 className="sr-only">Flowtime</h1>
        <p className="text-[17px] text-muted">Flowtime is floating</p>
        <button type="button" className="h-11 px-2.5 text-[15px] font-semibold" onClick={() => float.close()}>
          Bring back
        </button>
      </main>
    </>
  );
}

/**
 * Opens the Float window with the page's styles and fonts, so the timer
 * rendered into it takes the glance layout.
 */
async function openFloat(): Promise<Window> {
  const float = await pictureInPicture()!.requestWindow({
    width: 336,
    height: 186,
    // Always the glance's size: a browser may otherwise reopen it at the last size used.
    preferInitialWindowPlacement: true,
  });
  const { documentElement, head, body } = float.document;
  documentElement.className = document.documentElement.className;
  documentElement.lang = document.documentElement.lang;
  body.className = document.body.className;
  float.document.title = document.title;
  for (const style of document.querySelectorAll('link[rel="stylesheet"], style')) {
    head.append(style.cloneNode(true));
  }
  return float;
}

/**
 * A menu command (the manifest's shortcuts) in the address, taken out of it
 * so a reload doesn't repeat it.
 */
export function takeCommand(): "startFocus" | "endFocus" | null {
  const url = new URL(window.location.href);
  const action = url.searchParams.get("action");
  if (action === null) return null;
  url.searchParams.delete("action");
  window.history.replaceState(window.history.state, "", url);
  return action === "start-focus" ? "startFocus" : action === "end-focus" ? "endFocus" : null;
}
