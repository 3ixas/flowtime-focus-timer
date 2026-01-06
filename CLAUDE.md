# Flowtime Focus Timer - Claude Development Guide

## About the Developer
I'm a junior software engineer with limited coding experience, looking to continuously learn and become more technical. When making changes, please explain:
- **Why** we're making architectural decisions
- **What** patterns or techniques are being used
- **How** the pieces fit together

This project is both a product build and a learning journey.

---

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
