# Flowtime Focus Timer - Claude Development Guide

## Project Goal
Build a web-based Flowtime Technique timer that lets users track focus sessions with up-counting timer, automatic break calculation (work time ÷ 5), and session history—all without user accounts.

## Tech Stack
- **Framework:** Next.js 14 (App Router) + TypeScript
- **Styling:** Tailwind CSS + shadcn/ui
- **State:** React hooks (useState, useEffect, custom useTimer hook)
- **Storage:** localStorage (browser-native)
- **Audio:** Web Audio API
- **Deployment:** Vercel

## Repository Etiquette

### Branch Naming
- Feature: `feature/timer-display`, `feature/break-calculator`
- Bug fix: `fix/timer-accuracy`, `fix/mobile-layout`
- Design: `design/background-gradients`, `design/typography`
- Docs: `docs/readme-update`, `docs/setup-guide`

### Commit Format
```
type(scope): brief description

- Detail 1
- Detail 2
```

**Types:** `feat`, `fix`, `design`, `refactor`, `test`, `docs`, `chore`

**Examples:**
- `feat(timer): implement up-counting session timer with localStorage persistence`
- `design(hero): add animated gradient blobs and mouse-tracking spotlight`
- `fix(audio): handle Safari autoplay restrictions for break chime`

### Pull Request Workflow
1. Create feature branch from `main`
2. Commit changes following format above
3. Open PR with description referencing acceptance criteria from `project-spec.md`
4. Self-review checklist:
   - [ ] TypeScript strict mode passes
   - [ ] Design system followed (colors, shadows, animations)
   - [ ] Keyboard accessible
   - [ ] Mobile responsive
   - [ ] No console errors
5. Merge after review (initially self-merge for solo development)

## Key Constraints

### Design System (NON-NEGOTIABLE)
- **Must reference:** `design-system.md` for all styling decisions
- **Background:** 4-layer system (gradient + noise + animated blobs + grid)
- **Colors:** `#050506` base, `#5E6AD2` accent, `#EDEDEF` text
- **Shadows:** Multi-layer only (never single box-shadow)
- **Animations:** 200-300ms, expo-out easing, max 8px movement
- **Typography:** Inter font, gradient text for headlines

### Timer Accuracy
- Use `performance.now()` or `Date.now()` for timestamp diffing
- Don't rely solely on `setInterval` (drifts over time)
- Update UI every 1000ms but calculate from start timestamp

### localStorage Schema
```typescript
// Active session
interface ActiveSession {
  id: string;           // UUID
  startTime: string;    // ISO 8601
  taskName: string;
  isBreak: boolean;
}

// Completed session
interface CompletedSession {
  id: string;
  taskName: string;
  duration: number;     // seconds
  breakDuration: number; // seconds
  timestamp: string;    // ISO 8601
}

// Storage keys
- 'flowtime_active_session': ActiveSession | null
- 'flowtime_history': CompletedSession[]
```

### Accessibility Requirements
- All buttons: keyboard focusable
- Focus ring: `ring-2 ring-[#5E6AD2]/50 ring-offset-2 ring-offset-[#050506]`
- Timer state changes: announce to screen readers
- Respect `prefers-reduced-motion`

## External Documentation
- **Project Spec:** `project-spec.md` (MVP features, acceptance criteria, out-of-scope items)
- **Design System:** `design-system.md` (complete visual language)
- **Next.js Docs:** https://nextjs.org/docs
- **Tailwind Docs:** https://tailwindcss.com/docs
- **shadcn/ui:** https://ui.shadcn.com

## Development Commands
```bash
# Install dependencies
npm install

# Run dev server
npm run dev

# Type check
npm run type-check

# Lint
npm run lint

# Build for production
npm run build

# Start production server
npm start
```

## First Feature to Build
Start with Feature 1 (Focus Session Timer) from `project-spec.md`:
1. Create hero section with stopped timer
2. Implement "Start Focus Session" button
3. Build up-counting timer using custom hook
4. Add optional task name input
5. Style according to design system

Let's build something beautiful.

---

## Lessons Learned

### Feature 1: Focus Session Timer

**Project Setup**
- When initializing Next.js in a directory with existing files, use a temp directory and copy files over—`create-next-app` refuses to run in non-empty directories
- shadcn/ui init modifies `tailwind.config.ts` to use CSS variables—plan for this when setting up custom design tokens

**Timer Implementation**
- Timestamp diffing (`Date.now() - startTime`) is essential for accuracy—`setInterval` alone drifts ~15ms/minute
- Store `startTime` in localStorage immediately on session start for persistence across tab closes

**Design System**
- Convert hex colors to HSL for shadcn/ui compatibility (uses `hsl(var(--color))` pattern)
- The 4-layer background system (gradient → noise → blobs → grid) creates depth without complexity
- `motion-reduce:animate-none` on animated elements respects user preferences

**Commit Hygiene**
- User prefers clean commits without "Generated with Claude Code" or "Co-Authored-By" lines
- Logical commit grouping: infrastructure → UI library → feature code

### Feature 2: Automatic Break Calculator

**State Machine Design**
- Timer states form a clear flow: `stopped → running → results → break → break-complete → stopped`
- Each state renders a different screen component, keeping UI logic clean
- The `TimerState` type enforces valid states at compile time

**Break Calculation**
- Formula: `Math.ceil(focusDuration / 5 / 60) * 60` — divide by 5, round up to nearest minute, convert back to seconds
- Allow manual editing of focus duration, which recalculates break in real-time

### Feature 3: Break Timer & Audio

**Web Audio API**
- Pre-load audio buffers on component mount for instant playback
- Safari requires user interaction before audio can play—unlock audio context on first button click
- Provide synthesized fallback chime if MP3 fails to load

**Countdown Timer Pattern**
- Store `breakEndTime` (absolute timestamp) rather than remaining seconds
- Calculate remaining from `breakEndTime - Date.now()` each tick for accuracy
- Same timestamp-diffing principle as the focus timer, just in reverse

### Feature 4: Session History & Stats

**Pure CSS Charts**
- Built WeeklyChart with CSS Grid and percentage-based bar heights—no charting library needed
- Gradient backgrounds on bars using design system accent colors
- Hover tooltips with `group` and `group-hover:opacity-100` pattern

**Streak Calculation**
- Daily streak = count of consecutive calendar days with at least one session
- Use `Set` of date strings (YYYY-MM-DD) for efficient lookups
- TypeScript `Set` iteration: use `Array.from(set)` instead of spread operator to avoid `downlevelIteration` errors

**Expandable Cards**
- CSS Grid animation for smooth expand/collapse: `grid-template-rows: 0fr` → `1fr`
- Inner content needs `overflow: hidden` and `min-height: 0` for the animation to work

### Feature 5: Session Recovery

**Recovery Modal Logic**
- Check localStorage on mount for orphaned active sessions
- "Stale" threshold: 5 minutes—if elapsed time exceeds this, offer "End" or "Discard" instead of "Resume"
- Calculate elapsed time from stored `startTime` to show accurate duration in modal

**Pending Session Pattern**
- Store session data when focus ends, but don't save to history until break flow completes
- This captures the *actual* break duration taken (user might skip or let it run)
- `pendingSession` state holds id, taskName, focusDuration until `saveToHistory()` is called

### Version 2: Keyboard Shortcuts

**Global Keyboard Hook**
- Use `useEffect` with `window.addEventListener('keydown', handler)`
- Check `event.target` to skip shortcuts when user is typing in input fields
- Ignore events with modifier keys (Cmd/Ctrl/Alt) to not conflict with browser shortcuts

**State-Aware Shortcuts**
- Same key (Space) does different actions based on `timerState`
- Creates intuitive "progress through flow" UX—user can complete entire cycle with Space bar
- Export `SHORTCUTS` constant for help modal to display

**Cross-Component Communication**
- Header button triggers shortcuts modal in HeroSection via synthetic keyboard event
- `window.dispatchEvent(new KeyboardEvent('keydown', { key: '?' }))` lets existing hook handle it
- Avoids prop drilling or context complexity for simple one-off communication

### Version 2: Browser Notifications

**Notification API Permissions**
- Three states: `default` (not asked), `granted`, `denied`
- Once `denied`, the browser won't show the permission prompt again—handle gracefully
- Request permission at a contextually relevant moment (first break start), not on page load

**Non-Intrusive Timing**
- Requesting permission on page load feels aggressive and often gets denied
- Wait until user has engaged with the app (started a session, reached break)
- This increases permission grant rates and respects user attention

**Notification Options**
- Don't include `icon` or `badge` until PWA setup—missing icons cause silent failures
- `notification.onclick` handler can focus the window and close the notification
- Auto-close with `setTimeout` prevents notification buildup

### Version 2: Export to CSV

**CSV Generation**
- Escape fields containing commas, quotes, or newlines by wrapping in quotes
- Double any quotes inside the value: `"` becomes `""`
- Include both human-readable and raw data columns for flexibility

**Browser File Downloads**
- `Blob` + `URL.createObjectURL` pattern works across all modern browsers
- Create temporary `<a>` element, set `download` attribute, programmatically click
- Clean up with `URL.revokeObjectURL` to free memory

**Separation of Concerns**
- Pure functions for data transformation (`sessionsToCSV`) are easy to test
- Browser-specific code (`downloadFile`) isolated for potential future server-side use
- UI component (`ExportButton`) is a thin wrapper that delegates to utilities

### Version 2: PWA & Installability

**Manual Service Worker vs. Plugins**
- `next-pwa` and `@ducanh2912/next-pwa` had ESM import issues with Next.js 14
- Manual service worker gives full control over caching without build dependencies
- Place `sw.js` in `public/` folder for direct serving

**Service Worker Caching Strategies**
- **NetworkFirst** for HTML pages: Try network, fall back to cache for offline
- **CacheFirst** for static assets: Serve from cache instantly, update in background
- Use `self.skipWaiting()` and `self.clients.claim()` for immediate activation
- Clean up old caches in `activate` event to prevent storage bloat

**PWA Manifest Requirements**
- `display: "standalone"` removes browser chrome
- Icons need `"purpose": "any maskable"` for adaptive icons
- `theme_color` and `background_color` should match your design system

**Install Prompt UX**
- Capture `beforeinstallprompt` event and prevent default
- Store deferred prompt, show custom UI, call `prompt()` when user clicks
- Remember dismissal in localStorage to avoid nagging (7 days)
- Check `display-mode: standalone` to detect if already installed

**Icon Generation**
- Use Sharp package with SVG input for programmatic icon generation
- Generate all sizes from one script: 192x192, 512x512, apple-touch-icon (180x180)
- Add `generate-icons` npm script for reproducibility

### Sprint 3: Enhanced Analytics

**Personal Records Stats**
- `calculateLongestSession`: Simple `Math.max(...array.map())` for finding max
- `calculateTotalFocusTime`: Classic `reduce()` accumulator pattern
- `calculateBestStreak`: Sliding window algorithm—tracks current vs max while iterating through sorted dates
- All three functions return 0 for empty arrays (handle edge cases early)

**Time Range Toggle Pattern**
- State lifted to parent (`MetricsDashboard`) and passed down to chart
- `useMemo` for expensive chart data calculations—recompute only when dependencies change
- Helper function to convert between type shapes (`weeklyToChartData`)

**Generic Chart Component**
- Created `ChartDataPoint` interface to unify weekly/monthly/all-time data
- `FocusChart` adapts bar widths and label density based on data length
- Use `style={{ gap }}` with computed values for responsive spacing

**Heatmap Calendar**
- 52 weeks × 7 days = CSS Grid with flex columns
- Quartile-based intensity: sort non-zero values, find 25th/50th/75th percentiles
- `Map<string, number>` for O(1) date lookups when aggregating sessions
- Fixed tooltip positioning with `position: fixed` and mouse coordinates

**Type Evolution**
- Added `ChartDataPoint` to `types/index.ts` alongside deprecated `WeeklyDataPoint`
- Keep old types for backward compatibility, mark with `@deprecated` JSDoc
- Export types from stats.ts for convenience, but canonical definition in types/

### Testing & QA

**Mocking Browser APIs in Vitest**
- `Notification` API requires class-based mock, not `vi.fn()`, because it's instantiated with `new`
- Track instances in array: `mockNotificationInstances.push(this)` in constructor
- Use static properties for `permission` and `requestPermission` since they're class-level

**Lighthouse Accessibility Fixes**
- Remove `user-scalable=no` and `maximum-scale=1` from viewport—allows users to zoom
- Add `aria-label` to icon-only buttons for screen reader accessibility
- Mark decorative icons as `aria-hidden="true"` so they're skipped by assistive tech
- When visible text differs from accessible name (e.g., "Help" vs "What is Flowtime?"), use `sr-only` class for consistent accessible name

**Lighthouse Score Variability**
- Performance scores can fluctuate 20-40 points between runs due to environment factors
- Accessibility, Best Practices, SEO are deterministic—based on structural checks
- Clear `.next` cache and rebuild when testing changes to viewport meta tags

### Sprint 4: Task Tags/Categories

**Relational Data in localStorage**
- Tags stored separately in `flowtime_tags` key with their own `Tag` interface (id, name, color)
- Sessions reference tags by `tagIds: string[]` array—many-to-many relationship
- `getTagById(id)` for resolving tag IDs to full objects when displaying
- Filter out deleted tags gracefully: `tagIds.map(getTagById).filter(Boolean)`

**Backwards Compatibility**
- Existing sessions don't have `tagIds` field—default to empty array: `session.tagIds || []`
- Type narrowing with `filter((tag): tag is NonNullable<typeof tag> => tag !== undefined)`
- No migration needed—graceful degradation handles missing fields

**Custom Modal Pattern**
- Built custom modal without UI library Dialog component
- Body scroll lock: `document.body.style.overflow = 'hidden'` when open
- Escape key handling via `useEffect` with `keydown` listener
- Backdrop click to close with separate overlay div
- Focus auto-traps in modal via `autoFocus` on first input

**Multi-Select Dropdown UX**
- TagPicker uses checkboxes for multi-select (unlike single-select filter dropdown)
- Selected tags displayed as TagBadges in trigger button
- "Manage Tags" opens TagManager modal for CRUD operations
- Click-outside-to-close pattern with `mousedown` event listener

**State Lifting for Tags**
- `useTimer` hook manages `tags` state alongside `taskName`
- `setTags` callback updates both local state and localStorage via `updateActiveSessionTags`
- Tags flow through: `start()` → `activeSession.tagIds` → `pendingSession.tagIds` → `CompletedSession.tagIds`

**Filter Dropdown Pattern**
- Single-select filter (different from multi-select TagPicker)
- `filterTagId` state holds selected tag ID or null for "all"
- `useMemo` for filtered sessions—only recomputes when sessions or filter changes
- Empty state message adapts: "No sessions with this tag" vs "No sessions yet"

**TypeScript as const Tuple Gotcha**
- `TAG_COLORS` defined with `as const` creates narrow literal types
- `useState(TAG_COLORS[0])` infers type as `"#EF4444"` not `string`
- Fix: Explicit type annotation `useState<string>(TAG_COLORS[0])`

### Sprint 4: Session Notes

**Optional Field Pattern**
- Added `notes?: string` to `CompletedSession` type—optional field for backwards compatibility
- Existing sessions without notes field work without migration
- Only include in saved object if non-empty: `notes: notes.trim() || undefined`

**Notes Flow Architecture**
- Notes entered on `BreakResultsScreen` (results state) after focus ends
- Stored in separate `notes` state in `useTimer`, not in `pendingSession`
- `saveToHistory()` reads current `notes` state when creating `CompletedSession`
- This allows notes to be added/edited during the entire results→break flow

**Placement Decision**
- Chose `BreakResultsScreen` over `BreakCompleteScreen` for notes input
- User just finished focusing—experience is fresh in mind
- Natural pause point before break starts, not interrupting rest
- Screen already shows task context (name, duration)

### Sprint 4: UI Polish

**Transparent Background Issues**
- `bg-surface` CSS variable includes transparency which causes bleed-through
- Solution: Use hardcoded opaque hex colors like `bg-[#1a1a1b]` for modals/dropdowns
- Modal backdrops need high opacity (80%+) with `backdrop-blur-sm` for solid feel

**Z-Index Stacking**
- Header fixed at `z-50` can conflict with dropdowns at same level
- Solution: Bump header to `z-[60]` to ensure it stays above page dropdowns
- Dropdowns in page content use `z-50` and work correctly below header

**Time Range UX**
- "All Time" showing "Last 12 Weeks" was confusing—user expected all history
- Changed to "Year" showing "Last 12 Months" with month labels (Jan, Feb, etc.)
- Time ranges now progressively expand: Week (7 days) → Month (30 days) → Year (12 months)
- `getYearlyData()` groups by calendar month, matching user mental model

**Session Grouping Pattern**
- Flat lists hard to scan—grouping by date adds visual hierarchy
- Helper functions: `getDateLabel()` for "TODAY"/"YESTERDAY"/"JANUARY 7" format
- `groupSessionsByDate()` returns `Map<string, CompletedSession[]>` preserving order
- `Map` over Object because insertion order is guaranteed and iteration is cleaner
- `Array.from(map.entries())` converts Map to array for React rendering

### Sprint 4: Custom Break Ratios

**Settings Architecture**
- Created simple settings pattern: `getSettings()` returns `UserSettings` with defaults merged
- Each setting has its own convenience function: `getBreakRatio()`, `setBreakRatio()`
- Settings persisted to `flowtime_settings` localStorage key
- Backwards compatible: missing settings fall back to defaults

**Parameterizing Break Calculation**
- Changed `calculateBreakDuration(focusSeconds)` to accept ratio: `(focusSeconds, ratio)`
- Three call sites needed updating: `endSession()`, `updateFocusDuration()`, `endRecoveredSession()`
- Each reads ratio fresh from `getBreakRatio()` ensuring consistency
- No React context needed—localStorage read is synchronous and settings rarely change

**Settings Page Pattern**
- New route at `/settings` with same layout pattern as `/history`
- `BreakRatioSelector` uses segmented control (like TimeRangeToggle) for ratio options
- Live preview shows break times for 30/60/90 min focus durations
- Settings persist immediately on selection (no "Save" button needed)

**Header Navigation Growth**
- Added Settings link between History and Keyboard shortcuts
- Used same `isSettingsPage` pattern for active state highlighting
- Lucide `Settings` icon (gear) is universally recognized

### Sprint 5: Delight & Polish

**Volume Slider Component**
- Web Audio API `GainNode.gain` uses 0-1 range, but UI slider uses 0-100 for user friendliness
- Preview button plays chime at current slider value for instant feedback
- Reuses audio loading logic from `useAudioChime` but with volume parameter
- Mute detection: when volume is 0, preview button is disabled and helper text changes

**Settings Consolidation**
- Organized into sections: Timer (break ratio), Sound (volume), Notifications (toggle)
- Each section gets its own card with section header for visual hierarchy
- Staggered animation delays (150ms, 300ms, 450ms) create cascading reveal effect
- Used existing notification hook's `toggleEnabled` rather than migrating to new storage

**Celebration Animation**
- CSS keyframes defined in Tailwind config alongside existing animations
- `animation-fill-mode: forwards` ensures animation ends at final keyframe (invisible)
- `boxShadow` animation creates expanding glow ring effect using accent color
- `CelebrationEffect` wrapper component makes it reusable (though only used once now)

**Button Micro-interactions**
- Added `hover:scale-[1.02]` for subtle lift effect on hover
- Primary buttons get enhanced glow shadow on hover for extra delight
- Combined with existing `active:scale-[0.98]` creates satisfying click feedback
- `motion-reduce:transform-none` on base class respects accessibility preferences

**Icon Hover Effects**
- `group` class on parent + `group-hover:` on child enables parent-triggered hover
- Settings icon gets special `rotate-45` treatment (like a gear turning)
- Consistent `duration-200` keeps animations snappy per design system
- Each icon maintains independent transform without affecting siblings

### Portfolio Review: Code Quality & Documentation

**Dead Code Detection**
- Lint errors for unused functions (`getStartOfWeek`) indicated leftover code from refactoring
- When moving utility functions to centralized files (like `stats.ts`), remove duplicates from component files
- Run `npm run lint` regularly to catch dead code early

**Magic Numbers → Constants**
- Hardcoded values like `1000` in `history.slice(0, 1000)` should use constants
- Pattern: Define constants in `constants.ts`, import where needed for consistency
- Makes code self-documenting and ensures single source of truth

**Timezone-Safe Date Formatting**
- `toISOString().split('T')[0]` converts to UTC, causing dates to shift near midnight
- `toLocaleDateString('en-CA')` returns `YYYY-MM-DD` format in local timezone
- Critical for heatmaps and any date-keyed aggregation where "today" must match user's local date

**UUID Fallback Pattern**
- `crypto.randomUUID()` not available in all environments (older Safari, some SSR contexts)
- `generateSessionId()` utility provides fallback: `Date.now().toString(36) + Math.random().toString(36).slice(2)`
- Reuse the same fallback pattern across codebase for consistency

**Accessibility for Decorative Elements**
- Decorative elements (color dots, visual indicators) need `aria-hidden="true"`
- When visible text is nearby, screen readers don't need duplicate information
- Use `role="status"` for status badges that convey state information

**README Best Practices for Portfolio**
- Architecture highlights showcase technical depth (timestamp-diffing, state machines)
- Accurate test counts demonstrate testing discipline (verify with actual `npm test` output)
- Project structure trees help reviewers navigate the codebase
- Link to live demo immediately establishes the project works
