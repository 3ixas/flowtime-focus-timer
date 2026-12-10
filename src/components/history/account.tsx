// The account behind Settings' Account row (#42; DESIGN.md, Account): sign in
// with a 6-digit email code, or, signed in, sign out. And the privacy note,
// linked from here and from Settings.
import { useRef, useState, type ReactNode, type SubmitEvent } from "react";
import {
  accountOf,
  looksLikeEmail,
  normalEmail,
  type SendResult,
  sendCode,
  signOut,
  verifyCode,
  type VerifyResult,
} from "@/lib/account/client";
import type { TimerController } from "@/components/timer/timer-controller";
import { useDevice, useDeviceStore } from "./settings";

const primaryButton =
  "flex h-14 w-full items-center justify-center rounded-button bg-ink text-[17px] font-semibold text-on-ink";
const field = "timer-field h-12 w-full rounded-[14px] bg-surface px-4 text-base placeholder:text-muted";
const quiet = "flex h-11 items-center text-base font-medium text-muted";
const card = "settings-group rounded-2xl bg-surface px-4";
const row = "flex min-h-14 w-full items-center justify-between gap-4 py-2.5 text-left";

const SENT: Record<Exclude<SendResult, "sent">, string> = {
  notOpen: "Flowtime isn’t open for new accounts yet.",
  tooMany: "Too many tries. Try again in a few minutes.",
  invalid: "Check the email address.",
  failed: "Couldn’t send the code. Try again.",
};

const VERIFIED: Record<Exclude<VerifyResult, "signedIn">, string> = {
  wrong: "That code didn’t work. Check it, or send a new one.",
  tooMany: "Too many tries. Try again in a few minutes.",
  failed: "Couldn’t sign in. Try again.",
};

/** Settings → Account. Signing in or out returns to Settings, whose Account row shows the result. */
export function AccountView({
  controller,
  onPrivacy,
  done,
}: {
  controller: TimerController;
  onPrivacy: () => void;
  done: () => void;
}) {
  const open = useDeviceStore(controller);
  const device = useDevice(open);
  if (!open || !device) return null;
  const email = accountOf(device);
  return email ? (
    <SignedIn email={email} onSignOut={(anyway) => signOut(open, { anyway })} done={done} />
  ) : (
    <SignIn onVerify={(address, code) => verifyCode(open, address, code)} onPrivacy={onPrivacy} done={done} />
  );
}

function SignIn({
  onVerify,
  onPrivacy,
  done,
}: {
  onVerify: (email: string, code: string) => Promise<VerifyResult>;
  onPrivacy: () => void;
  done: () => void;
}) {
  const [email, setEmail] = useState("");
  // The address the code went to: the code step while set.
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  // Where Turnstile shows a challenge, if Cloudflare asks for a tap: inside
  // History, since a modal sheet leaves the rest of the page inert.
  const challenge = useRef<HTMLDivElement>(null);

  const run = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setProblem(null);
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
      setProblem(VERIFIED[result]);
    });
  };

  return (
    <form noValidate onSubmit={signIn}>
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
          className={`${field} mt-1`}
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
      <button type="submit" className={primaryButton} aria-disabled={busy || undefined}>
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
  onSignOut,
  done,
}: {
  email: string;
  onSignOut: (anyway: boolean) => ReturnType<typeof signOut>;
  done: () => void;
}) {
  const [busy, setBusy] = useState(false);
  // Changes the server hasn't taken: asked about before they're dropped.
  const [unsent, setUnsent] = useState<number | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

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
      </div>
      <div className={`${card} mt-4`}>
        {unsent === null ? (
          <button type="button" className={row} aria-disabled={busy || undefined} onClick={() => void leave(false)}>
            <span className="text-base">Sign out</span>
          </button>
        ) : (
          <div role="alertdialog" aria-labelledby="unsent" className="py-3">
            <p id="unsent" className="text-base">
              {unsent === 1 ? "1 change hasn’t synced." : `${unsent} changes haven’t synced.`} Sign out anyway?
            </p>
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                className="flex h-11 flex-1 items-center justify-center rounded-xl bg-ink text-[15px] font-semibold text-on-ink"
                aria-disabled={busy || undefined}
                onClick={() => void leave(true)}
              >
                Sign out
              </button>
              <button type="button" className="settings-choice flex h-11 flex-1 items-center justify-center rounded-xl text-[15px] font-medium" onClick={() => setUnsent(null)}>
                Cancel
              </button>
            </div>
          </div>
        )}
        {/* Wired by the account-deletion slice. */}
        <button type="button" className={`settings-row ${row}`} disabled>
          <span className="text-base">Delete account</span>
        </button>
      </div>
      <Problem text={problem} />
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
        Your Sessions, Notes, tags and settings. They stay on this device.
      </Part>
      <Part title="On the server">
        With Alerts on, this device’s push subscription and its Alerts: when each was due and whether it was delivered.
        With an account, your email address.
      </Part>
      <Part title="Services">
        Supabase holds the server’s data, Vercel runs the app and schedules Alerts, Apple Push delivers them, Resend
        sends sign-in codes and Cloudflare checks for bots. There’s no analytics.
      </Part>
      <Part title="Where, and who can see it">
        The server’s data is held in the UK. Flowtime’s owner can technically see what is stored there.
      </Part>
      <Part title="Deleting it">
        Signing out removes this device’s subscription. Delete account, coming soon, will remove everything the server
        holds about you. Clearing this site’s data in your browser removes what’s on this device.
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

