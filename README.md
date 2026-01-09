# Flowtime Focus Timer

A modern, fully-featured productivity timer implementing the [Flowtime Technique](https://medium.com/@lightsandshadows/the-flowtime-technique-7685101bd191) — a flexible alternative to Pomodoro that adapts break times based on how long you actually focus.

**Live Demo:** [flowtime-focus-timer.vercel.app](https://flowtime-focus-timer.vercel.app)

## Features

### Core Timer
- **Up-counting focus timer** with timestamp-diffing for accuracy (no drift over long sessions)
- **Automatic break calculation** — work time ÷ 5, rounded up to nearest minute
- **Customizable break ratios** (÷3 to ÷8) for personalized work-rest balance
- **Session recovery** — resume or end sessions if you accidentally close the tab

### Productivity Tools
- **Task tagging system** — categorize sessions with color-coded tags
- **Session notes** — capture reflections after each focus session
- **Keyboard shortcuts** — Space, Escape, ?, H, N for power users
- **Browser notifications** — get notified when breaks end

### Analytics & History
- **Session history** — view all completed sessions with filtering by tag
- **Focus heatmap** — GitHub-style contribution calendar showing 52 weeks
- **Personal records** — longest session, total focus time, best streak
- **Time range views** — Week / Month / Year toggle for charts
- **CSV export** — download your data for external analysis

### Progressive Web App
- **Installable** — add to home screen on desktop and mobile
- **Offline support** — timer works without internet connection
- **Break chime** — customizable volume with audio preview

## Tech Stack

| Category | Technology |
|----------|------------|
| Framework | [Next.js 14](https://nextjs.org/) (App Router) |
| Language | [TypeScript](https://www.typescriptlang.org/) (strict mode) |
| Styling | [Tailwind CSS](https://tailwindcss.com/) + [shadcn/ui](https://ui.shadcn.com/) |
| Audio | Web Audio API with Safari autoplay handling |
| Storage | localStorage (no backend required) |
| PWA | Custom service worker with NetworkFirst/CacheFirst strategies |
| Testing | [Vitest](https://vitest.dev/) + React Testing Library |

## Architecture Highlights

### Timer Accuracy
The timer uses **timestamp diffing** rather than relying solely on `setInterval`:
```typescript
// On start: store absolute timestamp
const startTime = Date.now();
localStorage.setItem('startTime', startTime);

// On each tick: calculate from timestamp (immune to drift)
const elapsed = Math.floor((Date.now() - startTime) / 1000);
```
This ensures accuracy even over multi-hour sessions where `setInterval` would accumulate drift (~15ms/minute).

### State Machine Pattern
Timer states follow a strict flow enforced by TypeScript union types:
```
stopped → running → results → break → break-complete → stopped
                         ↑           ↓
                         └───────────┘ (skip break)
```

### localStorage Schema
All data persists locally without requiring user accounts:
```typescript
'flowtime_active_session'  → ActiveSession | null
'flowtime_history'         → CompletedSession[] (max 1000, ~200 bytes each)
'flowtime_tags'            → Tag[]
'flowtime_settings'        → UserSettings
```

### Break Calculation Formula
```typescript
breakMinutes = Math.ceil(focusSeconds / ratio / 60)
// Example: 47 minutes focused ÷ 5 = 9.4 → 10 minute break
```

## Getting Started

### Prerequisites
- Node.js 18+
- npm, yarn, or pnpm

### Installation
```bash
# Clone the repository
git clone https://github.com/3ixas/flowtime-focus-timer.git
cd flowtime-focus-timer

# Install dependencies
npm install

# Start development server
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

### Available Scripts
```bash
npm run dev        # Start development server
npm run build      # Production build
npm run start      # Start production server
npm run lint       # Run ESLint
npm run type-check # Run TypeScript compiler
npm run test       # Run Vitest test suite
```

## Testing

The project includes **189 unit tests** covering:

| Module | Tests | Coverage |
|--------|-------|----------|
| `stats.ts` | 75 | Statistical calculations, formatting, heatmap |
| `useTimer` | 33 | Timer logic, break calculation, recovery |
| `useNotifications` | 25 | Permission handling, notification display |
| `useKeyboardShortcuts` | 21 | Global keyboard listeners |
| `export.ts` | 13 | CSV generation, escaping |
| `storage.ts` | 13 | localStorage helpers, persistence |
| `breakCalculation.ts` | 9 | Break time formula edge cases |

Run tests:
```bash
npm run test           # Watch mode
npm run test -- --run  # Single run
```

## Accessibility

- **Lighthouse Accessibility Score: 100**
- WCAG 2.1 AA compliant
- Full keyboard navigation
- Screen reader announcements for timer state changes
- Respects `prefers-reduced-motion`
- Focus indicators following design system
- `aria-live` regions for dynamic content

## Design System

The UI follows a custom dark-mode design system:

- **Background:** 4-layer system (gradient → noise → animated blobs → grid)
- **Colors:** `#050506` base, `#5E6AD2` accent, `#EDEDEF` text
- **Shadows:** Multi-layer (never single box-shadow)
- **Animations:** 200-300ms, expo-out easing, max 8px movement
- **Typography:** Inter font, gradient text for headlines

See [`design-system.md`](./design-system.md) for full specifications.

## Project Structure

```
src/
├── app/                    # Next.js pages
│   ├── page.tsx           # Home (timer)
│   ├── history/           # Session history
│   └── settings/          # User preferences
├── components/
│   ├── analytics/         # Charts, heatmap, time range
│   ├── break/             # Break timer, audio toggle
│   ├── hero/              # Main timer UI
│   ├── history/           # Session list, cards
│   ├── results/           # Focus results, celebration
│   ├── settings/          # Break ratio, volume, notifications
│   ├── tags/              # Tag badge, picker, manager
│   └── ui/                # shadcn/ui components
├── hooks/
│   ├── useTimer.ts        # Core timer state machine
│   ├── useAudioChime.ts   # Web Audio API wrapper
│   ├── useNotifications.ts# Browser notifications
│   └── useKeyboardShortcuts.ts
└── lib/
    ├── storage.ts         # localStorage helpers
    ├── stats.ts           # Analytics calculations
    └── export.ts          # CSV generation
```

## Contributing

This is a personal portfolio project, but suggestions are welcome! Feel free to open an issue for bugs or feature ideas.

## License

MIT License — see [LICENSE](./LICENSE) for details.

---

Built with caffeine and focus by [Elias](https://github.com/3ixas)
