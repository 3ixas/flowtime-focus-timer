// History's overview (DESIGN.md, History): today's total, a day timeline,
// Longest and Usual start, then the year as a dot grid. The timeline
// repeats the rows below it, so it is hidden from screen readers; the grid
// is a slider over the year's days, with a summary in words.
import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { Session } from "@/lib/session/engine";
import { clockTime, durationText } from "@/lib/session/format";
import {
  dayReadout,
  daysText,
  minuteText,
  shortDuration,
  todayOf,
  usualStartOf,
  yearOf,
  yearSummary,
  type Year,
} from "@/lib/session/overview";

const MINUTE = 60_000;
const LEVELS = ["bg-h0", "bg-h1", "bg-h2", "bg-h3", "bg-h4"] as const;
/** The months named under the grid. */
const LABELLED = new Set(["Jan", "Apr", "Jul", "Oct", "Dec"]);

export function Overview({ sessions, now }: { sessions: readonly Session[]; now: number }) {
  const day = new Date(now).toLocaleDateString("en-CA");
  // Derived from the Sessions and the day only, so a ticking clock doesn't recount the year.
  const { today, usual, year } = useMemo(
    () => ({ today: todayOf(sessions, now), usual: usualStartOf(sessions), year: yearOf(sessions, now) }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `now` matters only through `day`.
    [sessions, day],
  );
  const minutes = Math.round(today.totalMs / MINUTE);
  const hours = Math.floor(minutes / 60);
  const unit = "mr-1.5 ml-[3px] text-[0.55em] font-medium tracking-normal text-muted";
  let across = "";
  if (today.sessions === 1) across = " in 1 Session";
  else if (today.sessions > 1) across = ` across ${today.sessions} Sessions`;

  return (
    <div className="mt-2.5">
      <p>
        <span aria-hidden="true" className="text-[56px] leading-none font-medium tracking-[-0.03em]">
          {hours > 0 && (
            <>
              {hours}
              <small className={unit}>h</small>
            </>
          )}
          {hours > 0 ? String(minutes % 60).padStart(2, "0") : minutes === 0 && today.totalMs > 0 ? "<1" : minutes}
          <small className={unit}>m</small>
        </span>
        <span className="sr-only">{durationText(today.totalMs)}</span>
      </p>
      <p className="mt-1.5 text-base text-muted">of Focus today{across}</p>

      <div aria-hidden="true" className="mt-6">
        <div className="relative h-4 overflow-hidden rounded-[5px] bg-h0">
          {today.segments.map((segment, i) => (
            <span
              key={i}
              className={`absolute inset-y-0 ${segment.kind === "focus" ? "bg-focus" : "bg-break"}`}
              style={{ left: `${segment.left * 100}%`, width: `${segment.width * 100}%` }}
            />
          ))}
        </div>
        <div className="relative mt-1.5 h-4 text-xs text-muted">
          {today.ticks.map(({ time, at }, i) => (
            <span
              key={time}
              className="absolute"
              // The first and last align to the ends; the middle is centred on its hour.
              style={i === 0 ? { left: 0 } : i === 2 ? { right: 0 } : { left: `${at * 100}%`, translate: "-50%" }}
            >
              {clockTime(time)}
            </span>
          ))}
        </div>
      </div>

      {(today.longestMs !== null || usual !== null) && (
        <dl className="mt-[18px] flex gap-7 text-sm text-muted">
          {today.longestMs !== null && <Stat value={shortDuration(today.longestMs)} label="Longest" />}
          {usual !== null && <Stat value={minuteText(usual)} label="Usual start" />}
        </dl>
      )}

      <h3 className="mt-[26px] text-[15px] font-semibold">
        This year <span className="font-normal text-muted">· {daysText(year.daysWithFocus)}</span>
      </h3>
      <YearGrid year={year} />
    </div>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div className="flex flex-col-reverse">
      <dt>{label}</dt>
      <dd className="text-[22px] font-medium tracking-[-0.01em] text-ink">{value}</dd>
    </div>
  );
}

const KEYS: Record<string, (day: number, year: Year) => number> = {
  ArrowDown: (day) => day + 1,
  ArrowUp: (day) => day - 1,
  ArrowRight: (day) => day + 7,
  ArrowLeft: (day) => day - 7,
  Home: () => 0,
  End: (_, year) => year.today,
};

/**
 * The year as dots, a column a week. Inspecting a day shows its date and
 * Focus with an ink outline: arrow keys and hover on the Mac, press and drag
 * on iPhone, where a dot is too small to tap.
 */
function YearGrid({ year }: { year: Year }) {
  const [active, setActive] = useState<number | null>(null);
  const [focused, setFocused] = useState(false);
  // A touch is captured by the grid while pressed, so its moves keep arriving here.
  const pressed = useRef<number | null>(null);
  const clamp = (day: number) => Math.min(year.today, Math.max(0, day));
  const shown = active === null ? null : clamp(active);

  const dayAt = (event: PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const fraction = (offset: number, size: number) => Math.min(0.999, Math.max(0, offset / size));
    const week = Math.floor(fraction(event.clientX - rect.left, rect.width) * year.weeks);
    const weekday = Math.floor(fraction(event.clientY - rect.top, rect.height) * 7);
    return clamp(week * 7 + weekday - year.offset);
  };
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse") return;
    pressed.current = event.pointerId;
    setActive(dayAt(event));
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    // A touch scrubs only while pressed; a mouse inspects by hovering.
    if (event.pointerType !== "mouse" && pressed.current !== event.pointerId) return;
    setActive(dayAt(event));
  };
  const onPointerLeave = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" && !focused) setActive(null);
  };
  const onPointerEnd = (event: PointerEvent<HTMLDivElement>) => {
    if (pressed.current === event.pointerId) pressed.current = null;
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const move = KEYS[event.key];
    if (!move) return;
    event.preventDefault();
    setActive(clamp(move(shown ?? year.today, year)));
  };

  const cells = useMemo(() => {
    const blanks = Array.from({ length: year.offset }, (_, i) => <i key={`b${i}`} className="invisible" />);
    const days = year.days.map((day, i) => (
      <i key={day.day} className={i > year.today ? "year-later" : LEVELS[day.level]} />
    ));
    return [...blanks, ...days];
  }, [year]);
  const columns = { gridTemplateColumns: `repeat(${year.weeks}, minmax(0, 1fr))` };
  const at = shown === null ? null : year.offset + shown;
  const readout = shown === null ? null : dayReadout(year.days[shown]);

  return (
    <>
      <p className="sr-only" id="year-summary">
        {yearSummary(year)}
      </p>
      <p aria-hidden="true" className="mt-1 h-5 text-[13.5px] text-muted">
        {readout}
      </p>
      <div
        role="slider"
        tabIndex={0}
        aria-label="Focus by day"
        aria-describedby="year-summary"
        aria-orientation="horizontal"
        aria-valuemin={1}
        aria-valuemax={year.today + 1}
        aria-valuenow={(shown ?? year.today) + 1}
        aria-valuetext={dayReadout(year.days[shown ?? year.today])}
        className="year-grid mt-1"
        onKeyDown={onKeyDown}
        onFocus={() => {
          setFocused(true);
          setActive((day) => day ?? year.today);
        }}
        onBlur={() => {
          setFocused(false);
          setActive(null);
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerLeave={onPointerLeave}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
      >
        <div className="year-cells" style={columns}>
          {cells}
        </div>
        {at !== null && (
          <div className="year-active" style={columns}>
            <i style={{ gridColumn: Math.floor(at / 7) + 1, gridRow: (at % 7) + 1 }} />
          </div>
        )}
      </div>
      <div aria-hidden="true" className="relative mt-1.5 h-4 text-[11.5px] text-muted">
        {year.months
          .filter((month) => LABELLED.has(month.name))
          .map((month) => (
            <span key={month.name} className="absolute" style={{ left: `${(month.week / year.weeks) * 100}%` }}>
              {month.name}
            </span>
          ))}
      </div>
    </>
  );
}
