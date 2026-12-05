# Flowtime

An honest Flowtime timer, a calm Focus log and insight into your own rhythm. Start a Focus, stop when the work stops, take a Break sized to the Focus, and see your day and year without pressure.

[flowtime.eliasb.dev](https://flowtime.eliasb.dev) · [![CI](https://github.com/3ixas/flowtime-focus-timer/actions/workflows/ci.yml/badge.svg)](https://github.com/3ixas/flowtime-focus-timer/actions/workflows/ci.yml)

## Status

Being rebuilt from a clean slate. The first version stopped being trustworthy in daily use: on a locked iPhone nothing said when a Break was over, and long sessions reported the wrong time. It is kept at the [`v1-final`](https://github.com/3ixas/flowtime-focus-timer/tree/v1-final) tag and at [flowtime-focus-timer.vercel.app](https://flowtime-focus-timer.vercel.app) until the case study is rewritten.

The rebuild is planned in the open:

- [Map: Flowtime clean-slate rebuild](https://github.com/3ixas/flowtime-focus-timer/issues/2): every decision, as a closed ticket.
- [Spec](https://github.com/3ixas/flowtime-focus-timer/issues/24) and its build tickets.
- [`DESIGN.md`](DESIGN.md): the visual and interaction contract, with prototypes in [`docs/design/`](docs/design/).
- [`GLOSSARY.md`](GLOSSARY.md): the words the product, code and tickets use.
- [`docs/evidence/`](docs/evidence/README.md): the proof the case study will rest on.

## What it will do

- Keep time as timestamps, so a Focus is always end minus start, through reloads, sleep and a closed app.
- Send the Break-end Alert as a push scheduled on the server, so it reaches a locked iPhone.
- Ask "Still focusing?" once during a long Focus, and let you correct a Focus you forgot to stop.
- Keep one history across iPhone and Mac, working offline first.

## Stack

- Next.js 16.5, React 19 and TypeScript in strict mode, as one client-rendered app
- Tailwind CSS and shadcn/ui on the `DESIGN.md` tokens; Figtree and Newsreader
- Vercel (functions in London) with Vercel Workflows for scheduled Alerts; Supabase in London for sync, from later slices
- Vitest, Playwright on WebKit, axe

## Run locally

Requires Node 26 (see `.nvmrc`).

```bash
npm ci
npm run dev
```

Open `http://localhost:3000`.

## Checks

CI runs all of these on every pull request:

```bash
npm run type-check
npm run lint
npm test            # unit tests and the WCAG 2.2 contrast test
npm run build       # fails if the timer route's JavaScript is over 150 kB gzipped
npx playwright install webkit
npm run test:e2e    # WebKit end to end, with axe in light and dark
```

## Working on it

[`AGENTS.md`](AGENTS.md) holds the working rules for people and coding agents: what to read first, the gates, conventions, and the lessons kept from the first version.
