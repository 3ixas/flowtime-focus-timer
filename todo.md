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
- [x] Moved to Version 2 Sprint 1 (Browser Notifications feature)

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

---

## Version 2: Polish & Launch Readiness 🚀

### Sprint 1: Foundation Polish ✅

#### Keyboard Shortcuts ✅
- [x] Create `src/hooks/useKeyboardShortcuts.ts`
- [x] Build `src/components/shortcuts/ShortcutsModal.tsx`
- [x] Implement shortcuts: Space (progress flow), Escape (end), ? (help), H (history), N (new session)
- [x] Add keyboard indicator in Header
- [x] Prevent shortcut conflicts with input fields

#### Browser Notifications ✅
- [x] Create `src/hooks/useNotifications.ts`
- [x] Request permission on first break start (non-intrusive timing)
- [x] Show notification when break timer ends
- [x] Store user preference in localStorage
- [x] Handle permission denied gracefully

#### Export to CSV ✅
- [x] Create `src/lib/export.ts` with CSV generation
- [x] Build `src/components/history/ExportButton.tsx`
- [x] Add export button to History page
- [x] Include columns: Date, Task, Focus Duration, Break Duration

---

### Sprint 2: PWA & Installability ✅

#### PWA Setup ✅
- [x] Create `public/manifest.json`
- [x] Add app icons (192x192, 512x512) via generate-icons script
- [x] Create manual service worker (`public/sw.js`)
- [x] Add meta tags for iOS Safari (viewport, appleWebApp)

#### Install Experience ✅
- [x] Create `src/components/install/InstallPrompt.tsx`
- [x] Detect install availability via `beforeinstallprompt` event
- [x] Show subtle install CTA with dismiss memory (7 days)

#### Offline Support ✅
- [x] Create `src/hooks/useServiceWorker.ts` for SW registration
- [x] Implement caching strategies (NetworkFirst for pages, CacheFirst for assets)
- [x] Create `src/components/install/OfflineIndicator.tsx`
- [x] Add `PWAProvider` component to wrap app

---

### Sprint 3: Enhanced Analytics ✅

#### Time Range Toggle ✅
- [x] Create `src/components/analytics/TimeRangeToggle.tsx`
- [x] Create `src/components/analytics/FocusChart.tsx` (flexible chart)
- [x] Add `getMonthlyData()` and `getAllTimeData()` to stats.ts
- [x] Add `ChartDataPoint` type to types/index.ts

#### Personal Records ✅
- [x] Add `calculateLongestSession()`, `calculateTotalFocusTime()`, `calculateBestStreak()` to stats.ts
- [x] Add tests for all three stat functions (21 tests)
- [x] Display in MetricsDashboard as second row of MetricCards
- [x] Expose stats via `useSessionHistory` hook

#### Focus Heatmap ✅
- [x] Create `src/components/analytics/FocusHeatmap.tsx`
- [x] Add `getHeatmapData()` with quartile-based intensity calculation
- [x] CSS Grid calendar layout (GitHub-style, 52 weeks)
- [x] Intensity colors (5 levels) based on daily focus time
- [x] Tooltip on hover showing date and duration
- [x] Expose `heatmapWeeks` via `useSessionHistory` hook

---

### Sprint 4: Productivity Features 🏷️

#### Task Tags/Categories ✅
- [x] Add `Tag` interface to `src/types/index.ts`
- [x] Add `tagIds: string[]` to ActiveSession and CompletedSession
- [x] Add `TAGS` storage key and `TAG_COLORS` palette to constants.ts
- [x] Add tag CRUD functions to storage.ts (getTags, addTag, updateTag, deleteTag)
- [x] Write tests for tag storage functions (13 tests)
- [x] Create `src/components/tags/TagBadge.tsx` (display pill component)
- [x] Create `src/components/tags/TagPicker.tsx` (multi-select dropdown)
- [x] Create `src/components/tags/TagManager.tsx` (CRUD modal)
- [x] Add `tags` and `setTags` to useTimer hook
- [x] Add TagPicker to HeroSection (below TaskNameInput when running)
- [x] Display tags on SessionCard in history
- [x] Add tag filter dropdown to SessionList

#### Custom Break Ratios ✅
- [x] Create `src/app/settings/page.tsx`
- [x] Create `src/components/settings/BreakRatioSelector.tsx`
- [x] Add `UserSettings` type and settings storage functions
- [x] Store preference in localStorage (`flowtime_settings`)
- [x] Update useTimer to use custom ratio from settings
- [x] Update DurationEditor preview to use custom ratio
- [x] Add Settings link to Header navigation

#### Session Notes ✅
- [x] Add `notes` field to CompletedSession type
- [x] Add optional notes input after session ends
- [x] Display notes in SessionCard expanded view

#### UI Polish (Post-Testing Fixes) ✅
- [x] Fix TagPicker dropdown transparency (use solid `bg-[#1a1a1b]`)
- [x] Fix TagManager modal transparency (increase backdrop to 80%, solid modal bg)
- [x] Fix Header z-index overlap with dropdowns (increase to z-[60])
- [x] Change "All Time" to "Year" (12 months) - more intuitive time range
- [x] Replace `getAllTimeData()` with `getYearlyData()` in stats.ts
- [x] Group sessions by date in SessionList (TODAY, YESTERDAY, formatted dates)
- [x] Fix SessionList filter dropdown transparency

---

### Sprint 5: Delight & Polish ✅

#### Volume Control ✅
- [x] Create `src/components/settings/VolumeSlider.tsx`
- [x] Volume slider 0-100 with live preview button
- [x] Update `useAudioChime` to use dynamic volume from settings

#### Notifications Toggle ✅
- [x] Create `src/components/settings/NotificationsToggle.tsx`
- [x] Show permission status and enable/disable toggle
- [x] Handle denied permission gracefully with instructions

#### Animation Polish ✅
- [x] Add celebration pulse animation on session complete
- [x] Button hover scale micro-interactions
- [x] Icon hover effects (scale, Settings gear rotation)
- [x] Respect `prefers-reduced-motion` for all animations
- [ ] ~~Smooth page transitions~~ (Skipped - avoids extra dependencies)
- [ ] ~~Loading states with skeletons~~ (Deferred)

#### Settings Page Consolidation ✅
- [x] Reorganize into sections: Timer, Sound, Notifications
- [x] Add VolumeSlider and NotificationsToggle components
- [x] Staggered animation for card reveal

---

### Testing & QA

- [x] Add tests for keyboard shortcuts hook
- [x] Add tests for notification permission handling (25 tests)
- [x] Add tests for export functionality (13 tests)
- [x] Lighthouse audit: Accessibility 100, Best Practices 100, SEO 100
- [ ] Test PWA installation flow on Chrome, Safari, Firefox
- [ ] Cross-browser testing
- [ ] Mobile responsiveness audit

---

## Portfolio Review ✅

> Comprehensive cleanup to make the project portfolio-ready (completed January 2026)

### Code Quality Fixes ✅
- [x] Remove unused `getStartOfWeek()` function from FocusChart.tsx (lint error)
- [x] Use `MAX_HISTORY_SESSIONS` constant instead of hardcoded `1000` in storage.ts
- [x] Fix duplicate threshold constant in useTimer.ts (use `SESSION_RECOVERY_THRESHOLD_MS`)
- [x] Fix timezone bug in heatmap (`toISOString()` → `toLocaleDateString('en-CA')`)
- [x] Add UUID fallback in TagManager using `generateSessionId()`

### Accessibility Polish ✅
- [x] Add `role="status"` and `aria-label` to TagBadge component
- [x] Add `aria-hidden="true"` to decorative color indicators in TagPicker

### Documentation ✅
- [x] Create comprehensive README.md (192 lines)
  - Features overview with categorized sections
  - Tech stack table
  - Architecture highlights (timestamp-diffing, state machine, localStorage schema)
  - Getting started guide
  - Testing section with test counts per module
  - Accessibility documentation
  - Design system overview
  - Project structure tree

### Verification ✅
- [x] ESLint: 0 errors, 0 warnings
- [x] TypeScript: compiles cleanly
- [x] Tests: 189/189 passing
- [x] Build: production build succeeds
