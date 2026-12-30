// Drives the timer screen: loads the stored Sessions, repaints from the Session
// engine, applies taps, persists every change and plays the chime at Break end.
// It holds no time of its own: every repaint asks the engine for the state at
// `now`, so a throttled or suspended page shows the right time on its next tick.

import {
  actionsFor,
  answerCheckIn,
  applyAction,
  CHECK_IN_WINDOW_MS,
  currentSession,
  deriveState,
  DEFAULT_SETTINGS,
  setIntention,
  settleBreak,
  type Action,
  type Answer,
  type CheckInFloor,
  type DeviceKind,
  type Session,
  type Settings,
  type TimerKind,
  type TimerState,
} from "@/lib/session/engine";
import { clockTime, countdownText, durationText, timerText } from "@/lib/session/format";
import type { LocalStore } from "@/lib/store/local-store";

/** Taps on either slot are ignored this long after any state change. */
export const TAP_GUARD_MS = 450;
/** The stage content fades out (rising 8 px) over this long before the swap. */
export const STAGE_OUT_MS = 160;
/** The button's label cross-fades over this long. */
export const LABEL_FADE_MS = 150;
/** How often the screen repaints. Only a visible change re-renders. */
export const TICK_MS = 250;
/** A Break noticed ending later than this (a suspended page) gets no chime. */
export const CHIME_LATE_MS = 10_000;
/** A failed read or write of the local store is retried after this long. */
export const RETRY_MS = 1000;

export type Slot = "primary" | "quiet";

interface PressOptions {
  intention?: string;
  onStarted?: () => void;
}

export interface TimerSnapshot {
  ready: boolean;
  /** The local store couldn't be read yet; reads keep being retried. */
  failed: boolean;
  /** A change hasn't reached the local store yet; it is being retried. */
  unsaved: boolean;
  /** The state now. */
  state: TimerState;
  /** The state the stage shows: the previous one while it fades out. */
  shown: TimerState;
  /** out: fading out; enter: placed below, about to fade in; in: settled. */
  stage: "in" | "out" | "enter";
  /** The state whose primary action labels the button. */
  label: TimerKind;
  /** The quiet slot's action, changing with the label. */
  quiet: Action | null;
  labelOut: boolean;
  /** Read out once by a polite live region when the state changes. */
  announcement: string;
  /** Every stored Session, for History: a new array whenever one changes. */
  sessions: readonly Session[];
}

export interface Chime {
  /** Safari plays audio only after a gesture: call from a tap. */
  unlock(): void;
  play(): void;
}

export interface TimerDeps {
  store: LocalStore;
  chime: Chime;
  now?: () => number;
  monotonic?: () => number;
  newId?: () => string;
  /** Runs after the browser has painted the current frame. */
  afterPaint?: (callback: () => void) => void;
  isVisible?: () => boolean;
  /** This device, recorded on each Focus it starts. */
  device?: DeviceKind | null;
}

/** The kind of device this is, from the browser (an iPad's Safari says it's a Mac, but has touch). */
function deviceKind(): DeviceKind | null {
  if (typeof navigator === "undefined") return null;
  const agent = navigator.userAgent;
  if (/iPhone/.test(agent)) return "iPhone";
  if (/iPad/.test(agent) || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1)) return "iPad";
  return /Macintosh/.test(agent) ? "Mac" : null;
}

/** The actions that start a Focus: each checks first for one running on another device. */
const STARTS_FOCUS: ReadonlySet<Action> = new Set<Action>(["startFocus", "backToFocus"]);

const START: TimerState = { kind: "start", todayMs: null, breakRatio: DEFAULT_SETTINGS.breakRatio };

/** The button's label and the quiet slot's action for a state. */
function labels(state: TimerState): Pick<TimerSnapshot, "label" | "quiet"> {
  return { label: state.kind, quiet: actionsFor(state).quiet };
}

function announce(state: TimerState): string {
  switch (state.kind) {
    case "start":
      return "Session ended";
    case "focus":
      return `Focus since ${clockTime(state.focusStart)}`;
    case "breakOffer":
      return `${durationText(state.focusMs)} of Focus. Break until ${clockTime(state.breakUntil)}`;
    case "break":
      return `Break until ${clockTime(state.breakPlannedEnd)}`;
    case "breakEnded":
      return `Break ended at ${clockTime(state.breakEndedAt)}`;
  }
}

/** The sheet a state puts over the timer: the Check-in, or the Correction of a Forgotten Focus. */
function sheetOf(state: TimerState): "checkIn" | "correction" | null {
  if (state.kind !== "focus") return null;
  return state.checkIn === "due" ? "checkIn" : state.checkIn === "forgotten" ? "correction" : null;
}

/** Changes whenever something on screen would change: every value it shows. */
function viewKey(state: TimerState): string {
  switch (state.kind) {
    case "focus":
      return [
        "focus",
        timerText(state.elapsedMs),
        clockTime(state.focusStart),
        clockTime(state.checkInAt),
        state.checkIn,
        state.session.intention ?? "",
      ].join(" ");
    case "breakOffer":
      return [
        "offer",
        durationText(state.focusMs),
        durationText(state.breakMs),
        clockTime(state.breakUntil),
        clockTime(state.focusEnd),
        state.undoable,
        state.discardable,
      ].join(" ");
    case "break":
      return `break ${countdownText(state.remainingMs)} ${clockTime(state.breakPlannedEnd)}`;
    case "breakEnded":
      return `ended ${clockTime(state.breakEndedAt)} ${durationText(state.focusMs)}`;
    case "start":
      return `start ${state.todayMs === null ? "" : durationText(state.todayMs)} ${state.breakRatio}`;
  }
}

/** Changes when the stored Session behind the screen changes, not as time passes. */
function recordKey(state: TimerState): string {
  if (state.kind === "start") return "start";
  const { id, focusStart, focusEnd, breakStart, breakPlannedEnd, breakEnd } = state.session;
  return [id, focusStart, focusEnd, breakStart, breakPlannedEnd, breakEnd].join(" ");
}

export class TimerController {
  private sessions: Session[] = [];
  private settings: Settings = DEFAULT_SETTINGS;
  private snapshot: TimerSnapshot = {
    ready: false,
    failed: false,
    unsaved: false,
    state: START,
    shown: START,
    stage: "in",
    label: "start",
    quiet: null,
    labelOut: false,
    announcement: "",
    sessions: [],
  };
  private listeners = new Set<() => void>();
  /**
   * When Undo stops for the Break offer shown, on the monotonic clock, so a
   * wall clock set back can't bring an expired Undo back.
   */
  private undoEnds: { key: string; at: number } | null = null;
  /**
   * The running Focus whose Check-in this screen has shown, and when its
   * window closes on the monotonic clock: a wall clock set back can't take
   * the Check-in back, or bring it back once the Focus is forgotten.
   */
  private checkInSeen: { key: string; forgottenAt: number } | null = null;
  private guardUntil = -Infinity;
  private saving: Promise<void> = Promise.resolve();
  private writes = 0;
  /** Writes not yet in the local store, including any being retried. */
  private pendingWrites = 0;
  /** The store holds another window's change over a write; the re-read hasn't landed. */
  private reconciling = false;
  /**
   * Nothing is shown, and no tap is taken, until the local store has been read
   * once: a Start Focus over an unread store would open a second Session.
   */
  private loaded = false;
  private reloading: Promise<void> | null = null;
  private reloadAgain = false;
  /** Bumped by start and stop, so work begun before a stop can't land after it. */
  private generation = 0;
  private timers: ReturnType<typeof setTimeout>[] = [];
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private ticker: ReturnType<typeof setInterval> | null = null;
  private stopListening: (() => void) | null = null;

  readonly store: LocalStore;
  private readonly chime: Chime;
  private readonly now: () => number;
  private readonly monotonic: () => number;
  private readonly newId: () => string;
  private readonly afterPaint: (callback: () => void) => void;
  private readonly pageVisible: () => boolean;
  private readonly device: DeviceKind | null;
  /**
   * Set once History sync has loaded (signed in or not): asks the server,
   * before a Focus starts, whether one is running on another device.
   */
  private beforeFocus: (() => Promise<void>) | null = null;
  /** A Focus start is waiting on that check: taps wait too. */
  private checking = false;
  /** The Float window, while the timer shows there. */
  private float: Window | null = null;
  private stopFloatListening: (() => void) | null = null;

  constructor(deps: TimerDeps) {
    this.store = deps.store;
    this.chime = deps.chime;
    this.now = deps.now ?? (() => Date.now());
    this.monotonic = deps.monotonic ?? (() => performance.now());
    this.newId = deps.newId ?? (() => crypto.randomUUID());
    // Frames of the window showing the timer: a hidden page paints nothing,
    // so while the timer floats, the Float window's frames move it on.
    this.afterPaint =
      deps.afterPaint ??
      ((callback) => {
        const view = this.float && !this.float.closed ? this.float : window;
        view.requestAnimationFrame(() => view.requestAnimationFrame(callback));
      });
    this.pageVisible = deps.isVisible ?? (() => document.visibilityState === "visible");
    this.device = deps.device === undefined ? deviceKind() : deps.device;
  }

  /** The check a Focus start waits on (null: none). */
  setBeforeFocus(check: (() => Promise<void>) | null) {
    this.beforeFocus = check;
  }

  /** The timer is on screen in this page or in the Float window (the chime plays then). */
  private isVisible() {
    return this.pageVisible() || this.float?.document.visibilityState === "visible";
  }

  /** The Float window the timer now shows in, or null when it's back in the page. */
  setFloat(float: Window | null) {
    this.stopFloatListening?.();
    this.stopFloatListening = null;
    this.float = float;
    if (float) {
      // Returning to the Float window lands on the current state too.
      const onShow = () => {
        if (this.isVisible()) void this.reload();
      };
      float.addEventListener("focus", onShow);
      float.document.addEventListener("visibilitychange", onShow);
      this.stopFloatListening = () => {
        float.removeEventListener("focus", onShow);
        float.document.removeEventListener("visibilitychange", onShow);
      };
    }
    // A cross-fade waiting on the other window's frames would never end: the
    // timer is drawn afresh in its new window, so it ends here.
    if (this.snapshot.stage === "enter") this.emit({ ...this.snapshot, stage: "in" });
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = () => this.snapshot;

  /** Loads the stored Sessions and starts repainting. Returns a stop function. */
  start(): () => void {
    this.generation += 1;
    void this.reload();
    this.ticker = setInterval(() => this.refresh(), TICK_MS);
    if (typeof document !== "undefined") {
      // Opening or returning to the app lands on the current state, including
      // changes made in another window.
      const onShow = () => {
        if (this.isVisible()) void this.reload();
      };
      document.addEventListener("visibilitychange", onShow);
      window.addEventListener("pageshow", onShow);
      window.addEventListener("focus", onShow);
      this.stopListening = () => {
        document.removeEventListener("visibilitychange", onShow);
        window.removeEventListener("pageshow", onShow);
        window.removeEventListener("focus", onShow);
      };
    }
    return () => this.stop();
  }

  stop() {
    this.generation += 1;
    // A read still running belongs to the stopped run; the next start reads afresh.
    this.reloading = null;
    this.reloadAgain = false;
    if (this.ticker) clearInterval(this.ticker);
    this.ticker = null;
    this.stopListening?.();
    this.stopListening = null;
    this.clearSwap();
    this.clearRetry();
    // A cross-fade cut short must not leave the stage faded out.
    const { state, stage, labelOut } = this.snapshot;
    if (stage !== "in" || labelOut) {
      this.emit({ ...this.snapshot, shown: state, stage: "in", ...labels(state), labelOut: false });
    }
    this.settleUnsaved();
  }

  /** Resolves once every write, including any made while waiting, has reached the local store. */
  flushed = async (): Promise<void> => {
    let writes: number;
    do {
      writes = this.writes;
      await this.saving;
    } while (this.writes !== writes);
  };

  unlockAudio() {
    this.chime.unlock();
  }

  /**
   * Taps the action slot or the quiet slot. On the start screen, `intention`
   * is what was typed in its field; `onStarted` runs once a Focus has started
   * with it, and never if the tap gave way to one running on another device.
   * Returns whether the tap was taken.
   */
  press(slot: Slot, options: PressOptions = {}): boolean {
    if (!this.tapsOpen()) return false;
    const action = actionsFor(this.snapshot.state)[slot];
    if (!action) return false;
    if (action === "startBreak") this.chime.unlock();
    return this.perform(action, options);
  }

  /**
   * A menu command from the manifest's shortcuts, where the state has it:
   * Start Focus starts one from the start screen, after a Break or during one
   * (Back to Focus); End Focus takes the running Focus to its Break offer.
   * Anything else is left alone. No tap guard: a command is never a second tap,
   * and a repeat finds the state already moved on.
   */
  command(name: "startFocus" | "endFocus"): boolean {
    if (!this.snapshot.ready || this.checking) return false;
    const action = actionsFor(this.derive(this.now())).primary;
    const wanted = name === "startFocus" ? ["startFocus", "backToFocus"] : ["takeBreak"];
    if (!action || !wanted.includes(action)) return false;
    return this.perform(action);
  }

  /** Undo on the Break offer: back to the same Focus. */
  undo(): boolean {
    if (!this.snapshot.ready) return false;
    // Checked afresh at the tap: the screen may not have repainted since Undo ran out.
    const now = this.now();
    const state = this.derive(now);
    if (!actionsFor(state).other.includes("undo")) return false;
    return this.perform("undo");
  }

  /** Answers the Check-in, or corrects a Forgotten Focus. Returns whether it was taken. */
  answer(answer: Answer): boolean {
    if (!this.tapsOpen()) return false;
    const writes = answerCheckIn(
      this.sessions,
      this.settings,
      this.now(),
      answer,
      this.checkInFloor(),
    );
    if (!writes) return false;
    this.write(writes);
    this.refresh();
    return true;
  }

  /** The time now, as the engine sees it. */
  time(): number {
    return this.now();
  }

  /** Whether a tap would be taken now: false during the tap guard. */
  tapsOpen(): boolean {
    return this.snapshot.ready && !this.checking && this.monotonic() >= this.guardUntil;
  }

  /** Adds, edits or clears the running Focus's Intention. */
  setIntention(text: string) {
    if (!this.snapshot.ready) return;
    const write = setIntention(this.sessions, text, this.now());
    if (!write) return;
    this.write([write]);
    this.refresh();
  }

  /**
   * An edit to one Session, from the Break offer or History: `make` gets the
   * Sessions and the time, and returns the Session to write (null: nothing to
   * change). Shown at once; returns null when there was nothing to write, or
   * whether it landed in the store: false when refused (another window
   * changed the Session first), with the Session as before the edit and a
   * re-read under way.
   */
  editSession(
    make: (
      sessions: readonly Session[],
      now: number,
      newId: () => string,
      settings: Settings,
    ) => Session | null,
  ): Promise<boolean> | null {
    if (!this.snapshot.ready) return null;
    const write = make(this.sessions, this.now(), this.newId, this.settings);
    if (!write) return null;
    const basis = this.sessions.find((session) => session.id === write.id) ?? null;
    this.sessions = mergeSessions(this.sessions, [write]);
    let landed!: (landed: boolean) => void;
    const result = new Promise<boolean>((resolve) => (landed = resolve));
    this.enqueue(async () => {
      const how = await this.store.edit(basis, write);
      // Refused: back to what was there before the edit, even if the
      // re-read fails, so a retry is written rather than taken as done.
      if (how === "refused") this.sessions = this.sessions.flatMap((s) => (s === write ? (basis ? [basis] : []) : [s]));
      landed(how !== "refused");
      return how === "written";
    });
    this.refresh();
    return result;
  }

  /** The settings this device holds now. */
  getSettings = () => this.settings;

  /**
   * Changes settings. A Break ratio applies to every Focus that ends from now
   * on; a Check-in mark to the running Focus too.
   */
  setSettings(change: Partial<Settings>) {
    if (!this.snapshot.ready) return;
    this.settings = { ...this.settings, ...change };
    const now = this.now();
    this.enqueue(async () => {
      await this.store.saveSettings(change, now);
      return true;
    });
    this.refresh();
  }

  /** Both slots ignore taps for a moment: a sheet has just appeared or gone. */
  holdTaps() {
    this.guardUntil = Math.max(this.guardUntil, this.monotonic() + TAP_GUARD_MS);
  }

  private perform(action: Action, options: PressOptions = {}, at = this.now(), checked = false): boolean {
    const check = this.beforeFocus;
    if (check && !checked && STARTS_FOCUS.has(action)) {
      // A Focus may be running on another device already: ask the server
      // first, then start (at the tap's time) only if none showed up.
      this.checking = true;
      const generation = this.generation;
      void (async () => {
        try {
          await check();
        } catch (error) {
          console.error("Couldn't check for a running Session", error);
        }
        if (generation === this.generation) await this.reload();
        this.checking = false;
        if (generation === this.generation) this.perform(action, options, at, true);
      })();
      return true;
    }
    const writes = applyAction(action, this.sessions, this.settings, at, this.newId, {
      intention: options.intention,
      checkInFloor: this.checkInFloor(),
      startedOn: this.device,
    });
    if (!writes) return false;
    // A Take a break tapped here is a new offer with its own 5 seconds, even
    // when a clock set back gives it the same end as an earlier one.
    if (action === "takeBreak") this.undoEnds = null;
    this.write(writes);
    this.refresh();
    options.onStarted?.();
    return true;
  }

  /**
   * Reads the local store, as after a change made outside the controller (a
   * tag deleted from History). A request made during a read reads again after it.
   */
  reload(): Promise<void> {
    if (this.reloading) {
      this.reloadAgain = true;
      return this.reloading;
    }
    const generation = this.generation;
    const run: Promise<void> = (async () => {
      do {
        this.reloadAgain = false;
        await this.read(generation);
      } while (this.reloadAgain && generation === this.generation);
    })().finally(() => {
      if (this.reloading === run) this.reloading = null;
    });
    this.reloading = run;
    return run;
  }

  private async read(generation: number) {
    let read: [Session[], Settings] | null = null;
    try {
      // Read once every write so far has landed, and again if a tap wrote
      // meanwhile, so what is read is never older than what's in memory.
      let writesBefore: number;
      do {
        writesBefore = this.writes;
        await this.saving;
        if (generation !== this.generation) return;
        read = await Promise.all([this.store.loadSessions(), this.store.loadSettings()]);
      } while (this.writes !== writesBefore);
    } catch (error) {
      // An earlier read in the loop is stale by now: keep what's in memory.
      read = null;
      console.error("Couldn't read the local store", error);
    }
    if (generation !== this.generation) return;
    if (!read) {
      if (!this.loaded && !this.snapshot.failed) this.emit({ ...this.snapshot, failed: true });
      // Retry while running, so a change made elsewhere isn't missed until
      // the next focus. Its own timer: a cross-fade mustn't cancel it.
      this.clearRetry();
      this.retryTimer = setTimeout(() => {
        this.retryTimer = null;
        if (generation === this.generation) void this.reload();
      }, RETRY_MS);
      return;
    }
    this.clearRetry();
    [this.sessions, this.settings] = read;
    this.loaded = true;
    this.reconciling = false;
    this.refresh();
    this.settleUnsaved();
  }

  /**
   * The save warning stays until the screen matches what the store holds:
   * nothing pending, no refusal awaiting its re-read, and a refused phase no
   * longer on the stage (it stays there while it fades out).
   */
  private settleUnsaved() {
    const { unsaved, shown, state } = this.snapshot;
    if (unsaved && this.pendingWrites === 0 && !this.reconciling && shown === state) {
      this.emit({ ...this.snapshot, unsaved: false });
    }
  }

  private write(writes: Session[]) {
    const basis = currentSession(this.sessions);
    this.sessions = mergeSessions(this.sessions, writes);
    this.enqueue(() => this.store.commit(basis, writes));
  }

  /**
   * Queues a change to the local store. `run` resolves to whether it was
   * written: false when another window's change came first.
   */
  private enqueue(run: () => Promise<boolean>) {
    this.writes += 1;
    this.pendingWrites += 1;
    const generation = this.generation;
    // A failed write is retried until it lands. Later writes queue behind it,
    // so a tap that depends on it (Take a break after Start Focus) never
    // reaches the store before the change it builds on.
    const attempt = async (): Promise<void> => {
      let committed: boolean;
      try {
        committed = await run();
      } catch (error) {
        console.error("Couldn't save the change", error);
        if (!this.snapshot.unsaved) this.emit({ ...this.snapshot, unsaved: true });
        await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
        return attempt();
      }
      this.pendingWrites -= 1;
      if (!committed) {
        // Another window changed the Session first: show what is stored.
        this.reconciling = true;
        if (generation === this.generation) void this.reload();
      }
      this.settleUnsaved();
    };
    this.saving = this.saving.then(attempt);
  }

  /** Re-derives the state at `now` and repaints if anything visible changed. */
  private refresh() {
    if (!this.loaded) return;
    const now = this.now();
    const previous = this.snapshot;
    let state = this.derive(now);

    // A Break that has run out is recorded with its planned end.
    if (state.kind === "breakEnded" && state.session.breakEnd === null) {
      const settled = settleBreak(this.sessions, now);
      if (settled) {
        this.write([settled]);
        state = deriveState(this.sessions, this.settings, now);
      }
    }

    // A sheet that appears, changes or goes takes no tap meant for what was there.
    if (sheetOf(state) !== sheetOf(previous.state)) this.holdTaps();

    if (!previous.ready) {
      this.emit({ ...previous, ready: true, failed: false, state, shown: state, ...labels(state) });
      return;
    }

    if (state.kind !== previous.state.kind) {
      if (
        previous.state.kind === "break" &&
        state.kind === "breakEnded" &&
        now - state.breakEndedAt <= CHIME_LATE_MS &&
        this.settings.chime &&
        this.isVisible()
      ) {
        this.chime.play();
      }
      this.swap(state);
      return;
    }

    if (viewKey(state) === viewKey(previous.state)) {
      // A correction that looks the same: keep it, so a later tick doesn't
      // mistake the passing time for another window's change.
      if (recordKey(state) !== recordKey(previous.state) || previous.sessions !== this.sessions) {
        this.emit({
          ...previous,
          state,
          shown: previous.stage === "out" ? previous.shown : state,
          ...(previous.labelOut ? {} : labels(state)),
        });
      }
      return;
    }
    this.emit({
      ...previous,
      state,
      shown: previous.stage === "out" ? previous.shown : state,
      ...(previous.labelOut ? {} : labels(state)),
      // Another window's change corrected the screen in place: say so again.
      announcement:
        recordKey(state) === recordKey(previous.state) ? previous.announcement : announce(state),
    });
  }

  /** The state at `now`, with the Check-in and Undo held to what this screen has seen. */
  private derive(now: number): TimerState {
    const state = deriveState(this.sessions, this.settings, now, this.checkInFloor());
    if (state.kind === "focus" && (state.checkIn === "due" || state.checkIn === "forgotten")) {
      const key = `${state.session.id} ${state.session.focusStart}`;
      if (state.checkIn === "forgotten") {
        this.checkInSeen = { key, forgottenAt: -Infinity };
      } else if (this.checkInSeen?.key !== key) {
        const left = state.checkInAt + CHECK_IN_WINDOW_MS - now;
        this.checkInSeen = { key, forgottenAt: this.monotonic() + left };
      }
    }
    return this.limitUndo(state, now);
  }

  /**
   * The running Focus's Check-in as this screen has seen it: due once shown,
   * forgotten once its window has run out on the monotonic clock. The wall
   * clock still moves it on: a device asleep for hours barely moves the
   * monotonic clock.
   */
  private checkInFloor(): CheckInFloor {
    const session = currentSession(this.sessions);
    if (!session || session.focusEnd !== null || session.checkInAnsweredAt !== null) return null;
    if (this.checkInSeen?.key !== `${session.id} ${session.focusStart}`) return null;
    return this.monotonic() >= this.checkInSeen.forgottenAt ? "forgotten" : "due";
  }

  /** Undo ends 5 seconds after the Focus did, measured on the monotonic clock once seen. */
  private limitUndo(state: TimerState, now: number): TimerState {
    if (state.kind !== "breakOffer") return state;
    // Each Take a break is its own offer, even when a clock set back gives
    // two of them the same clamped end: key by when it was tapped.
    const key = `${state.session.id} ${state.undoUntil}`;
    if (this.undoEnds?.key !== key) {
      const left = state.undoable ? state.undoUntil - now : -Infinity;
      this.undoEnds = { key, at: this.monotonic() + left };
    }
    return state.undoable && this.monotonic() >= this.undoEnds.at
      ? { ...state, undoable: false }
      : state;
  }

  /** The in-place cross-fade: the stage fades out, swaps, then fades in. */
  private swap(state: TimerState) {
    this.clearSwap();
    this.guardUntil = this.monotonic() + TAP_GUARD_MS;
    const previous = this.snapshot;
    this.emit({
      ...previous,
      state,
      shown: previous.stage === "out" ? previous.shown : previous.state,
      stage: "out",
      labelOut: true,
      announcement: announce(state),
    });
    this.timers.push(
      setTimeout(() => {
        this.emit({ ...this.snapshot, ...labels(this.snapshot.state), labelOut: false });
      }, LABEL_FADE_MS),
      setTimeout(() => {
        this.emit({ ...this.snapshot, shown: this.snapshot.state, stage: "enter" });
        this.settleUnsaved();
        const generation = this.generation;
        this.afterPaint(() => {
          if (generation === this.generation && this.snapshot.stage === "enter") {
            this.emit({ ...this.snapshot, stage: "in" });
          }
        });
      }, STAGE_OUT_MS),
    );
  }

  private clearSwap() {
    for (const timer of this.timers) clearTimeout(timer);
    this.timers = [];
  }

  private clearRetry() {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
  }

  private emit(snapshot: TimerSnapshot) {
    this.snapshot = { ...snapshot, sessions: this.sessions };
    for (const listener of this.listeners) listener();
  }
}

function mergeSessions(base: readonly Session[], writes: readonly Session[]): Session[] {
  const byId = new Map(base.map((session) => [session.id, session]));
  for (const session of writes) byId.set(session.id, session);
  return [...byId.values()];
}
