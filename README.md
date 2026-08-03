# Flowtime Focus Timer

An offline-first productivity timer for the [Flowtime Technique](https://medium.com/@lightsandshadows/the-flowtime-technique-7685101bd191): work until your focus drops, then take a break proportional to the session.

[Use Flowtime](https://flowtime-focus-timer.vercel.app) · [![CI](https://github.com/3ixas/flowtime-focus-timer/actions/workflows/ci.yml/badge.svg)](https://github.com/3ixas/flowtime-focus-timer/actions/workflows/ci.yml)

![Flowtime timer ready to begin a focus session, using a warm charcoal and terracotta interface](docs/flowtime-timer.jpg)

## What it does

- Runs an accurate up-counting focus timer and calculates the next break automatically.
- Recovers an active session after the tab or browser closes.
- Stores history, notes, tags, preferences, and analytics locally without an account.
- Works offline as an installable Progressive Web App.
- Exports session history as CSV.
- Supports keyboard operation, browser notifications, reduced motion, and screen-reader status announcements.

## Engineering decisions

### Derive time instead of counting ticks

Browsers throttle timers in background tabs. Flowtime stores the absolute start timestamp and derives elapsed time from `Date.now()`, so a delayed `setInterval` repaint does not change the recorded duration.

```typescript
const elapsed = Math.floor((Date.now() - startTime) / 1000)
```

### Model the timer as explicit states

The UI moves through a typed state sequence:

```text
stopped → running → results → break → break-complete → stopped
```

Each keyboard shortcut and recovery action is interpreted against the current state, preventing impossible transitions from being represented as loose boolean combinations.

### Keep personal data local

Sessions and settings use a small versioned `localStorage` schema. This removes the account and backend dependency, enables offline use, and makes CSV export the user-controlled escape hatch.

### Recover deliberately

An unfinished session is persisted separately from completed history. On return, the app reconstructs elapsed time and asks the user whether to resume or finish rather than silently altering the record.

## Interface and accessibility

The current interface uses warm charcoal surfaces, cream typography, and a terracotta action colour. The implementation includes:

- semantic controls and visible focus indicators;
- full keyboard navigation and documented shortcuts;
- `aria-live` status updates for timer transitions;
- a `prefers-reduced-motion` mode;
- notification and audio controls that remain optional.

These are concrete implementation behaviours, not a claim of formal WCAG certification.

## Stack

- Next.js 16 and React 19
- TypeScript in strict mode
- Tailwind CSS and Radix UI primitives
- Vitest and React Testing Library
- Web App Manifest, service worker, Web Audio API, and Notifications API

## Run locally

```bash
npm ci
npm run dev
```

Open `http://localhost:3000`.

## Verify

```bash
npm run lint
npm run type-check
npm run test:run
npm run build
```

The suite contains 189 tests covering timer state, recovery, break calculations, storage, statistics, export, notifications, and keyboard shortcuts.

## Project structure

```text
src/
├── app/          # Timer, history, and settings routes
├── components/   # Timer states, analytics, tags, recovery, and UI
├── hooks/        # Timer, notifications, audio, shortcuts, and history
├── lib/          # Storage, statistics, export, and calculations
└── types/        # Shared state and data contracts
```
