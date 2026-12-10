// History: a full sheet over the timer on the flat ground (DESIGN.md, Moving
// around). Loaded on first open, so it adds nothing to the timer's first load.
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import {
  actionsFor,
  INTENTION_MAX,
  setNote,
  type CheckInMinutes,
  type Session,
  type TimerState,
} from "@/lib/session/engine";
import { clockTime, countdownText, durationText, timerText } from "@/lib/session/format";
import {
  addSession,
  breakOf,
  changeFocusEnd,
  deleteSession,
  earnedBreakMs,
  focusEndRange,
  historyByDay,
  spanOf,
  type AddProblem,
} from "@/lib/session/history";
import { Stepper } from "@/components/timer/check-in-sheets";
import { useDismissableSheet } from "@/components/timer/dismissable-sheet";
import { PRIMARY } from "@/components/timer/labels";
import { setTags, tagsOf, type Tag } from "@/lib/session/tags";
import { AccountView, PrivacyView } from "./account";
import { Overview } from "./overview";
import { Settings } from "./settings";
import { TagLabels, TagPicker, TagsView, useTags, type TagsApi } from "./tags";
import type { TimerController } from "@/components/timer/timer-controller";

type View =
  | { name: "list" }
  | { name: "settings" }
  | { name: "tags" }
  | { name: "account" }
  | { name: "privacy"; from: "settings" | "account" }
  | { name: "edit"; id: string }
  | { name: "add" };

const TITLES: Record<View["name"], string> = {
  list: "History",
  settings: "Settings",
  tags: "Tags",
  account: "Account",
  privacy: "Privacy",
  edit: "Edit Session",
  add: "Add a Session",
};

const ms = (iso: string) => Date.parse(iso);
const today = (time: number) => new Date(time).toLocaleDateString("en-CA");

const primaryButton =
  "flex h-14 w-full items-center justify-center rounded-button bg-ink text-[17px] font-semibold text-on-ink";
const field = "timer-field h-12 w-full rounded-[14px] bg-surface px-4 text-base placeholder:text-muted";

export default function HistorySheet({
  controller,
  sessions,
  state,
  onClose,
}: {
  controller: TimerController;
  sessions: readonly Session[];
  state: TimerState;
  onClose: () => void;
}) {
  const [view, setView] = useState<View>({ name: "list" });
  // Said in Settings after a sign-in added this device's Sessions to the account.
  const [accountNotice, setAccountNotice] = useState<string | null>(null);
  const { dialogProps, pullProps, close } = useDismissableSheet(onClose);
  const now = controller.time();
  // A Session deleted meanwhile (another window) leaves nothing to edit.
  const editing = view.name === "edit" ? sessions.find((s) => s.id === view.id && s.deletedAt === null) : null;
  const shown: View = view.name === "edit" && !editing ? { name: "list" } : view;
  const back = () => setView({ name: "list" });
  // Tags and the Account open from Settings, so they go back there; the
  // privacy note goes back to where it was opened.
  const toSettings = () => setView({ name: "settings" });
  const up =
    shown.name === "privacy"
      ? () => setView(shown.from === "account" ? { name: "account" } : { name: "settings" })
      : shown.name === "tags" || shown.name === "account"
        ? toSettings
        : back;
  // The Account and the privacy note open at their top, not at the scroll
  // Settings was left at.
  const scroller = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (shown.name === "account" || shown.name === "privacy") scroller.current?.scrollTo({ top: 0 });
  }, [shown.name]);
  // Settings and what opens from them have no Session bar.
  const inSettings = shown.name === "settings" || shown.name === "tags" || shown.name === "account" || shown.name === "privacy";
  const tags = useTags(controller);

  const icon = "flex size-11 items-center justify-center rounded-[14px]";
  return (
    <dialog {...dialogProps} className="sheet history-sheet" data-view={shown.name} aria-labelledby="history-title">
      <div className="sheet-pull flex-none px-3.5 pt-2" {...pullProps}>
        <div aria-hidden="true" className="sheet-grab mx-auto h-[5px] w-[38px] rounded-full bg-line" />
        {/* On the desktop, Timer and History are tabs at the top of the window. */}
        <div className="history-tabs">
          <button type="button" onClick={close}>
            Timer
          </button>
          <button type="button" aria-current="page" onClick={back}>
            History
          </button>
        </div>
        <div className="flex h-[52px] items-center justify-between">
          {shown.name === "list" ? (
            <button type="button" className={`${icon} history-close`} aria-label="Close History" onClick={close}>
              <Chevron d="m6 9 6 6 6-6" />
            </button>
          ) : (
            <button type="button" className={icon} aria-label="Back" onClick={up}>
              <Chevron d="m15 18-6-6 6-6" />
            </button>
          )}
          <h2 id="history-title" className="history-title text-[17px] font-semibold">
            {TITLES[shown.name]}
          </h2>
          {shown.name === "list" ? (
            <button type="button" className={icon} aria-label="Settings" onClick={() => setView({ name: "settings" })}>
              <Gear />
            </button>
          ) : (
            <span className="size-11" />
          )}
        </div>
      </div>
      {/* The privacy note is text alone: its scroll region takes focus, so a keyboard can scroll it. */}
      <div ref={scroller} className="history-scroll" {...(shown.name === "privacy" && { tabIndex: 0, role: "region", "aria-labelledby": "history-title" })}>
        <div className="sheet-body">
          {shown.name === "list" && (
            <List sessions={sessions} tags={tags.tags} checkInMinutes={controller.getSettings().checkInMinutes} now={now} onAdd={() => setView({ name: "add" })} onEdit={(id) => setView({ name: "edit", id })} />
          )}
          {shown.name === "settings" && (
            <Settings
              controller={controller}
              sessions={sessions}
              state={state}
              tags={tags.tags}
              onTags={() => setView({ name: "tags" })}
              notice={accountNotice}
              onAccount={() => {
                setAccountNotice(null);
                setView({ name: "account" });
              }}
              onPrivacy={() => setView({ name: "privacy", from: "settings" })}
            />
          )}
          {shown.name === "tags" && <TagsView api={tags} />}
          {shown.name === "account" && (
            <AccountView
              controller={controller}
              sessions={sessions}
              tags={tags.tags}
              onPrivacy={() => setView({ name: "privacy", from: "account" })}
              done={(notice) => {
                setAccountNotice(notice ?? null);
                toSettings();
              }}
            />
          )}
          {shown.name === "privacy" && <PrivacyView />}
          {shown.name === "edit" && editing && (
            <Edit key={editing.id} controller={controller} sessions={sessions} session={editing} state={state} tags={tags} now={now} done={back} />
          )}
          {shown.name === "add" && <Add controller={controller} tags={tags} now={now} done={back} />}
        </div>
      </div>
      {!inSettings && <RunningBar controller={controller} state={state} onTimer={close} />}
    </dialog>
  );
}

function Chevron({ d }: { d: string }) {
  return (
    <svg aria-hidden="true" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  );
}

function Gear() {
  return (
    <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

/** "Today", "Yesterday", or the date: "Thu 3 Dec". */
function dayLabel(day: string, now: number): string {
  if (day === today(now)) return "Today";
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (day === today(yesterday.getTime())) return "Yesterday";
  return new Date(`${day}T12:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
}

const range = (start: number, end: number) => `${clockTime(start)} – ${clockTime(end)}`;

function List({
  sessions,
  tags,
  checkInMinutes,
  now,
  onAdd,
  onEdit,
}: {
  sessions: readonly Session[];
  tags: readonly Tag[];
  checkInMinutes: CheckInMinutes;
  now: number;
  onAdd: () => void;
  onEdit: (id: string) => void;
}) {
  const days = historyByDay(sessions);
  return (
    <div className="history-columns">
      <Overview sessions={sessions} tags={tags} checkInMinutes={checkInMinutes} now={now} />
      <div>
        <button type="button" className="-ml-1 mt-5 flex h-11 items-center gap-1.5 px-1 text-base font-medium" onClick={onAdd}>
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M12 5v14M5 12h14" />
          </svg>
          Add a Session
        </button>
        {days.length === 0 && <p className="mt-3 text-base text-muted">Sessions appear here when a Focus ends.</p>}
        {days.map(({ day, sessions: ofDay }) => (
          <section key={day} aria-labelledby={`day-${day}`} className="mt-4">
            <h3 id={`day-${day}`} className="mb-2 text-[15px] font-semibold">
              {dayLabel(day, now)}
            </h3>
            <ul className="flex flex-col gap-1.5">
              {ofDay.map((session) => (
                <Row key={session.id} session={session} tags={tagsOf(session, tags)} onEdit={() => onEdit(session.id)} />
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

/** A Session: its Focus, then its Break once started. Told apart by label and position as well as tint. */
function Row({ session, tags, onEdit }: { session: Session; tags: readonly Tag[]; onEdit: () => void }) {
  const start = ms(session.focusStart);
  const end = ms(session.focusEnd!);
  const taken = breakOf(session);
  return (
    <li className="flex flex-col gap-1.5">
      <button
        type="button"
        className="history-row flex items-center justify-between gap-3 rounded-xl bg-focus-tint px-3.5 py-[11px] text-left text-[15px]"
        onClick={onEdit}
      >
        <span className="min-w-0">
          <span className="block font-medium break-words">{session.intention ?? "Focus"}</span>
          <span className="block text-[13.5px] text-muted">
            {session.intention ? "Focus · " : ""}
            {range(start, end)}
          </span>
          {session.note && <span className="mt-0.5 block text-[13.5px] break-words">{session.note}</span>}
          <TagLabels tags={tags} />
        </span>
        <span className="flex-none font-medium">{durationText(end - start)}</span>
      </button>
      {taken && (
        <div className="flex items-center justify-between rounded-xl bg-break-tint px-3.5 py-[7px] text-[13.5px]">
          <span>Break · {durationText(taken.end - taken.start)}</span>
          <span className="text-muted">{range(taken.start, taken.end)}</span>
        </div>
      )}
    </li>
  );
}

function Edit({
  controller,
  sessions,
  session,
  state,
  tags,
  now,
  done,
}: {
  controller: TimerController;
  sessions: readonly Session[];
  session: Session;
  state: TimerState;
  tags: TagsApi;
  now: number;
  done: () => void;
}) {
  const start = ms(session.focusStart);
  const { min, max } = focusEndRange(sessions, session, now);
  // Only what is changed here is saved: the end once stepped, the Note once
  // typed in. Untouched, each shows what is stored, even as it changes.
  const [chosen, setChosen] = useState<number | null>(null);
  const end = chosen === null ? ms(session.focusEnd!) : Math.min(max, Math.max(min, chosen));
  const step = (by: number) => setChosen(Math.min(max, Math.max(min, end + by)));
  const [typed, setTyped] = useState<string | null>(null);
  const [chosenTags, setChosenTags] = useState<string[] | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const saving = useRef(false);
  const taken = breakOf(session);
  // The Break offer on the timer: its Break follows the new end.
  const offered = state.kind === "breakOffer" && state.session.id === session.id;

  const save = async () => {
    // One Save at a time: a second one would start from the shown copy, not what is stored.
    if (saving.current) return;
    saving.current = true;
    let landed: boolean;
    try {
      // The tags as stored once any tag just made is written: a Session never
      // keeps the id of a tag that isn't there.
      const stored = chosenTags === null ? null : await tags.settled(chosenTags);
      // The end, the Note and the tags in one edit: it lands or is refused as a whole.
      const write = controller.editSession((all, at) => {
        let edited: Session | null = null;
        const apply = (next: Session | null) => {
          if (next) edited = next;
        };
        const current = () => (edited ? all.map((s) => (s.id === edited!.id ? edited! : s)) : all);
        if (chosen !== null) apply(changeFocusEnd(all, session.id, end, at));
        if (typed !== null) apply(setNote(current(), session.id, typed, at));
        if (stored) apply(setTags(current(), stored.tags, session.id, stored.ids, at));
        return edited;
      });
      landed = (await write) !== false;
    } finally {
      saving.current = false;
    }
    if (landed) done();
    else setProblem("This Session changed in another window. Check it and save again.");
  };

  let breakLine: ReactNode = null;
  if (taken) {
    breakLine = `Its Break has started, so it stays ${durationText(taken.end - taken.start)}.`;
  } else if (offered) {
    breakLine = `Break ${durationText(earnedBreakMs(session, end - start))}`;
  }

  return (
    <>
      <p className="mt-1 text-base text-muted">
        {session.intention ? `${session.intention} · ` : ""}Started at {clockTime(start)}
      </p>
      <div className="sheet-option mt-5 rounded-2xl bg-surface px-4 py-3.5">
        <Stepper end={end} step={step} note={`Ended at · ${durationText(end - start)}`} />
      </div>
      {breakLine && <p className="mt-2.5 text-[14.5px] text-muted">{breakLine}</p>}
      <input
        className={`${field} mt-5`}
        aria-label="Note"
        placeholder="Add a note"
        autoComplete="off"
        enterKeyHint="done"
        maxLength={INTENTION_MAX}
        value={typed ?? session.note ?? ""}
        onChange={(event) => setTyped(event.target.value)}
      />
      <TagPicker api={tags} chosen={chosenTags ?? session.tagIds} onChange={setChosenTags} />
      <p role="alert" className="mt-2 min-h-6 text-[14.5px] text-focus-ink">
        {problem}
      </p>
      <button type="button" className={`${primaryButton} mt-2`} onClick={save}>
        Save
      </button>
      {confirming ? (
        <div className="mt-2 flex items-center justify-center gap-2 text-base">
          <span className="text-muted">Delete this Session?</span>
          <button
            type="button"
            className="h-11 px-2 font-semibold"
            onClick={() => {
              controller.editSession((all, at) => deleteSession(all, session.id, at));
              done();
            }}
          >
            Delete
          </button>
          <button type="button" className="h-11 px-2 font-medium text-muted" onClick={() => setConfirming(false)}>
            Cancel
          </button>
        </div>
      ) : (
        <button type="button" className="mt-2 block h-[46px] w-full text-base font-medium text-muted" onClick={() => setConfirming(true)}>
          Delete Session
        </button>
      )}
    </>
  );
}

const PROBLEMS: Record<AddProblem, string> = {
  order: "The end must be after the start.",
  short: "A Session needs at least a minute of Focus.",
  future: "The end can’t be later than now.",
  overlap: "",
};

function Add({ controller, tags, now, done }: { controller: TimerController; tags: TagsApi; now: number; done: () => void }) {
  const [initial] = useState(() => {
    const end = Math.floor(now / (5 * 60_000)) * 5 * 60_000;
    // The day of the proposed start: just after midnight, that's yesterday.
    return { date: today(end - 30 * 60_000), start: clockTime(end - 30 * 60_000), end: clockTime(end) };
  });
  const [date, setDate] = useState(initial.date);
  const [startText, setStart] = useState(initial.start);
  const [endText, setEnd] = useState(initial.end);
  const [note, setNoteText] = useState("");
  const [chosenTags, setChosenTags] = useState<string[]>([]);
  const [problem, setProblem] = useState<string | null>(null);

  const saving = useRef(false);

  const times = spanOf(date, startText, endText);
  const save = async () => {
    if (!times) {
      setProblem("Choose a date, a start and an end.");
      return;
    }
    // One Save at a time: a second, while the tags settle, would add the Session twice.
    if (saving.current) return;
    saving.current = true;
    try {
      await add(times);
    } finally {
      saving.current = false;
    }
  };
  const add = async ({ start, end }: { start: number; end: number }) => {
    const stored = chosenTags.length === 0 ? null : await tags.settled(chosenTags);
    const found = { problem: "" };
    const added = controller.editSession((all, at, newId, settings) => {
      const result = addSession(all, settings, newId(), start, end, at, note);
      if ("session" in result) {
        return (stored && setTags([result.session], stored.tags, result.session.id, stored.ids, at)) ?? result.session;
      }
      const other = result.with;
      found.problem =
        result.problem === "overlap" && other
          ? `It overlaps the Session at ${clockTime(ms(other.focusStart))}.`
          : PROBLEMS[result.problem];
      return null;
    });
    if (!added) setProblem(found.problem);
    else if (await added) done();
    else setProblem("It overlaps a Session saved in another window.");
  };

  const label = "flex flex-col gap-1.5 text-[14.5px] font-medium";
  return (
    <form
      className="mt-2 flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <label className={label}>
        Date
        <input type="date" className={field} required max={today(now)} value={date} onChange={(event) => setDate(event.target.value)} />
      </label>
      <div className="flex gap-3">
        <label className={`${label} flex-1`}>
          Start
          <input type="time" className={field} required value={startText} onChange={(event) => setStart(event.target.value)} />
        </label>
        <label className={`${label} flex-1`}>
          End
          <input type="time" className={field} required value={endText} onChange={(event) => setEnd(event.target.value)} />
        </label>
      </div>
      {times && (
        <p className="-mt-1 text-[14.5px] text-muted">
          {durationText(times.end - times.start)} of Focus{times.nextDay ? ", ending the next day" : ""}
        </p>
      )}
      <input
        className={field}
        aria-label="Note"
        placeholder="Add a note"
        autoComplete="off"
        maxLength={INTENTION_MAX}
        value={note}
        onChange={(event) => setNoteText(event.target.value)}
      />
      <TagPicker api={tags} chosen={chosenTags} onChange={setChosenTags} />
      <p role="alert" className="min-h-6 text-[14.5px] text-focus-ink">
        {problem}
      </p>
      <button type="submit" className={primaryButton}>
        Save
      </button>
    </form>
  );
}

/**
 * The times typed in Add, in local time. An end at or before the start is
 * on the next day: a Session crossing midnight belongs to its start day.
 */
/** While a Session runs: its phase, its time and its primary action, pinned at the bottom. */
function RunningBar({
  controller,
  state,
  onTimer,
}: {
  controller: TimerController;
  state: TimerState;
  onTimer: () => void;
}) {
  if (state.kind === "start") return null;
  const action = actionsFor(state).primary;
  let info: ReactNode;
  switch (state.kind) {
    case "focus":
      info = (
        <>
          <Dot focus /> <b className="font-semibold">Focus</b> <span>{timerText(state.elapsedMs)}</span>
        </>
      );
      break;
    case "break":
      info = (
        <>
          <Dot /> <b className="font-semibold">Break</b> <span>{countdownText(state.remainingMs)}</span>
        </>
      );
      break;
    case "breakOffer":
      info = (
        <>
          <b className="font-semibold">Break</b> <span className="text-muted">{durationText(state.breakMs)}</span>
        </>
      );
      break;
    case "breakEnded":
      info = <span>Break ended at {clockTime(state.breakEndedAt)}</span>;
      break;
  }
  return (
    <div className="history-bar">
      <button type="button" className="flex min-h-11 flex-1 items-center gap-2 text-left text-[15px]" onClick={onTimer}>
        {info}
        <span className="sr-only">, show the timer</span>
      </button>
      {action && (
        <button
          type="button"
          className="flex h-11 flex-none items-center rounded-[14px] bg-ink px-4 text-[15px] font-semibold text-on-ink"
          onClick={() => controller.press("primary")}
        >
          {PRIMARY[state.kind]}
        </button>
      )}
    </div>
  );
}

function Dot({ focus = false }: { focus?: boolean }) {
  return <span aria-hidden="true" className={`size-2 flex-none rounded-full ${focus ? "bg-focus" : "bg-break"}`} />;
}
