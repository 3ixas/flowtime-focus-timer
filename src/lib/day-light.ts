// The day light (DESIGN.md, Tokens): which two time stops a timer screen's
// ground sits between at a local time, and how far along. The colours stay in
// globals.css, so light and dark follow the system without script.

export type TimeStop = "morning" | "afternoon" | "evening" | "night";

/** Minutes after local midnight at which each stop is reached in full; night holds 21:00–05:00. */
const PATH: [number, TimeStop][] = [
  [5 * 60, "night"],
  [8 * 60, "morning"],
  [14 * 60, "afternoon"],
  [19 * 60, "evening"],
  [21 * 60, "night"],
  [29 * 60, "night"],
];

/** "from to percent", for a local time; the same all through one minute. */
export function dayLight(date: Date): string {
  let minutes = date.getHours() * 60 + date.getMinutes();
  if (minutes < PATH[0][0]) minutes += 24 * 60;
  let i = 0;
  while (minutes >= PATH[i + 1][0]) i++;
  const [[start, from], [end, to]] = [PATH[i], PATH[i + 1]];
  return `${from} ${to} ${Math.round(((minutes - start) / (end - start)) * 100)}`;
}

/** Wakes on each new minute, and on coming back to the page, whose timers may have slept. */
export function subscribeMinutes(onChange: () => void): () => void {
  let timeout: ReturnType<typeof setTimeout>;
  const arm = () => {
    timeout = setTimeout(() => {
      onChange();
      arm();
    }, 60_000 - (Date.now() % 60_000));
  };
  arm();
  document.addEventListener("visibilitychange", onChange);
  return () => {
    clearTimeout(timeout);
    document.removeEventListener("visibilitychange", onChange);
  };
}

/** Two "#rrggbb" colours mixed as CSS `color-mix(in srgb, a, b t%)` does, t from 0 to 1. */
export function mixColours(a: string, b: string, t: number): string {
  const channels = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.trim().slice(at, at + 2), 16));
  const [from, to] = [channels(a), channels(b)];
  return `#${from
    .map((value, i) =>
      Math.round(value + (to[i] - value) * t)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

/**
 * Gives the installed app's status bar the day light's top colour, so the
 * ground runs up behind it with no band (DESIGN.md, Day light). iPhone takes
 * the bar's colour from `theme-color`; `main` carries the stops as resolved
 * colours, in the current scheme.
 */
export function paintStatusBar(main: HTMLElement, mix: number) {
  const style = getComputedStyle(main);
  const top = mixColours(style.getPropertyValue("--a-top"), style.getPropertyValue("--b-top"), mix / 100);
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) meta.content = top;
}
