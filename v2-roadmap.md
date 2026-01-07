# Flowtime Focus Timer - Version 2 Roadmap

## Vision Statement
Transform Flowtime from a functional MVP into a **polished portfolio piece** that demonstrates senior-level frontend engineering while serving as a **personal productivity tool** ready for **public launch**.

---

## Current State (MVP Complete)
- **5 Core Features**: Timer, Break Calculator, Break Timer, Session History, Session Recovery
- **42 Tests**: Vitest + React Testing Library
- **Design System**: 4-layer background, gradient text, multi-layer shadows
- **Tech Stack**: Next.js 14 (App Router), TypeScript, Tailwind, shadcn/ui

---

## Version 2 Feature Roadmap

### Tier 1: Portfolio Impact + Quick Wins (Week 1)

| Feature | Why It Matters | Effort |
|---------|---------------|--------|
| **Keyboard Shortcuts** | Shows attention to developer UX, accessibility | Low |
| **Browser Notifications** | Demonstrates Notification API knowledge | Low |
| **PWA Installability** | Modern web skills showcase, works offline | Medium |
| **Export to CSV** | Data portability, user trust | Low |

### Tier 2: Enhanced Analytics (Week 2)

| Feature | Why It Matters | Effort |
|---------|---------------|--------|
| **Monthly/Weekly Views** | Deeper data visualization skills | Medium |
| **Personal Records** | "Longest session", "Best streak" - gamification lite | Low |
| **Focus Heatmap** | Calendar view with intensity colors | Medium |
| **Session Insights** | "You focus best on Wednesdays at 2pm" | Medium |

### Tier 3: Productivity Power Features (Week 3)

| Feature | Why It Matters | Effort |
|---------|---------------|--------|
| **Task Tags/Categories** | Filtering, organization, real utility | Medium |
| **Custom Break Ratios** | User preference (÷3, ÷4, ÷5, ÷6) | Low |
| **Session Notes** | Quick post-session reflection | Low |
| **Daily Focus Goals** | "Aim for 4 hours today" with progress | Medium |

### Tier 4: Delight & Polish (Week 4)

| Feature | Why It Matters | Effort |
|---------|---------------|--------|
| **Sound Options** | Multiple chime choices, volume control | Low |
| **Ambient Sounds** | Lo-fi, white noise, nature (optional) | Medium |
| **Animations Polish** | Micro-interactions, celebration moments | Low |
| **Onboarding Improvements** | First-run experience, tooltips | Medium |

---

## Detailed Implementation Plans

### 1. Keyboard Shortcuts ⌨️

**Shortcuts to implement:**
- `Space` - Start/Stop timer (when not in input field)
- `Escape` - End current session
- `?` or `/` - Show keyboard shortcuts help modal
- `H` - Navigate to History page
- `N` - Start new session

**Files to create/modify:**
- `src/hooks/useKeyboardShortcuts.ts` - NEW hook for global shortcuts
- `src/components/shortcuts/ShortcutsModal.tsx` - NEW help modal
- `src/components/hero/HeroSection.tsx` - Integrate shortcuts
- `src/components/layout/Header.tsx` - Add "?" button

**Technical approach:**
- Use `useEffect` with `keydown` event listener
- Prevent conflicts with input fields via `event.target` check
- Store shortcuts config in constants for maintainability

---

### 2. Browser Notifications 🔔

**Implementation:**
- Request permission on first break completion (not intrusive)
- Show notification when break timer hits 00:00
- Respect user's choice if denied

**Files to create/modify:**
- `src/hooks/useNotifications.ts` - NEW hook for notification logic
- `src/components/break/BreakTimerScreen.tsx` - Trigger notification
- `src/lib/storage.ts` - Store notification preference

---

### 3. PWA Installability 📱

**Implementation:**
- Add `manifest.json` with app icons, theme colors
- Configure `next-pwa` for service worker generation
- Offline caching for app shell and assets
- Add install prompt UI

**Files to create/modify:**
- `public/manifest.json` - NEW web app manifest
- `public/icons/` - NEW app icons (192x192, 512x512)
- `next.config.js` - Configure PWA plugin
- `src/components/install/InstallPrompt.tsx` - NEW install CTA

**Why this matters for portfolio:**
- Shows understanding of modern web capabilities
- Demonstrates production-ready thinking
- Users can "install" and use like a native app

---

### 4. Export to CSV 📊

**Implementation:**
- Add "Export" button on History page
- Generate CSV with columns: Date, Task, Duration, Break Duration
- Use `Blob` and `URL.createObjectURL` for download

**Files to create/modify:**
- `src/lib/export.ts` - NEW export utilities
- `src/components/history/ExportButton.tsx` - NEW component
- `src/components/history/HistoryPageContent.tsx` - Add export button

---

### 5. Enhanced Analytics Dashboard 📈

**New metrics to add:**
- **Monthly view toggle** - Switch between weekly/monthly
- **Personal records panel** - Longest session, best streak, total hours all-time
- **Focus heatmap** - GitHub-style calendar with intensity colors
- **Insights cards** - "Peak focus time: Wednesdays 2-4pm"

**Files to create:**
- `src/components/analytics/` - NEW directory
  - `TimeRangeToggle.tsx` - Week/Month/All selector
  - `PersonalRecords.tsx` - Records display
  - `FocusHeatmap.tsx` - Calendar heatmap
  - `InsightCard.tsx` - Pattern insights
- `src/lib/analytics.ts` - NEW calculation utilities
- `src/app/analytics/page.tsx` - Optional separate route

---

### 6. Task Tags/Categories 🏷️

**Implementation:**
- Predefined tags: "Deep Work", "Coding", "Writing", "Learning", "Admin"
- Custom tag creation with color picker
- Filter history by tag
- Tag suggestions based on task name patterns

**Type changes:**
```typescript
interface Tag {
  id: string;
  name: string;
  color: string; // hex color
}

interface CompletedSession {
  // ... existing fields
  tagIds: string[]; // NEW
}
```

**Files to create/modify:**
- `src/types/index.ts` - Add Tag type
- `src/components/tags/` - NEW directory
  - `TagPicker.tsx` - Tag selection UI
  - `TagBadge.tsx` - Display component
  - `TagManager.tsx` - Create/edit tags
- `src/lib/storage.ts` - Tag CRUD operations

---

### 7. Custom Break Ratios ⚙️

**Options to offer:**
- ÷3 (33% of work time) - Generous breaks
- ÷4 (25% of work time) - Balanced
- ÷5 (20% of work time) - Standard Flowtime [DEFAULT]
- ÷6 (17% of work time) - Minimal breaks

**Files to create/modify:**
- `src/components/settings/BreakRatioSelector.tsx` - NEW component
- `src/lib/storage.ts` - Store preference
- `src/hooks/useTimer.ts` - Use stored ratio
- `src/components/layout/Header.tsx` or Settings page - Add settings access

---

### 8. PWA + Offline Improvements 🌐

**Enhanced offline experience:**
- Cache all static assets
- Show offline indicator when disconnected
- Queue history saves when offline, sync when online

---

## File Structure (Version 2)

```
src/
├── app/
│   ├── page.tsx
│   ├── history/page.tsx
│   ├── analytics/page.tsx        # NEW - detailed analytics
│   └── settings/page.tsx         # NEW - preferences
├── components/
│   ├── analytics/                # NEW
│   │   ├── TimeRangeToggle.tsx
│   │   ├── PersonalRecords.tsx
│   │   ├── FocusHeatmap.tsx
│   │   └── InsightCard.tsx
│   ├── shortcuts/                # NEW
│   │   └── ShortcutsModal.tsx
│   ├── settings/                 # NEW
│   │   ├── BreakRatioSelector.tsx
│   │   └── SoundOptions.tsx
│   ├── tags/                     # NEW
│   │   ├── TagPicker.tsx
│   │   ├── TagBadge.tsx
│   │   └── TagManager.tsx
│   └── install/                  # NEW
│       └── InstallPrompt.tsx
├── hooks/
│   ├── useKeyboardShortcuts.ts   # NEW
│   ├── useNotifications.ts       # NEW
│   └── useSettings.ts            # NEW
└── lib/
    ├── export.ts                 # NEW
    └── analytics.ts              # NEW
```

---

## Implementation Order (Recommended)

### Sprint 1: Foundation Polish
1. **Keyboard Shortcuts** - Immediate UX win, low effort
2. **Browser Notifications** - Complete Feature 3 properly
3. **Export to CSV** - Quick win, high utility

### Sprint 2: PWA & Installability
4. **PWA Setup** - manifest.json, icons, service worker
5. **Offline handling** - Cache strategy, sync queue

### Sprint 3: Analytics Deep Dive
6. **Monthly/Weekly Toggle** - Extend existing WeeklyChart
7. **Personal Records** - New component, low complexity
8. **Focus Heatmap** - CSS Grid calendar, medium complexity

### Sprint 4: Productivity Features
9. **Task Tags** - Full CRUD, filtering
10. **Custom Break Ratios** - Settings infrastructure
11. **Session Notes** - Extend CompletedSession type

### Sprint 5: Delight & Polish
12. **Sound Options** - Multiple chimes, volume
13. **Animation Polish** - Celebration confetti, micro-interactions
14. **Settings Page** - Consolidate preferences

---

## Success Criteria (Version 2)

### Portfolio Showcase
- [ ] PWA installable on desktop and mobile
- [ ] Full keyboard navigation without mouse
- [ ] Offline functionality works seamlessly
- [ ] Analytics visualizations are polished and interactive

### User Value
- [ ] Export data in CSV format
- [ ] Tags help organize work history
- [ ] Custom break ratios accommodate preferences
- [ ] Notifications respect user choice

### Launch Readiness
- [ ] Works on iOS Safari, Chrome, Firefox
- [ ] Performance: Lighthouse 95+ on all metrics
- [ ] Accessibility: WCAG 2.1 AA compliant
- [ ] Mobile responsive: 320px to 1920px

---

## What's Explicitly NOT in Version 2

Per project spec, these remain out of scope:
- ❌ User accounts / authentication
- ❌ Multi-device sync (would require backend)
- ❌ Team/collaborative features
- ❌ AI-powered insights
- ❌ Gamification (badges, achievements)
- ❌ Native mobile apps (future Version 3)

---

## Estimated Timeline

| Sprint | Duration | Focus |
|--------|----------|-------|
| Sprint 1 | 2-3 days | Foundation polish, quick wins |
| Sprint 2 | 3-4 days | PWA setup, offline |
| Sprint 3 | 4-5 days | Analytics & visualizations |
| Sprint 4 | 4-5 days | Tags, settings, productivity |
| Sprint 5 | 2-3 days | Polish, sounds, animations |

**Total: ~3 weeks of focused development**
