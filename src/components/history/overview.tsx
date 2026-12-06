// History's overview (DESIGN.md, History): today's total, a day timeline,
// Longest and Usual start, the year as a dot grid, then the rhythm insights.
// Longest, Usual start and the insights wait for 7 days of Focus. The
// timeline repeats the rows below it, so it is hidden from screen readers;
// the grid is a slider over the year's days, with a summary in words.
import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { CheckInMinutes, Session } from "@/lib/session/engine";
import { clockTime, durationText } from "@/lib/session/format";
import { hoursText, INSIGHT_DAYS, insightsOf, shareText, usedTagIds, type Insights } from "@/lib/session/insights";
import { liveTags, type Tag } from "@/lib/session/tags";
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

export function Overview({
  sessions,
  tags,
  checkInMinutes,
  now,
}: {
  sessions: readonly Session[];
  tags: readonly Tag[];
  checkInMinutes: CheckInMinutes;
  now: number;
}) {
  const day = new Date(now).toLocaleDateString("en-CA");
  // Derived from the Sessions and the day only, so a ticking clock doesn't recount the year.
  const { today, usual, year } = useMemo(
    () => ({ today: todayOf(sessions, now), usual: usualStartOf(sessions), year: yearOf(sessions, now) }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `now` matters only through `day`.
    [sessions, day],
  );
  const rhythm = useMemo(() => insightsOf(sessions, checkInMinutes), [sessions, checkInMinutes]);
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

      {!rhythm.ready ? (
        <div className="mt-[22px] rounded-2xl bg-surface p-4 shadow-[inset_0_0_0_1px_var(--line)]">
          <h3 className="text-[15px] font-semibold">Your rhythm</h3>
          <NotYet days={rhythm.days} text="Usual start time and longest stretch appear after 7 days of Focus." />
        </div>
      ) : (
        (today.longestMs !== null || usual !== null) && (
          <dl className="mt-[18px] flex gap-7 text-sm text-muted">
            {today.longestMs !== null && <Stat value={shortDuration(today.longestMs)} label="Longest" />}
            {usual !== null && <Stat value={minuteText(usual)} label="Usual start" />}
          </dl>
        )
      )}

      <h3 className="mt-[26px] text-[15px] font-semibold">
        This year <span className="font-normal text-muted">· {daysText(year.daysWithFocus)}</span>
      </h3>
      <YearGrid year={year} />
      {rhythm.ready && <Rhythm all={rhythm} sessions={sessions} tags={tags} checkInMinutes={checkInMinutes} />}
    </div>
  );
}

function Stat({ value, label, small = false }: { value: string; label: string; small?: boolean }) {
  return (
    <div className="flex flex-col-reverse">
      <dt>{label}</dt>
      <dd className={`${small ? "text-[17px]" : "text-[22px]"} font-medium tracking-[-0.01em] text-ink`}>{value}</dd>
    </div>
  );
}

/** Not enough Focus yet: what will appear, with pips beside a visible count ("3 of 7 days"). */
function NotYet({ days, text }: { days: number; text: string }) {
  return (
    <>
      <p className="mt-1 text-[14.5px] text-muted">{text}</p>
      <div className="mt-3 flex items-center gap-3">
        <div aria-hidden="true" className="flex gap-1.5">
          {Array.from({ length: INSIGHT_DAYS }, (_, i) => (
            <i key={i} className={`insight-pip ${i < days ? "bg-focus" : ""}`} />
          ))}
        </div>
        <span className="text-sm text-muted">
          {days} of {INSIGHT_DAYS} days
        </span>
      </div>
    </>
  );
}

/**
 * The rhythm insights, for every Session or split by a tag. Only tags on a
 * Session in History are offered, and a deleted tag never shows.
 */
function Rhythm({
  all,
  sessions,
  tags,
  checkInMinutes,
}: {
  all: Insights;
  sessions: readonly Session[];
  tags: readonly Tag[];
  checkInMinutes: CheckInMinutes;
}) {
  const [chosen, setChosen] = useState<string | null>(null);
  const choices = useMemo(() => {
    const used = usedTagIds(sessions);
    return liveTags(tags).filter((tag) => used.has(tag.id));
  }, [sessions, tags]);
  const tagId = choices.some((tag) => tag.id === chosen) ? chosen : null;
  const insights = useMemo(
    () => (tagId === null ? all : insightsOf(sessions, checkInMinutes, tagId)),
    [all, sessions, checkInMinutes, tagId],
  );

  return (
    <section aria-labelledby="rhythm" className="mt-[26px]">
      <h3 id="rhythm" className="text-[15px] font-semibold">
        Your rhythm
      </h3>
      {choices.length > 0 && (
        <fieldset className="mt-2.5">
          <legend className="sr-only">Split by tag</legend>
          <div className="flex flex-wrap gap-2">
            {[{ id: null, name: "All" }, ...choices].map((tag) => (
              <label
                key={tag.id ?? ""}
                className="settings-choice relative flex h-11 max-w-full cursor-pointer items-center rounded-full px-3.5 text-[15px] font-medium"
              >
                <input
                  type="radio"
                  name="rhythm-tag"
                  className="sr-only"
                  checked={tagId === tag.id}
                  onChange={() => setChosen(tag.id)}
                />
                <span className="truncate">{tag.name}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {insights.ready ? (
        <>
          <dl className="mt-3.5 grid grid-cols-2 gap-x-7 gap-y-4 text-sm text-muted">
            <Stat value={shortDuration(insights.typicalMs)} label="Typical Focus" />
            <Stat value={hoursText(insights.bestHours)} label="Best hours" />
            <Stat value={shareText(insights.takenMs, insights.earnedMs)} label="of earned Break taken" />
            <Stat value={`${insights.pastCheckIn} of ${insights.focusCount}`} label="Focus past the Check-in" />
          </dl>
          {insights.byPartOfDay.length > 0 && (
            <>
              <h4 className="mt-4 text-sm text-muted">Typical Focus by time of day</h4>
              <dl className="mt-1.5 flex flex-wrap gap-x-7 gap-y-3 text-sm text-muted">
                {insights.byPartOfDay.map(({ part, typicalMs }) => (
                  <Stat key={part} value={shortDuration(typicalMs)} label={part} small />
                ))}
              </dl>
            </>
          )}
        </>
      ) : (
        <NotYet days={insights.days} text="Insights for this tag appear after 7 days of Focus with it." />
      )}
    </section>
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
