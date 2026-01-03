# PROJECT SPECIFICATION: Flowtime Focus Timer

## Purpose & Target User
A web-based productivity tool that implements the Flowtime Technique—allowing knowledge workers to track focus sessions without rigid time blocks, automatically calculate proportional breaks, and view session history. Built for deep workers who find Pomodoro too restrictive and need a digital tool that respects natural flow states.

**Target users:**
- Knowledge workers doing deep work (writing, coding, research)
- People familiar with Flowtime but using manual stopwatches
- Pomodoro users seeking more flexible focus tracking
- Newcomers to focus techniques who need gentle onboarding

**Success criterion:** Users understand the concept and complete their first full work cycle (focus → break → ready for next session) within 2 minutes of landing on the site.

---

## Core Problem Being Solved
Current Flowtime practitioners manually time sessions with phone stopwatches, calculate break durations mentally (work time ÷ 5), and have no way to track progress over time. This creates friction that disrupts flow states and prevents pattern analysis.

---

## MVP Features (Version 1)

### Feature 1: Focus Session Timer
**User story:** As a deep worker, I want to start a timer that counts up so I can track how long I maintain focus without rigid intervals.

**Acceptance criteria:**
- [ ] Landing page shows large stopped timer (00:00:00) with "Start Focus Session" CTA
- [ ] One-sentence tagline: "Work until you lose focus. Break in proportion. Stay in flow."
- [ ] "What is Flowtime?" link in top nav opens side drawer with 3-step visual explainer
- [ ] Side drawer content: work → calculate break → rest diagram, key difference from Pomodoro, "Got it, let's start" button
- [ ] Clicking "Start Focus Session" immediately starts up-counting timer
- [ ] Optional task name field appears above running timer (placeholder: "What are you working on?")
- [ ] Timer displays in large format (HH:MM:SS) using design system typography
- [ ] "End Session" button visible but not distracting (secondary style)
- [ ] During session, screen shows only: elapsed time, task name field, end button (no distractions)

### Feature 2: Automatic Break Calculator
**User story:** As a user completing a focus session, I want the app to calculate my break duration automatically so I don't have to do mental math.

**Acceptance criteria:**
- [ ] Clicking "End Session" stops timer and transitions to results screen
- [ ] Results screen shows: "You focused for **X minutes**"
- [ ] Break duration calculated as (work time ÷ 5), rounded up to nearest minute
- [ ] Screen displays: "Take a **Y minute break**"
- [ ] "Start Break" button (primary style) positioned prominently
- [ ] Small "Edit duration" link visible below calculated break time
- [ ] Clicking "Edit duration" reveals editable work time input
- [ ] Adjusting work time recalculates break duration in real-time
- [ ] "Save" button confirms manual adjustment

### Feature 3: Break Timer
**User story:** As a user on break, I want a countdown timer so I know when to return to work without watching the clock.

**Acceptance criteria:**
- [ ] Clicking "Start Break" initiates countdown timer from calculated duration
- [ ] Timer counts down in large format (MM:SS)
- [ ] At 00:00, soft bell audio chime plays (web audio API, ~300ms duration)
- [ ] Audio toggle button visible to mute/unmute chime
- [ ] Completion screen shows: "Break complete. Ready to focus again?"
- [ ] "Start New Session" button begins next focus cycle
- [ ] Browser notification appears at break end (if permissions granted): "Break complete!"

### Feature 4: Session History & Stats
**User story:** As a user tracking productivity, I want to see my past sessions and daily totals so I can understand my focus patterns.

**Acceptance criteria:**
- [ ] "History" link in top navigation (or tab in single-page layout)
- [ ] Dashboard shows three metrics: today's total focus time, current daily streak (days in a row), this week's bar chart
- [ ] Bar chart displays Mon-Sun with focus time per day (using design system gradient colors)
- [ ] Session list below dashboard: chronological order (most recent first)
- [ ] Each session displays: task name (or "Untitled session"), duration (Xm or Xh Ym), timestamp (Today/Yesterday, HH:MM AM/PM)
- [ ] Clicking a session expands detail view showing break duration taken
- [ ] Empty state when no sessions: "No sessions yet. Start your first focus session!"

### Feature 5: Session Persistence
**User story:** As a user who might close my browser tab, I want my active session to be preserved so I don't lose my progress.

**Acceptance criteria:**
- [ ] On session start, store to localStorage: start timestamp (ISO 8601), task name, session ID (UUID)
- [ ] On page load, check localStorage for active session
- [ ] If tab closed < 5 minutes ago: modal appears "Your session is still running. Continue?"
- [ ] Modal buttons: "Resume" (continues timer from stored time) | "End Session" (stops at current duration)
- [ ] If tab closed > 5 minutes ago: modal appears "Session paused at [duration]. End or Discard?"
- [ ] Modal buttons: "End Session at Xm" (saves to history) | "Discard Session" (deletes from localStorage)
- [ ] Resuming recalculates elapsed time from stored timestamp
- [ ] Ending saves complete session object to localStorage history array

---

## Version 2 Enhancements (Post-MVP)

**Not included in initial release:**
- [ ] Task categories/tags with filtering (e.g., "Writing", "Coding", "Deep Work")
- [ ] Custom break ratio selector (÷3, ÷4, ÷5, ÷6 options)
- [ ] Export session history to CSV
- [ ] Dark mode toggle (MVP uses design system default dark theme only)
- [ ] Keyboard shortcuts (Space to start/stop, Esc to end, ? for help)
- [ ] Browser notification permission prompt on first session end
- [ ] Weekly/monthly analytics ("Most productive day", "Average session length", "Total focus hours")
- [ ] Calendar integration (Google Calendar, Notion)
- [ ] Ambient background sounds during focus (optional white noise, lo-fi)
- [ ] Mobile native apps (iOS/Android)
- [ ] Pomodoro mode fallback (25/5 fixed intervals)

---

## Explicitly Out of Scope

**Will NOT be built:**
- ❌ User accounts / authentication (localStorage only)
- ❌ Multi-device sync
- ❌ Team/collaborative features (shared sessions, leaderboards)
- ❌ AI-powered insights or suggestions
- ❌ Gamification (badges, points, achievements)

---

## Tech Stack (Final Decisions)

### Front-end
- **Framework:** Next.js 14 (App Router) with TypeScript
- **Styling:** Tailwind CSS v3.4+
- **Component Library:** shadcn/ui (copy-paste components)
- **Icons:** Lucide React
- **Animations:** Framer Motion for complex interactions, Tailwind transitions for simple states

### State Management
- **Local state:** React hooks (useState, useEffect)
- **Timer logic:** Custom hook (useTimer) with setInterval
- **Persistence:** localStorage API (native browser)

### Audio
- **Break chime:** Web Audio API with pre-loaded audio buffer
- **Notification sound:** Browser Notification API with fallback

### Back-end (MVP)
- **Database:** None (localStorage only)
- **Authentication:** None required

### Infrastructure
- **Hosting:** Vercel (Next.js platform)
- **Domain:** TBD (Vercel subdomain initially)
- **Analytics:** Vercel Analytics (optional, privacy-friendly)
- **Monitoring:** Vercel logs

### Development Tools
- **TypeScript:** Strict mode enabled
- **Linting:** ESLint with Next.js config
- **Formatting:** Prettier
- **Version Control:** Git + GitHub

---

## Architecture Constraints

### Design System Implementation
- **Must follow attached design-system.md exactly:**
  - Background: 4-layer system (radial gradient + noise + animated blobs + grid)
  - Typography: Inter font, gradient text for headlines, tight tracking
  - Colors: Deep space palette (#050506 base, #5E6AD2 accent)
  - Shadows: Multi-layer (border highlight + diffuse + ambient + optional glow)
  - Animations: 200-300ms duration, expo-out easing, minimal movement (4-8px max)
  - Interactive: Mouse-tracking spotlights on cards (radial gradient, 300px diameter)
  
### Performance Requirements
- **First Contentful Paint:** < 1.5s on 3G
- **Time to Interactive:** < 3s on 3G
- **Lighthouse Score:** 90+ Performance, 100 Accessibility, 95+ Best Practices
- **Timer accuracy:** ±1 second over 2-hour session

### Accessibility Standards
- **WCAG 2.1 AA compliance:**
  - Keyboard navigation for all interactive elements
  - Focus rings on all focusable elements (design system accent ring)
  - Screen reader announcements for timer state changes
  - Sufficient color contrast (already in design system)
- **Keyboard shortcuts (Version 2):** Space (start/stop), Esc (end session)
- **Motion:** Respect `prefers-reduced-motion` (disable blob animations, reduce parallax)

### Browser Support
- **Minimum:** Chrome 100+, Firefox 100+, Safari 15+, Edge 100+
- **Mobile:** iOS Safari 15+, Chrome Android 100+
- **Features:** localStorage, Web Audio API, Notification API, CSS Grid

### Data Constraints
- **localStorage limits:** Max 5MB per origin (each session ~200 bytes)
- **Session retention:** Store last 1000 sessions (auto-prune older)
- **Data structure:** JSON stringified arrays and objects

---

## Non-Negotiable Requirements

1. **Timer must count up from 00:00:00** (core Flowtime principle)
2. **Break calculation is always work time ÷ 5** (can be edited manually, but default is sacred)
3. **No user accounts in MVP** (adds 2-3 weeks of dev time, not critical for launch)
4. **Design system must be followed precisely** (this is the product's visual identity)
5. **First session must complete in < 2 minutes** (onboarding friction is the enemy)
6. **Timer accuracy within ±1 second** (productivity tools require precision)
7. **Keyboard accessible** (many target users are developers who prefer keyboard)
8. **Mobile responsive** (users will access on phones during breaks)
9. **Works offline after first load** (PWA considerations for Version 2, but basic functionality must survive poor connections)
10. **No analytics tracking without user consent** (privacy-first approach)

---

## Success Metrics (How We Know It Works)

### Functional Success
- [ ] User lands on page → sees timer and tagline → clicks "Start Focus Session" → timer begins (< 10 seconds)
- [ ] User works for arbitrary duration → clicks "End Session" → sees calculated break time (< 5 seconds)
- [ ] User starts break → timer counts down → chime plays at 00:00 → sees "ready to focus" message
- [ ] User navigates to History → sees session listed with correct duration and timestamp
- [ ] User closes tab during session → reopens → sees recovery modal with correct elapsed time

### Quality Standards
- [ ] Zero console errors in production build
- [ ] All TypeScript strict mode checks pass
- [ ] Lighthouse Accessibility score: 100
- [ ] All interactive elements keyboard accessible with visible focus states
- [ ] Timer continues accurately even after 2+ hours (tested)
- [ ] localStorage persists across browser restarts (tested)
- [ ] Design system colors, shadows, and animations match spec exactly

### User Testing Validation
- [ ] 5 users complete first session without asking questions
- [ ] Users can explain Flowtime concept after reading side drawer (informal survey)
- [ ] Zero users try to set timer duration before starting (validates up-counting design)
- [ ] Users naturally click "History" to view past sessions without prompting

---

## Risks & Mitigation

| Risk | Impact | Mitigation |
|:-----|:-------|:-----------|
| localStorage cleared → lost history | High | Version 2: Add export to JSON, cloud backup option |
| Timer inaccuracy in background tabs | Medium | Use `requestAnimationFrame` + timestamp diffing, not just `setInterval` |
| Browser notification permissions denied | Low | Graceful fallback: visual-only completion message |
| Design system too complex for fast dev | Medium | Use shadcn/ui pre-built components, implement ambient blobs last |
| Mobile Safari audio policy blocks chime | Medium | Require user interaction before first audio play, show visual alert if blocked |

---

## Definition of Done (MVP Complete)

**Ready to launch when:**
1. All 5 MVP features pass acceptance criteria
2. Design system implemented (background layers, typography, shadows, animations)
3. Responsive on mobile (320px) to desktop (1920px)
4. Keyboard accessible with visible focus states
5. Timer accuracy tested over 2-hour session
6. localStorage persistence works across browser restarts
7. Break chime plays successfully on Chrome, Firefox, Safari
8. Landing page explains Flowtime clearly (3 test users can describe it back)
9. Production deployed to Vercel with custom domain
10. Zero critical bugs in user testing (5 users, 3 sessions each)

**Not required for launch:**
- Version 2 features
- User accounts
- Analytics dashboard
- Multiple themes
- Full keyboard shortcuts
- PWA capabilities
