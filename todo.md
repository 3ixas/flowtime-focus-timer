# Flowtime Focus Timer - Project To-Do List

> This file tracks all tasks across the project. Check off items as they're completed.

---

## Project Setup ✅

- [x] Initialize Next.js 14 with App Router and TypeScript
- [x] Configure Tailwind CSS with design system tokens
- [x] Set up shadcn/ui component library
- [x] Customize Button, Input, Sheet components for design system
- [x] Configure Inter font and dark theme
- [x] Add `prefers-reduced-motion` support in globals.css

---

## Feature 1: Focus Session Timer ✅

### Components
- [x] Build 4-layer background system (gradient, noise, blobs, grid)
- [x] Create root layout with metadata and font configuration
- [x] Create Header component with navigation
- [x] Build TimerDisplay component with HH:MM:SS format
- [x] Build TimerControls (Start/End session buttons)
- [x] Add TaskNameInput component for optional task labeling
- [x] Create FlowtimeDrawer with 3-step technique explainer
- [x] Compose HeroSection bringing all timer components together

### Logic & State
- [x] Implement useTimer hook with timestamp-diffing for accuracy
- [x] Add localStorage persistence for active sessions
- [x] Create type definitions (ActiveSession, CompletedSession, TimerState)
- [x] Build storage utility functions (get/set/clear active session)

### Accessibility
- [x] Add aria-live regions for screen reader announcements
- [x] Add role="timer" to TimerDisplay
- [x] Implement focus rings per design system
- [x] Add motion-reduce classes to animated elements

---

## Feature 2: Automatic Break Calculator ✅

### State & Types
- [x] Add `'results'` to TimerState type in `src/types/index.ts`
- [x] Add break calculation types (focusDuration, calculatedBreak, editedDuration)
- [x] Extend useTimer hook with results state handling

### Components
- [x] Create `src/components/results/` directory
- [x] Build BreakResultsScreen component
  - [x] "You focused for X minutes" display (large, celebratory)
  - [x] "Take a Y minute break" calculated display
  - [x] "Start Break" primary button
  - [x] "Edit duration" link
- [x] Build DurationEditor component
  - [x] Editable work time input (minutes)
  - [x] Real-time break recalculation as user types
  - [x] Save/Cancel actions

### Logic
- [x] Implement break calculation: `Math.ceil(workTime / 5)` minutes
- [x] Wire up "End Session" → results screen transition
- [x] Save completed session to localStorage history on "Start Break"

### Integration
- [x] Update HeroSection to conditionally render results screen
- [x] Handle state transition: 'running' → 'results' → 'break'

---

## Feature 3: Break Timer ✅

### State & Types
- [x] Add `'break'` and `'break-complete'` to TimerState type
- [x] Track breakStartTime, breakDuration in state
- [x] Implement countdown logic (different from up-counting)

### Components
- [x] Create `src/components/break/` directory
- [x] Build BreakTimerScreen component
  - [x] Countdown display (MM:SS format)
  - [x] Reuse TimerDisplay with countdown mode
  - [x] "Skip Break" secondary button
- [x] Build BreakCompleteScreen component
  - [x] "Break complete. Ready to focus again?"
  - [x] "Start New Session" primary button
- [x] Build AudioToggle component (mute/unmute)

### Audio System
- [x] Find/create break chime sound file (.mp3)
- [x] Create `src/hooks/useAudioChime.ts` - Web Audio API wrapper
- [x] Implement Safari autoplay restriction handling
- [x] Pre-load audio buffer on mount
- [x] Add synthesized chime fallback if MP3 fails

### Integration
- [x] Update HeroSection to conditionally render break screens
- [x] Handle state transitions: 'results' → 'break' → 'break-complete' → 'stopped'
- [x] Update completed session with actual break duration taken

### Notifications (Optional Enhancement)
- [ ] Request browser notification permission
- [ ] Show "Break complete!" notification at 00:00

---

## Feature 4: Session History & Stats ✅

### Routing & Layout
- [x] Create `src/app/history/page.tsx` route
- [x] Add "History" navigation link to Header component
- [x] Design page layout with metrics dashboard + session list

### Components
- [x] Create `src/components/history/` directory
- [x] Build MetricsDashboard component
  - [x] Today's total focus time
  - [x] Current daily streak display
  - [x] Weekly bar chart (Mon-Sun)
- [x] Build WeeklyChart component
  - [x] Bar chart with focus time per day
  - [x] Use design system gradient colors
- [x] Build SessionList component
  - [x] Chronological order (most recent first)
  - [x] Task name (or "Untitled session")
  - [x] Duration (Xm or Xh Ym format)
  - [x] Timestamp (Today/Yesterday, HH:MM AM/PM)
- [x] Build SessionCard component
  - [x] Expandable detail view
  - [x] Show break duration taken
- [x] Build EmptyState component
  - [x] "No sessions yet. Start your first focus session!"

### State & Logic
- [x] Create `src/hooks/useSessionHistory.ts`
- [x] Create `src/lib/stats.ts` - Calculation utilities
  - [x] Calculate daily streak (any session = streak continues)
  - [x] Calculate today's total focus time
  - [x] Group sessions by day for chart data
- [x] Add history query helpers to `src/lib/storage.ts`

---

## Feature 5: Session Recovery ✅

### Components
- [x] Create `src/components/recovery/` directory
- [x] Build SessionRecoveryModal component
  - [x] Variant A (< 5 min elapsed): "Your session is still running. Continue?"
    - [x] [Resume] button
    - [x] [End Session] button
  - [x] Variant B (≥ 5 min elapsed): "Session paused at Xm. End or Discard?"
    - [x] [End Session at Xm] button
    - [x] [Discard Session] button

### Logic
- [x] Add recovery flow detection on page mount
- [x] Calculate elapsed time from stored startTime
- [x] Branch UI based on elapsed duration threshold (5 minutes)
- [x] Handle resume flow (continue timer from stored time)
- [x] Handle end flow (save to history, show results)
- [x] Handle discard flow (clear localStorage, reset to stopped)

### Integration
- [x] Update useTimer hook with recovery state handling
- [x] Integrate modal into HeroSection or page.tsx
- [x] Ensure modal appears before main timer UI on recovery

---

## Testing ✅

- [x] Set up Vitest with React Testing Library
- [x] Configure jsdom test environment
- [x] Create test setup with localStorage and crypto mocks
- [x] Write useTimer hook tests (13 tests)
- [x] Write break calculation tests (9 tests)
- [x] Write break timer state tests (12 tests)
- [x] Write session recovery tests (8 tests)

---

## Bugs & Issues

*None tracked yet*

---

## Technical Debt & Improvements

*None tracked yet*
