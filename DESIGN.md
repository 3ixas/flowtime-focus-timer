# Flowtime design

Visual direction for the clean-slate rebuild, decided in [#13](https://github.com/3ixas/flowtime-focus-timer/issues/13) on map [#2](https://github.com/3ixas/flowtime-focus-timer/issues/2).

## Product

- **Product:** an honest Flowtime timer, a calm Focus log and insight into your own rhythm.
- **Who and where:** one person, on iPhone first as an installed Home Screen web app, then on a MacBook. Native iOS is the next phase.
- **Main job:** start Focus in one tap, stop when the work stops, take a fair Break, and see your day and year without pressure.
- **Constraints:** one contextual primary action per state; no pause, streaks, goals or Pomodoro; absolute clock times; terms from `GLOSSARY.md` (Focus, Break, Session, Check-in, Forgotten Focus, Correction), which is on the unmerged `docs/glossary` branch, not yet on `main`.
- **Success:** every core screen reads at a glance in light and dark, works with Reduce Motion and meets WCAG 2.1 AA contrast: 4.5:1 for text, and 3:1 for control boundaries (1.4.11).

## Direction: warm and modern, with light that follows the day

The interface is warm in colour and wording, not in paper-and-ink styling. It is a clean sans-serif interface over warm stone neutrals, ink for the primary action, ember for Focus and sage for Break.

**Signature:** on timer screens the background shifts slowly with local time: morning, afternoon, evening. It comes from the product itself, which is built around clock times and your own daily rhythm. It is not decoration. The timer number uses an upright serif, the only serif in the product.

**History stays flat:** History and other data screens use the plain stone ground, so the timeline, the year grid and the rows read cleanly at every hour.

### Anti-goals

- Paper texture, newsprint or typewriter type, doodles, mascots and emoji (rejected: timespent, One Year, Tiimo's sand-timer emoji).
- Cream with a terracotta accent and an italic serif headline. That was the old Warm Depth look and is now a common AI default.
- Stripped-bare screens (Open) or a showpiece timer (Not Boring Timer).
- Dense dashboards (WHOOP), pressure copy (Breathwrk), streak framing.
- A gradient anywhere other than the timer screens, or one strong enough to compete with the number.

## References

All saved in the private Mobbin collection [Flowtime](https://mobbin.com/collections/c284172b-37a5-4d93-a12a-641609d92c3d/mobile/screens), which only Elias and teammates can open. Platform iOS, Mobbin deep search.

| Reference | Role | Carry | Leave | Query |
|---|---|---|---|---|
| [Brick](https://mobbin.com/screens/e4af3339-f7d3-402a-a7b2-df751a4a8c82) | History | Big plain number, quiet grids, stone ground | Streak framing | history / activity calendar |
| [MacroFactor](https://mobbin.com/screens/23316b53-5027-4670-a806-fd49f16d8aab) | History | A year as a dot grid | Outlined day circles | year heatmap |
| [Amie](https://mobbin.com/screens/4a3125dc-2a32-4bdb-aabb-e1d914c6a750) | First-run alerts | One honest line, dark button, quiet skip | Fake system dialog | notification permission |
| [Toggl Track](https://mobbin.com/screens/ba759c0c-be91-4d36-950b-537837011842) | Break offer | One primary button plus a quiet text action | Ring, Pomodoro tab | break screen |
| [Tiimo](https://mobbin.com/screens/ffeedfca-2932-4798-9f5a-fccdaff4f095) | Running timer | Serif numerals, absolute range | Sand-timer emoji, mascot, pause | running focus timer |
| [TIDE](https://mobbin.com/screens/4d1facf0-21a5-4778-a206-f491e25efe23) | History rows | Focus and Break rows tinted apart | Avatars | focus log |
| [Waking Up](https://mobbin.com/screens/20bbf97b-7e91-4432-834c-b0fb69ce9000) | Signature | "Timer finishes at" line, dusk gradient | Its font, pause | running timer |

These were consulted for the harder states but are not saved:

- [Bevel](https://mobbin.com/screens/ec3957a6-2d94-482e-8257-966d4636c66a) and [Numo](https://mobbin.com/screens/23a54e1d-b842-409c-b9ba-29fc912af129) (query: adjust the end time of a logged session): a correction sheet with one large value, ± steps and an absolute "Ends at".
- [stoic.](https://mobbin.com/screens/fb30bde8-58a1-4d2a-b249-04498cc06cfb) (query: insights empty state): "data from 2 more days" with progress pips.

Earlier web references, still valid for structure: [Session](https://www.stayinsession.com/), [Plyne](https://github.com/MolodykhV/Plyne) and [Gentler Streak](https://gentlerstories.com/gentlerstreak).

## Tokens

The values below are estimates taken from the prototypes. Implementation should keep their names and roles, and recheck contrast after any change.

| Token | Light | Dark | Use |
|---|---|---|---|
| `bg` | `#ECE9E4` | `#161514` | Flat ground (History, lists, sheets behind) |
| `surface` | `#F6F4F0` | `#211F1D` | Sheets, inputs, cards |
| `ink` | `#1E1C1A` | `#EDEAE4` | Text, primary button fill |
| `muted` | `#68635D` | `#A09A92` | Secondary text (4.9:1 on `bg` light, 6.5:1 dark) |
| `line` | `#DAD6CF` | `#2E2C29` | Decorative hairlines and card edges only |
| `control` | `#827C74` | `#757068` | Outlines of interactive controls: secondary buttons, choice rows, ± steps, inputs (≥ 3:1 on `surface`, `bg` and every day-light stop) |
| `focus` | `#D98A55` | `#E39A62` | Focus marks, never body text |
| `focus-ink` | `#92522A` | `#E9A672` | Focus-coloured text when needed |
| `focus-tint` | `#F3DFCF` | `#35261C` | Focus rows |
| `break` | `#7E9A7A` | `#93B38E` | Break marks |
| `break-tint` | `#DCE6D8` | `#1F2A1E` | Break rows |
| `h0`–`h4` | `#E2DED7` `#F0D3BC` `#E5AF87` `#D4874F` `#A85F2D` | `#24221F` `#3B2A1F` `#6A4228` `#A9652F` `#E39A62` | Year grid intensity |

The primary button is `ink` with `surface`-coloured text in light mode (`#F6F4F0`) and `bg`-coloured text in dark mode (`#161514`). It is 56 px tall with an 18 px radius. Sheets use a 30 px top radius.

**Day light (timer screens only):** each time stop is a three-stop vertical gradient (top, middle, bottom). Interpolate between stops by local time.

| Stop | Light: top · middle · bottom | Dark: top · middle · bottom |
|---|---|---|
| Morning | `#F4E6D6` 0% · `#EFE9E0` 45% · `#ECE9E4` 100% | `#2A211B` 0% · `#1A1816` 50% · `#161514` 100% |
| Afternoon | `#EAE5DC` 0% · `#ECE8E2` 50% · `#F0E2D3` 100% | `#1B1A18` 0% · `#171615` 55% · `#241B15` 100% |
| Evening | `#E4E2E8` 0% · `#EAE5E2` 55% · `#F2E3D6` 100% | `#14141A` 0% · `#161515` 55% · `#2B1D16` 100% |

On the Mac the gradient is two-stop: from `bg` at the top edge to the tint at the bottom. The tints are morning `#F4E6D6` / `#2A211B`, afternoon `#F0E2D3` / `#241B15` and evening `#F2E3D6` / `#2B1D16` (light / dark).

## Type

- **Figtree** (400, 500, 600) for all interface text.
- **Newsreader**, upright 400, for the live timer number only: running Focus, Break countdown, and the Check-in timer. The break offer duration, History totals and every other number stay in Figtree.
- All numbers use tabular lining figures so digits don't shift while counting.
- On iPhone the timer is 108 px for `m:ss` / `mm:ss` and 82 px for `h:mm:ss`, so a running time over an hour fits a 390 px screen. History total is 56 px. Body text is 15–17 px.
- In the Mac glance the timer is 58 px for `mm:ss` and 44 px for `h:mm:ss`.

## Icons

Lucide (already in the stack) at a 1.8–2.2 stroke, used only for controls and the alert screen's bell. No emoji.

## Screens and states

All screens below are rendered in [`docs/design/prototypes/stress-test.html`](docs/design/prototypes/stress-test.html).

| Screen | Ground | Primary action | Quiet action / copy |
|---|---|---|---|
| Running Focus | Day light | Take a break | Intention above the number (optional); "Since 08:53" |
| Break offer | Day light | Start break | End session; "Add a note"; "47 min of Focus"; "Break until 15:01" |
| Break running | Day light | Back to Focus | "No alert on this device · Break ends 15:01" replaces "Until" when there is no alert |
| Break ended | Day light | Start Focus | End session; "Break ended at 15:01" (not a timer, so sans) |
| Start screen, alerts stopped | Day light | Start Focus | Bordered line at top: "Alerts stopped working · Turn back on" (#10 places it on the start screen). The rest of this screen's layout is provisional and belongs to #16 |
| Check-in (2 h) | Day light, dimmed under a sheet | Yes, keep going | "I stopped at…" (outlined) |
| Forgotten Focus Correction | Sheet over day light | Save | Keep / Trim / Discard choice; Trim shows "Ended at" with ± steps and the trimmed duration |
| First-run alerts | Day light | Turn on alerts | Not now; "Know when time is up" / "Flowtime sends two alerts: when a Break ends, and a Check-in if Focus runs past 2 hours. Nothing else." |
| History | Flat | — | Total, day timeline, Longest and Usual start, year grid, then rows: newest Session first, each Focus followed by its Break |
| History, insights not ready | Flat | — | "Usual start time and longest stretch appear after 7 days of Focus." with 7 pips |

**Alert states from #10, recorded but not all rendered:**
- **During Focus with no working alert:** the line under the timer reads "No alert on this device · Check-in at 10:53". This is my reading of #10's rule; #10's example names the Break end, which isn't known during Focus. Confirm it in #16.
- **Permission denied:** "No alert on this device" becomes a link to the steps for turning alerts on in iOS Settings.
- **"Alerts off":** shown on the start screen after first-run is skipped; one tap turns alerts on.
- **Failed send:** the next time the app opens it says "Your Break alert at 14:32 couldn't be delivered."

## Mac

The Mac surface is the Safari Dock web app (`display: standalone`), so all navigation lives inside the app. This comes from [#15](https://github.com/3ixas/flowtime-focus-timer/issues/15#issuecomment-7424000629); see `docs/research/macbook-surface.md` on `research/macbook-surface`. Renders: [`docs/design/prototypes/mac.html`](docs/design/prototypes/mac.html).

- **Layouts by window size:**
  - **Glance** when the content is at most 320 px tall. A real window starts at the minimum of about 336 × 186.
  - **Phone layout** when the window is narrower than 640 px.
  - **Desktop layout** otherwise.
- **Glance:**
  - Top row: the phase (dot + Focus or Break) on the left, and an absolute time on the right ("Since 14:05", "Until 15:01").
  - Bottom row: the serif timer (58 px, or 44 px for `h:mm:ss`) and one primary button, 40 px tall.
  - Break ended shows "Break ended at 15:01" with Start Focus, and End session as quiet text.
  - Check-in shows "Still focusing?" with both answers side by side.
  - The same layout becomes the Float window wherever Document Picture-in-Picture exists. It needs no separate design.
- **Desktop:**
  - Timer and History are tabs at the top of the window.
  - The timer is centred at 150 px with the button directly below it.
  - History runs in two columns: the day and the year on the left, Sessions on the right. It stays on the flat ground.
- **Title bar:** the Dock app captures the title bar colour once, when the app is added, so `<body>` gets `bg` from the start. On the Mac the day-light gradient starts from `bg` at the top edge and tints toward the bottom, so it never meets the title bar at a visible seam.

## Copy rules

- One action label per state, written as a verb: Take a break, Start break, Back to Focus, Start Focus.
- Use absolute times ("Break until 15:01"), not countdown phrases.
- Empty states say what is coming and when, plainly, with no encouragement or pressure.
- No eyebrows, helper text or subheadings unless they help someone decide or act.

## Accessibility and motion

- Light and dark follow the system setting.
- Text meets 4.5:1 on its own ground and on every day-light stop: muted text is at least 4.6:1 (light evening top and Focus rows) and ink at least 12:1.
- Interactive control outlines use `control`, at least 3:1 (WCAG 1.4.11). `line` is only for decoration and card edges.
- Focus and Break are told apart by label and position as well as colour.
- **Marks other than the year grid:** the light-mode ember and sage marks are below 3:1 on `bg` (2.2:1 and 2.6:1). Phase dots, the day timeline and the progress pips therefore never carry information alone; it is repeated as visible text (WCAG 1.4.11):
  - Phase dots sit beside "Focus" or "Break".
  - The timeline repeats the Session rows.
  - The progress pips sit beside a visible count ("3 of 7 days").
- **Year grid:** its lower intensity steps are below 3:1 on `bg` (light `h1`–`h3`: 1.2, 1.6 and 2.4:1; dark `h1`–`h2`: 1.3 and 2.1:1). Raising every step to 3:1 would flatten the scale, so the grid relies on the essential-presentation exception that WCAG 1.4.11 allows for heatmaps. That depends on three things:
  - A visible total next to the heading: "This year · 173 days of Focus".
  - Per-day inspection:
    - **Mac:** keyboard focus (arrow keys move between days) and hover both show the day's date and Focus total.
    - **iPhone:** pressing and dragging across the grid scrubs through days and shows the same readout, because single dots are about 4 px wide, too small to tap.
    - The day being inspected gets an outline in `ink`, at 3:1 or more.
  - A text summary of the grid for screen readers (WCAG 1.1.1), written during implementation.
- The day light changes at most once a minute with no animation, so Reduce Motion needs no separate treatment.
- Sheets use the system slide; with Reduce Motion on they fade instead.

## Acceptance criteria

- [ ] On a 390 × 844 iPhone in light and dark, every screen in the table matches the stress-test render in hierarchy, copy and tokens.
- [ ] A timer over an hour (`h:mm:ss`) fits without clipping at 375 px wide.
- [ ] Day light appears only on timer screens. History and lists stay flat.
- [ ] All text passes AA at every day-light stop, checked with real colours, not just the token pairs.
- [ ] Interactive control outlines reach 3:1. Phase dots, the timeline and the pips have their information repeated as visible text.
- [ ] The year grid shows a visible total, can be inspected day by day by keyboard, hover and touch-scrub with an `ink` outline on the active day, and has a screen-reader summary.
- [ ] Reduce Motion produces no movement apart from fades.
- [ ] At 336 × 186 the glance layout shows the phase, the time and one primary action, with nothing clipped, in every state.
- [ ] The Dock app's title bar matches the top of the window in light and dark.

## Open decisions and gaps

- **Night stop (about 21:00–05:00):** not designed yet. Evening is the darkest stop rendered.
- **Mac:** the glance and desktop layouts are rendered. Not yet checked: the phone layout in a narrow, tall window, and a real Safari Dock app's title bar in dark mode.
- **Start screen:** only its "Alerts stopped working" line is settled. The layout, the intention input, ratio presets and "Alerts off" belong to #16.
- **Not rendered (#10):**
  - the "Allow Flowtime in your Focus modes" onboarding step;
  - the Safari-tab "Add to Home Screen" steps;
  - the "Send test alert" setting;
  - the permission-denied link;
  - the failed-send message.
- **Tags:** not rendered.
- **Evidence:** the renders are headless Chromium screenshots of HTML prototypes. They have not been checked in iOS Safari or as an installed web app.

## Exploration trail

1. **References:** first the public sources from `interface-design` (Session, Plyne, Gentler Streak, Opal, Brandon Yasin, the old app), then 14 Mobbin iOS screens from five deep searches.
   - Elias liked Brick, MacroFactor and Amie. Toggl and TIDE were acceptable.
   - Tiimo was a qualified yes (no emoji). Waking Up was fine, but not its font.
   - He rejected Open (too simple), Not Boring Timer (too much), timespent, WHOOP and One Year's doodles.
2. **Personality:** three options — A, a quiet instrument; B, warm editorial; C, the timer as an object (the stretch). Elias chose B and confirmed it meant warm and modern, not editorial. Light and dark follow the system.
3. **Directions:** three takes on B ([`directions.html`](docs/design/prototypes/directions.html), screenshots in [`docs/design/screens/`](docs/design/screens/)):
   - B1, warm product, all sans;
   - B2, serif numbers;
   - B3, light that follows the day (the stretch).
   I recommended B3. Elias chose B3 with B2's serif on the timer and B1's flat ground on History, so the History content stays clear.
4. **Stress test:** the hard states were rendered in the merged direction. That surfaced five changes:
   - a smaller size for `h:mm:ss`;
   - "Break ended at 15:01" set as a sentence, not a serif timer;
   - the no-alert line replacing "Until";
   - visible empty pips in dark mode;
   - a lighter evening stop, so muted text reaches AA.
5. **Mac:** after #15 closed, the glance and desktop layouts were added in the same direction ([`mac.html`](docs/design/prototypes/mac.html)).

## Approval

- 2026-12-04: Elias approved B3 with B2's serif timer and B1's flat History ground.
- 2026-12-04: Elias signed off the stress-test screens (iPhone) and the Mac glance and desktop layouts.
- 2026-12-04, PR #17 review (Gemini 4 Neon) fixes. None of these changes the direction; Elias asked for Full Send.
  - **Spec fixes:**
    - first-run copy now names both alerts, per #8, #9 and #10;
    - the Break offer and a start-screen state were added to the stress test;
    - the #10 alert states were recorded.
  - **Standards fixes:**
    - a 44 px glance timer for `h:mm:ss`;
    - three-stop and Mac gradient tokens;
    - a `control` outline token at 3:1;
    - a consistent History row order;
    - in round 2, visible text for the pip count and the year grid;
    - in round 3, the year grid's 1.4.11 basis and its keyboard, hover and touch inspection.

Routing: lead=opus-5.5×1 (interface-design, this thread).
