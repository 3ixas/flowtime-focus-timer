// How times read on screen. Durations come from the Session engine; these only
// turn milliseconds and instants into text.

const pad = (n: number) => String(n).padStart(2, "0");

/** A local clock time, 24-hour: "08:53". */
export function clockTime(time: number): string {
  const date = new Date(time);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** The live timer: "m:ss" under an hour, "h:mm:ss" from an hour. */
export function timerText(durationMs: number): string {
  const total = Math.max(0, Math.floor(durationMs / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${minutes}:${pad(seconds)}`;
}

/** A countdown shows whole seconds left, so it reads 0:00 only at the end. */
export function countdownText(remainingMs: number): string {
  return timerText(Math.ceil(Math.max(0, remainingMs) / 1000) * 1000);
}

/** A length in words: "47 min", "1 h 05 min", "Under 1 min". */
export function durationText(durationMs: number): string {
  const minutes = Math.max(0, Math.round(durationMs / 60_000));
  if (minutes === 0 && durationMs > 0) return "Under 1 min";
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${pad(minutes % 60)} min`;
}
