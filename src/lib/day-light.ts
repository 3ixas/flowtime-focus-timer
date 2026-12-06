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
