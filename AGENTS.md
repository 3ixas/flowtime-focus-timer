<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

# Flowtime: agent guide

Flowtime is a Flowtime-technique timer for one person on iPhone (an installed Home Screen web app) and MacBook (the Safari Dock app), live at `flowtime.eliasb.dev`. This repository is mid-rebuild: the first version is tagged `v1-final`; nothing from it carries over except the lessons below.

## Read before you work

- **The ticket** you were given. Its acceptance criteria are the contract.
- **[Spec: Flowtime clean-slate rebuild](https://github.com/3ixas/flowtime-focus-timer/issues/24).** Its Implementation and Testing Decisions govern every slice. The decision tickets it links win over its summary.
- **[`GLOSSARY.md`](GLOSSARY.md).** Use its terms (Focus, Break, Session, Intention, Note, Alert, Check-in, Forgotten Focus, Correction) in code, copy, tests and commits, and avoid the words it lists under _Avoid_.
- **[`DESIGN.md`](DESIGN.md).** The visual and interaction contract: tokens, type, screens, copy, the core-loop rules and their acceptance criteria. The prototypes and renders are in [`docs/design/`](docs/design/).
- **[`docs/evidence/README.md`](docs/evidence/README.md)** when a ticket names an evidence item: record it there when the check runs.

## Commands

Node 26 (`.nvmrc`), the version Vercel runs.

```bash
npm ci
npm run dev          # http://localhost:3000
npm run type-check   # next typegen, then tsc
npm run lint
npm test             # Vitest, including the WCAG contrast test
npm run build        # next build, then the JS budget check
npm run test:e2e     # Playwright on WebKit against the build; run npm run build first
npm run test:integration  # Alerts, accounts, passkeys and RLS against a local Supabase (npx supabase start)
```

The Alert screens build only with Alert keys: CI builds with the stand-ins in `e2e/alerts.env` and runs `test:e2e` with `E2E_ALERTS=1`.

The first `test:e2e` on a machine needs `npx playwright install webkit`. The local Supabase runs on the CLI pinned in `package.json` (`npx supabase …`; CI pins the same version): older CLIs can't read its passkey settings.

## Gates

A slice merges only with CI green and an independent review. CI runs every gate on each PR:

- type check, lint, Vitest and build;
- Playwright on WebKit (iPhone and Mac Safari), with axe at zero violations in light and dark on every screen and state;
- the contrast test (`tests/contrast.test.ts`), which reads the colours from `src/app/globals.css` and checks text at 4.5:1 and control outlines at 3:1 on every ground, including the day light at and between its stops;
- the timer route's JavaScript at or under 150 kB gzipped (`scripts/check-js-budget.ts`), failing `npm run build` above it.

Vercel runs plain `next build` (`vercel.json`): its build adapter writes the prerendered HTML the budget check reads to a different place, and CI is the gate that blocks a merge.

Later slices add the security tests against a local Supabase. Every new screen or state gets an axe pass in both schemes.

Device proof runs on `flowtime.eliasb.dev` after merge, by Elias, at the four milestones in the spec. Preview URLs can't stand in: push subscriptions and passkeys are bound to the domain.

## Conventions

- **Branches:** `feature/…`, `fix/…`, `design/…`, `docs/…`, `chore/…` from `main`.
- **Commits:** `type(scope): description`, with types `feat`, `fix`, `design`, `refactor`, `test`, `docs`, `chore`. No tool attribution lines.
- **PRs** reference the ticket and show the proof for each acceptance criterion.
- **Styling:** Tailwind utilities use the `DESIGN.md` token names (`bg-bg`, `bg-surface`, `text-ink`, `text-muted`, `border-control`, `font-timer`). The shadcn/ui names map onto the same tokens, but shadcn's `muted` is a surface while ours is secondary text: adapt any added component that uses `bg-muted`. Change a token's value only in `src/app/globals.css` and `DESIGN.md` together.
- **Fonts:** Figtree for all interface text; Newsreader (`font-timer`) for the live timer number only. Every number uses tabular lining figures, set globally.
- **External services:** each one (a Supabase project, Resend, Turnstile, VAPID keys) needs Elias's yes before it is created.
- **Alerts in production:** the Supabase project is `ekvejkgueptqqtvytsgw` (`eu-west-2`), with anonymous sign-ins on and Turnstile as its captcha (the secret lives there). The Turnstile widget is Managed, for `flowtime.eliasb.dev` only. The Alert keys are Vercel Production variables only, so preview builds offer no Alerts; a changed public key reaches the site on the next Git deploy.
- **Accounts in production:** email codes go through Resend (free tier) as Supabase's custom SMTP, from `codes@flowtime.eliasb.dev` (domain verified in Resend, its DNS in Cloudflare), capped at 30 an hour. The `before_user_created` hook and the `guard_account_email` trigger allow an account only for the address in `public.owner`, set by hand in the production database and never committed (the repository is public). Email confirmation stays on: with it, the `refuse_passwords` trigger keeps anyone from holding a password to the owner's account. Auth settings (hook, SMTP, email confirmation, email templates from `supabase/templates/code.html`, rate limit, 10-minute codes) are set through the Management API; `supabase/config.toml` mirrors them locally, with Mailpit in place of Resend (so the hourly cap isn't exercised there).

- **Passkeys in production:** Supabase Auth's own passkeys (beta), relying-party ID `flowtime.eliasb.dev`, **fixed for good**: every passkey is bound to it, so changing it (or the domain) strands them all and the email code becomes the only way in. Origins: `https://flowtime.eliasb.dev` only, so preview URLs can't use passkeys. Set through the Management API (`passkey_enabled`, `webauthn_rp_id`, `webauthn_rp_display_name`, `webauthn_rp_origins`); locally `localhost`, in `supabase/config.toml`. Only a confirmed, non-anonymous user can add one; the passkey sign-in challenge sits behind Turnstile.
- **History sync:** Sessions, tags and account settings sync through `public.records` (read by RLS, written only by `push_records`), merged per field by edit time with deletes winning, the same rule in SQL and in `src/lib/sync/merge.ts`. One Session runs per account: `push_records` refuses a second running one and returns its id, and a partial unique index holds the rule. Each push is announced on the private Realtime Broadcast topic `records:<user id>` (policy on `realtime.messages`), which open devices answer by pulling; `tests/sync/` holds the three-device property tests (`SYNC_RUNS`, and `SYNC_SEED`/`SYNC_PATH` to replay a failure). A migration goes to production before the code that needs it merges: signing out clears the device's History, so a client must never run against a server that can't take its changes.
- **Alert limits and the ceiling (#48):** every Alert row is saved through `claim_alert` (service role), which counts and inserts under the person's advisory lock: 40 scheduled Alerts an hour, and 40 cancel records an hour apart from them (`alerts.record`). Each scheduled Alert, the owner's too, adds one to `public.alert_months` (UTC month); at 5,000 (35,000 Workflow events at 7 each, 70% of Hobby's 50,000) everyone but the owner (`is_owner`, the SQL twin of `isOwnerAccount`) gets 429 `{"error":"paused","until":"YYYY-MM-DD"}`. Keep `SCHEDULES_PER_HOUR` and `MONTHLY_CEILING` in `src/server/alerts/schedule.ts` equal to the SQL constants.
- **Daily clean-up:** Vercel Cron (`vercel.json`, once a day, free on Hobby) calls `GET /api/cleanup` with `Authorization: Bearer $CRON_SECRET` (a Vercel Production variable; without it the route 404s for everyone). It deletes anonymous identities unused for 30 days (`unused_identities`, then `delete_unused_identity`, which checks again under `claim_alert`'s lock and calls `delete_identity`; at most 500 a day) and keeps the free Supabase project awake. Vercel now calls Cron Jobs legacy (Schedules replaces them); they still run, and moving is a one-file change when needed.
- **Owner Alert page:** `/alerts` is a static, data-free page; `GET /api/owner/alerts?days=1|7|30` (`src/server/owner.ts`, `src/server/alert-log.ts`) answers only a confirmed, non-anonymous account whose email is `public.owner`'s, read with the secret key, and 404s for everyone else. It returns delivery fields only (`src/lib/alert-log.ts`). Reuse `ownerCheck` for anything else owner-only in TypeScript; a check that must hold inside a database lock uses SQL `is_owner(person)` (the ceiling exemption, #48), which mirrors `isOwnerAccount`: change both together.

## Lessons that still apply

From the first version:

- **Time is timestamps.** Store when things start and end and derive every duration from them; a repainting interval only redraws. Browsers throttle and suspend timers, so counting ticks drifts and a suspended page counts nothing.
- **Local dates, not UTC.** `toISOString().split("T")[0]` shifts the day near midnight. Key days by the local date (`toLocaleDateString("en-CA")` gives `YYYY-MM-DD`).
- **Safari plays audio only after a gesture.** Unlock the audio context on the first tap, and keep a fallback if the chime file fails to load.
- **Ask for permission at a moment that explains it**, never on page load. Once denied, the browser won't ask again; the interface has to say how to turn it back on.
- **Never block zoom.** No `user-scalable=no` or `maximum-scale` in the viewport.
- **Icon-only buttons need an accessible name**, and decorative icons get `aria-hidden="true"`.
- **CSV export:** quote fields containing commas, quotes or newlines, and double any quote inside a field.

From the rebuild:

- **The framework is most of the budget.** An empty page with Next.js 16.5 and React 19 is about 137 kB of the timer route's 150 kB. Check `npm run build`'s budget line when adding any client dependency, and keep server-only libraries out of the timer route. Another route can cost the timer route too: a client page importing `next/navigation` (for `notFound()`) can regroup the framework's chunks; in #47 it added 0.2 kB, so check the budget line when adding any route.
- **`next dev` rewrites the Next.js block at the top of this file.** Keep it committed as written.
- **Realtime: Broadcast, not Postgres Changes, for anything per account.** Postgres Changes sends a deleted row's key to every subscriber of the table, past RLS. Call `setAuth()` before the first `subscribe()`: realtime-js sends the token with a join only once it has it, and a join without one is anonymous. A freshly started Realtime drops the first database broadcasts while it starts streaming, so never rely on one message: devices also pull on launch, on coming back on screen and on reconnecting.
- **An access token outlives its user.** Deleting an account (`delete_identity`, #46) ends every session, but a device's unexpired JWT still passes PostgREST. Devices find out from `GET /auth/v1/user` (403 `user_not_found`), asked on opening, on coming back on screen and after a failed sync, and at once from the `deleted` Broadcast on `records:<user id>`; it doesn't spend the refresh token.
- **Safari runs a WebAuthn ceremony only in the tap's own turn.** Fetch the challenge (and its Turnstile token) before the tap and call `navigator.credentials.get()` or `create()` before any `await` in the handler.
