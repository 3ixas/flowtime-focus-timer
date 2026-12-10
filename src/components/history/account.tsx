// The account behind Settings' Account row (#42, #43; DESIGN.md, Account):
// sign in with a passkey or a 6-digit email code, add a passkey, or, signed
// in, sign out or delete the account (#46). Signing in adds this device's
// History to the account (#44).
// And the privacy note, linked from here and from Settings.
import { useCallback, useEffect, useRef, useState, type ReactNode, type SubmitEvent } from "react";
import {
  accountOf,
  accountPasskeys,
  type AddResult,
  addPasskey,
  CEREMONY_EARLY_MS,
  type Ceremony,
  deleteAccount,
  type DeleteResult,
  fresh,
  joinHistory,
  looksLikeEmail,
  normalEmail,
  type Passkey,
  type PasskeyResult,
  passkeysSupported,
  preparePasskey,
  preparePasskeySignIn,
  type SendResult,
  sendCode,
  signInWithPasskey,
  signOut,
  TooManyTries,
  verifyCode,
  type VerifyResult,
} from "@/lib/account/client";
import type { DeviceStore } from "@/lib/alerts/device";
import type { TimerController } from "@/components/timer/timer-controller";
import type { Session } from "@/lib/session/engine";
import type { Tag } from "@/lib/session/tags";
import { exportCsv, useDevice, useDeviceStore } from "./settings";

const primaryButton =
  "flex h-14 w-full items-center justify-center rounded-button bg-ink text-[17px] font-semibold text-on-ink";
/** Outlined: the email code under a passkey, the one primary action. */
const secondaryButton = "settings-choice flex h-14 w-full items-center justify-center rounded-button text-[17px] font-semibold";
const field = "timer-field h-12 w-full rounded-[14px] bg-surface px-4 text-base placeholder:text-muted";
const quiet = "flex h-11 items-center text-base font-medium text-muted";
const card = "settings-group rounded-2xl bg-surface px-4";
/** The pair of buttons in a card's question: the answer it leads to, then the way back. */
const filled = "flex h-11 flex-1 items-center justify-center rounded-xl bg-ink text-[15px] font-semibold text-on-ink";
const outlined = "settings-choice flex h-11 flex-1 items-center justify-center rounded-xl text-[15px] font-medium";
const row = "flex min-h-14 w-full items-center justify-between gap-4 py-2.5 text-left";

const SENT: Record<Exclude<SendResult, "sent">, string> = {
  notOpen: "Flowtime isn’t open for new accounts yet.",
  tooMany: "Too many tries. Try again in a few minutes.",
  invalid: "Check the email address.",
  failed: "Couldn’t send the code. Try again.",
};

const VERIFIED: Record<Exclude<VerifyResult, "signedIn" | "addPasskey">, string> = {
  wrong: "That code didn’t work. Check it, or send a new one.",
  tooMany: "Too many tries. Try again in a few minutes.",
  failed: "Couldn’t sign in. Try again.",
};

/** A passkey sign-in that didn't happen falls back to the email code. */
const PASSKEY: Record<Exclude<PasskeyResult, "signedIn">, string> = {
  cancelled: "No passkey used. Sign in with an email code instead.",
  tooMany: "Too many tries. Try again in a few minutes, or use an email code.",
  failed: "Couldn’t sign in with a passkey. Try again, or use an email code.",
};

const ADDED: Record<Exclude<AddResult, "added">, string> = {
  cancelled: "No passkey added.",
  tooMany: "Too many tries. Try again in a few minutes.",
  failed: "Couldn’t add a passkey. Try again.",
};

/** How long to wait before asking for a challenge again after one was refused for too many tries. */
const RETRY_AFTER_REFUSAL_MS = 60_000;

/**
 * A passkey ceremony fetched ahead of the tap (Safari allows a ceremony only
 * in the tap's own turn), and fetched again before its challenge expires, or
 * a minute on while it is refused for too many tries (asking at once would
 * only repeat that, and a challenge fetched on the tap is one Safari may
 * refuse).
 */
function useCeremony<Options>(prepare: (() => Promise<Ceremony<Options>>) | null) {
  const [ceremony, setCeremony] = useState<Ceremony<Options> | null>(null);
  const preparing = useRef<Promise<Ceremony<Options> | null> | null>(null);
  // The last fetch was refused for too many tries.
  const refused = useRef(false);
  const live = useRef(true);
  const retry = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const refetch = useCallback(function refetch(): Promise<Ceremony<Options> | null> {
    if (!prepare) return Promise.resolve(null);
    clearTimeout(retry.current);
    const next = prepare().then(
      (ready) => {
        if (preparing.current !== next) return ready;
        refused.current = false;
        if (live.current) setCeremony(ready);
        return ready;
      },
      (error: unknown) => {
        console.error("Couldn't get a passkey challenge", error);
        if (preparing.current !== next) return null;
        // Not kept: the tap asks again.
        preparing.current = null;
        refused.current = error instanceof TooManyTries;
        if (refused.current && live.current) {
          retry.current = setTimeout(() => void refetch(), RETRY_AFTER_REFUSAL_MS);
        }
        return null;
      },
    );
    preparing.current = next;
    return next;
  }, [prepare]);
  useEffect(() => {
    live.current = true;
    void refetch();
    return () => {
      live.current = false;
      preparing.current = null;
      clearTimeout(retry.current);
    };
  }, [refetch]);
  useEffect(() => {
    if (!fresh(ceremony)) return;
    const timer = setTimeout(() => void refetch(), ceremony.expiresAt - CEREMONY_EARLY_MS - Date.now());
    return () => clearTimeout(timer);
  }, [ceremony, refetch]);
  /** Hands out a ceremony, once: it is spent by being run. */
  const spend = (spent: Ceremony<Options>) => {
    preparing.current = null;
    setCeremony(null);
    return spent;
  };
  /**
   * Runs `begin` with a ceremony: the one ready, started in this call's own
   * turn (call it straight from the tap, before any await); or else one
   * fetched now (`late`), which Safari may then refuse, no gesture being left.
   */
  const start = <Result,>(
    begin: (ceremony: Ceremony<Options>, late: boolean) => Promise<Result>,
  ): Promise<Result | "tooMany" | "failed"> => {
    if (fresh(ceremony)) return begin(spend(ceremony), false);
    return (async () => {
      const next = await (preparing.current ?? refetch());
      if (!next || !fresh(next)) return refused.current ? "tooMany" : "failed";
      return begin(spend(next), true);
    })();
  };
  /** Another ceremony once one is spent, for trying again (while refused, the retry already waits). */
  const again = () => {
    if (!refused.current) void refetch();
  };
  return { start, again };
}

/** What Settings says once this device's History has joined the account. */
export const addedText = (count: number) =>
  `Added ${count} ${count === 1 ? "Session" : "Sessions"} from this device.`;

/** What Settings says once the account is deleted. */
export const DELETED = "Account deleted.";
/** What Settings says when the device's session had ended, so it couldn't ask for the deletion. */
export const SIGNED_OUT_INSTEAD = "Signed out. Sign in again to delete the account.";

/**
 * Settings → Account. Signing in or out, or deleting the account, returns to
 * Settings, whose Account row shows the result; signing in that added this
 * device's Sessions to the account, or deleting it, says so there (`done`'s
 * notice).
 */
export function AccountView({
  controller,
  sessions,
  tags,
  onPrivacy,
  done: returned,
}: {
  controller: TimerController;
  /** For the export offered before deleting the account. */
  sessions: readonly Session[];
  tags: readonly Tag[];
  onPrivacy: () => void;
  done: (notice?: string) => void;
}) {
  const open = useDeviceStore(controller);
  const device = useDevice(open);
  // Set once the sign-in has added this device's History to the account.
  const notice = useRef<string | undefined>(undefined);
  const done = () => returned(notice.current);
  // Signing in: the sign-in steps stay until it has finished, though the
  // device is already the account's.
  const [signingIn, setSigningIn] = useState(false);
  // Adding a passkey: offered after a code sign-in to an account without
  // one (returning to Settings after), or asked for when signed in.
  const [adding, setAdding] = useState<"offered" | "asked" | null>(null);
  if (!open || !device) return null;
  const email = accountOf(device);
  // `work` starts at once, in the caller's turn: a passkey ceremony needs the tap's.
  const signingInWith = async <Result,>(work: () => Promise<Result>, then?: (result: Result) => void) => {
    setSigningIn(true);
    try {
      const result = await work();
      if (result === "signedIn" || result === "addPasskey") {
        // Joined without asking; said only once the Sessions are on the account.
        const added = await joinHistory(open).catch((error: unknown) => {
          console.error("Couldn't add this device's History", error);
          return 0;
        });
        if (added > 0) notice.current = addedText(added);
      }
      then?.(result);
      return result;
    } finally {
      setSigningIn(false);
    }
  };
  if (email && adding) {
    return (
      <AddPasskey
        open={open}
        offered={adding === "offered"}
        done={adding === "offered" ? done : () => setAdding(null)}
      />
    );
  }
  return email && !signingIn ? (
    <SignedIn
      email={email}
      open={open}
      onAddPasskey={() => setAdding("asked")}
      onSignOut={(anyway) => signOut(open, { anyway })}
      onExport={() => exportCsv(sessions, tags, controller.time())}
      onDelete={() => deleteAccount(open)}
      done={done}
      deleted={returned}
    />
  ) : (
    <SignIn
      onVerify={(address, code) =>
        signingInWith(
          () => verifyCode(open, address, code),
          (result) => result === "addPasskey" && setAdding("offered"),
        )
      }
      onPasskey={(ceremony, late) => signingInWith(() => signInWithPasskey(open, ceremony, { late }))}
      onPrivacy={onPrivacy}
      done={done}
    />
  );
}

function SignIn({
  onVerify,
  onPasskey,
  onPrivacy,
  done,
}: {
  onVerify: (email: string, code: string) => Promise<VerifyResult>;
  onPasskey: (ceremony: Ceremony<PublicKeyCredentialRequestOptions>, late: boolean) => Promise<PasskeyResult>;
  onPrivacy: () => void;
  done: () => void;
}) {
  const [email, setEmail] = useState("");
  // The address the code went to: the code step while set.
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // A passkey sign-in that didn't happen: said under its button, not the field.
  const [passkeyProblem, setPasskeyProblem] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  // Where Turnstile shows a challenge, if Cloudflare asks for a tap: inside
  // History, since a modal sheet leaves the rest of the page inert.
  const challenge = useRef<HTMLDivElement>(null);
  const [withPasskey] = useState(passkeysSupported);
  const prepare = useCallback(() => preparePasskeySignIn(challenge.current ?? undefined), []);
  const passkey = useCeremony(withPasskey ? prepare : null);

  const run = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    setPasskeyProblem(null);
    setStatus("");
    try {
      await work();
    } finally {
      setBusy(false);
    }
  };

  const send = (to: string, again = false) =>
    run(async () => {
      if (!looksLikeEmail(to)) return setProblem(SENT.invalid);
      const result = await sendCode(to, challenge.current ?? undefined);
      if (result !== "sent") return setProblem(SENT[result]);
      setSentTo(normalEmail(to));
      setCode("");
      if (again) setStatus("New code sent.");
    });

  const signIn = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!sentTo) return void send(email);
    void run(async () => {
      if (!/^\d{6}$/.test(code)) return setProblem(VERIFIED.wrong);
      const result = await onVerify(sentTo, code);
      if (result === "signedIn") return done();
      // The view moves on to offering a passkey.
      if (result === "addPasskey") return;
      setProblem(VERIFIED[result]);
    });
  };

  const usePasskey = () => {
    if (busy) return;
    // Started here, before anything is awaited: Safari allows the ceremony
    // only in the tap's own turn.
    const started = passkey.start(onPasskey);
    void run(async () => {
      const result = await started;
      if (result === "signedIn") return done();
      setPasskeyProblem(PASSKEY[result]);
      passkey.again();
    });
  };

  return (
    <form noValidate onSubmit={signIn}>
      {withPasskey && !sentTo && (
        <>
          <button type="button" className={`${primaryButton} mt-1`} aria-disabled={busy || undefined} onClick={usePasskey}>
            Sign in with passkey
          </button>
          <Problem text={passkeyProblem} />
        </>
      )}
      {sentTo ? (
        <>
          <p className="mt-1 text-base text-muted">
            Enter the code sent to <span className="break-all text-ink">{sentTo}</span>.
          </p>
          <input
            // A new step: the field the person types in next.
            key="code"
            className={`${field} mt-4 text-center text-[20px] tracking-[0.3em]`}
            aria-label="Code"
            placeholder="000000"
            autoComplete="one-time-code"
            inputMode="numeric"
            enterKeyHint="go"
            autoFocus
            value={code}
            onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
          />
        </>
      ) : (
        <input
          key="email"
          className={`${field} ${withPasskey ? "mt-2" : "mt-1"}`}
          type="email"
          aria-label="Email"
          placeholder="Email"
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          enterKeyHint="send"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
      )}
      <Problem text={problem} />
      <button
        type="submit"
        className={withPasskey && !sentTo ? `${secondaryButton} mt-3` : primaryButton}
        aria-disabled={busy || undefined}
      >
        {sentTo ? "Sign in" : "Send code"}
      </button>
      {sentTo && (
        <div className="mt-2 flex justify-between gap-4">
          <button type="button" className={quiet} aria-disabled={busy || undefined} onClick={() => void send(sentTo, true)}>
            Send a new code
          </button>
          <button
            type="button"
            className={quiet}
            onClick={() => {
              setSentTo(null);
              setProblem(null);
              setStatus("");
            }}
          >
            Change email
          </button>
        </div>
      )}
      <p role="status" className="mt-2 text-[14.5px] text-muted empty:hidden">
        {status}
      </p>
      {/* Empty until Cloudflare asks for a tap: no space for nothing. */}
      <div ref={challenge} className="mt-3 empty:hidden" />
      <button type="button" className={`${quiet} mt-4`} onClick={onPrivacy}>
        Privacy
      </button>
    </form>
  );
}

function SignedIn({
  email,
  open,
  onAddPasskey,
  onSignOut,
  onExport,
  onDelete,
  done,
  deleted,
}: {
  email: string;
  open: DeviceStore;
  onAddPasskey: () => void;
  onSignOut: (anyway: boolean) => ReturnType<typeof signOut>;
  /** False when the export wasn't saved. */
  onExport: () => Promise<boolean>;
  onDelete: () => Promise<DeleteResult>;
  done: () => void;
  /** Returns to Settings, saying what happened. */
  deleted: (notice: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  // The account's passkeys: no row while loading; when they can't be
  // known, adding one is still offered (one already on this device is kept).
  const [passkeys, setPasskeys] = useState<Passkey[] | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    void accountPasskeys(open).then((known) => {
      if (live) setPasskeys(known);
    });
    return () => {
      live = false;
    };
  }, [open]);
  // Changes the server hasn't taken: asked about before signing out.
  const [unsent, setUnsent] = useState<number | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // Deleting the account: the export offered first, then the confirmation.
  const [deleting, setDeleting] = useState<"export" | "confirm" | null>(null);
  // Each question replaces the row or answer that led to it: focus moves to
  // its first step (Export CSV), then its safe answer (Cancel).
  // Cancelled, focus returns to the row that asked.
  const answer = useRef<HTMLButtonElement>(null);
  const deleteRow = useRef<HTMLButtonElement>(null);
  const asked = useRef(false);
  useEffect(() => {
    if (deleting) answer.current?.focus();
    else if (asked.current) deleteRow.current?.focus();
    asked.current = deleting !== null;
  }, [deleting]);

  const step = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    try {
      await work();
    } finally {
      setBusy(false);
    }
  };
  const exported = () =>
    step(async () => {
      if (await onExport()) setDeleting("confirm");
    });
  const remove = () =>
    step(async () => {
      const result = await onDelete();
      if (result === "deleted") return deleted(DELETED);
      // The session had already ended: signed out, as any device would be.
      if (result === "signedOut") return deleted(SIGNED_OUT_INSTEAD);
      setProblem("Couldn’t delete the account. Try again.");
    });

  const leave = async (anyway: boolean) => {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    try {
      const result = await onSignOut(anyway);
      if (result === "signedOut") return done();
      setUnsent(result.unsent);
    } catch (error) {
      console.error("Couldn't sign out", error);
      setUnsent(null);
      setProblem("Couldn’t sign out. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className={`${card} mt-1`}>
        <div className={row}>
          <span className="text-base">Email</span>
          <span className="min-w-0 truncate text-base text-muted">{email}</span>
        </div>
        {passkeys !== undefined &&
          (passkeys?.length ? (
            <div className={row}>
              <span className="text-base">Passkey</span>
              <span className="min-w-0 truncate text-base text-muted">
                {passkeys.length > 1 ? `${passkeys.length} passkeys` : (passkeys[0].friendly_name || "On")}
              </span>
            </div>
          ) : (
            passkeysSupported() && (
              <button type="button" className={row} onClick={onAddPasskey}>
                <span className="text-base">Add a passkey</span>
              </button>
            )
          ))}
      </div>
      <div className={`${card} mt-4`}>
        {deleting === "export" ? (
          <div role="alertdialog" aria-labelledby="delete-export" className="py-3">
            <p id="delete-export" className="text-base">
              Deleting the account removes your History from the server and signs out every device. Export it first?
            </p>
            <div className="mt-3 flex gap-2">
              <button ref={answer} type="button" className={filled} aria-disabled={busy || undefined} onClick={() => void exported()}>
                Export CSV
              </button>
              <button type="button" className={outlined} aria-disabled={busy || undefined} onClick={() => !busy && setDeleting("confirm")}>
                Continue
              </button>
            </div>
          </div>
        ) : deleting === "confirm" ? (
          <div role="alertdialog" aria-labelledby="delete-confirm" className="py-3">
            <p id="delete-confirm" className="text-base">
              Delete the account? This can’t be undone.
            </p>
            <div className="mt-3 flex gap-2">
              <button type="button" className={filled} aria-disabled={busy || undefined} onClick={() => void remove()}>
                Delete account
              </button>
              {/* Held while the deletion is asked for: its answer decides what shows. */}
              <button
                ref={answer}
                type="button"
                className={outlined}
                aria-disabled={busy || undefined}
                onClick={() => {
                  if (busy) return;
                  setDeleting(null);
                  setProblem(null);
                }}
              >
                Cancel
              </button>
            </div>
          </div>
        ) : unsent === null ? (
          <button type="button" className={row} aria-disabled={busy || undefined} onClick={() => void leave(false)}>
            <span className="text-base">Sign out</span>
          </button>
        ) : (
          <div role="alertdialog" aria-labelledby="unsent" className="py-3">
            <p id="unsent" className="text-base">
              {unsent === 1 ? "1 change hasn’t synced." : `${unsent} changes haven’t synced.`} Sign out anyway?
            </p>
            <div className="mt-3 flex gap-2">
              <button type="button" className={filled} aria-disabled={busy || undefined} onClick={() => void leave(true)}>
                Sign out
              </button>
              <button type="button" className={outlined} onClick={() => setUnsent(null)}>
                Cancel
              </button>
            </div>
          </div>
        )}
        {deleting === null && unsent === null && (
          <button
            ref={deleteRow}
            type="button"
            className={`settings-row ${row}`}
            aria-disabled={busy || undefined}
            onClick={() => {
              if (busy) return;
              setProblem(null);
              setDeleting("export");
            }}
          >
            <span className="text-base">Delete account</span>
          </button>
        )}
      </div>
      <Problem text={problem} />
    </>
  );
}

/**
 * Adding a passkey: offered after a code sign-in to an account without one,
 * or asked for from the signed-in view. Either way the email code stays the
 * way back in.
 */
function AddPasskey({ open, offered, done }: { open: DeviceStore; offered: boolean; done: () => void }) {
  const prepare = useCallback(() => preparePasskey(open), [open]);
  const passkey = useCeremony(prepare);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const add = async () => {
    if (busy) return;
    // Started here, before anything is awaited: Safari allows the ceremony
    // only in the tap's own turn.
    const started = passkey.start((ceremony, late) => addPasskey(open, ceremony, { late }));
    setBusy(true);
    setProblem(null);
    try {
      const result = await started;
      if (result === "added") return done();
      setProblem(ADDED[result]);
      passkey.again();
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <p className="mt-1 text-base text-muted">Sign in with a passkey next time, instead of a code.</p>
      <button type="button" className={`${primaryButton} mt-4`} aria-disabled={busy || undefined} onClick={() => void add()}>
        Add passkey
      </button>
      <Problem text={problem} />
      <button type="button" className={quiet} onClick={done}>
        {offered ? "Not now" : "Cancel"}
      </button>
    </>
  );
}

function Problem({ text }: { text: string | null }) {
  return (
    <p role="alert" className="mt-2 min-h-6 text-[14.5px] text-focus-ink">
      {text}
    </p>
  );
}

/** The privacy note (DESIGN.md, Account): what is kept where, and by whom. */
export function PrivacyView() {
  return (
    <div className="mt-1 flex flex-col gap-5 pb-6 text-base">
      <Part title="On this device">
        Your Sessions, Notes, tags and settings. Without an account, they stay on this device.
      </Part>
      <Part title="On the server">
        With Alerts on, this device’s push subscription and its Alerts: when each was due and whether it was delivered.
        With an account, your email address, your passkeys’ public keys, and your Sessions, Notes, tags and settings,
        so your devices share them.
      </Part>
      <Part title="Services">
        Supabase holds the server’s data, Vercel runs the app and schedules Alerts, Apple Push delivers them, Resend
        sends sign-in codes and Cloudflare checks for bots. There’s no analytics.
      </Part>
      <Part title="Where, and who can see it">
        The server’s data is held in the UK. Flowtime’s owner can technically see what is stored there.
      </Part>
      <Part title="Deleting it">
        Signing out removes this device’s subscription and the History it has synced; the account keeps it. Delete
        account removes everything the server holds about you at once, and signs out every device. Without an
        account, turning Alerts off removes this device’s subscription and Alerts from the server. Clearing this
        site’s data in your browser removes what’s on this device.
      </Part>
    </div>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="font-semibold">{title}</h3>
      <p className="mt-1 text-muted">{children}</p>
    </section>
  );
}

