# Flowtime design

Visual direction for the clean-slate rebuild, decided in [#13](https://github.com/3ixas/flowtime-focus-timer/issues/13) on map [#2](https://github.com/3ixas/flowtime-focus-timer/issues/2).

## Product

- **Product:** an honest Flowtime timer, a calm Focus log and insight into your own rhythm.
- **Who and where:** one person, on iPhone first as an installed Home Screen web app, then on a MacBook. Native iOS is the next phase.
- **Main job:** start Focus in one tap, stop when the work stops, take a fair Break, and see your day and year without pressure.
- **Constraints:** one contextual primary action per state; no pause, streaks, goals or Pomodoro; absolute clock times; terms from [`GLOSSARY.md`](GLOSSARY.md) (Focus, Break, Session, Check-in, Forgotten Focus, Correction).
- **Success:** every core screen reads at a glance in light and dark, works with Reduce Motion and meets WCAG 2.2 AA, set in [Quality gates and proof](https://github.com/3ixas/flowtime-focus-timer/issues/20). For contrast that means 4.5:1 for text and 3:1 for control boundaries (1.4.11).

## Direction: warm and modern, with light that follows the day

The interface is warm in colour and wording, not in paper-and-ink styling. It is a clean sans-serif interface over warm stone neutrals, ink for the primary action, ember for Focus and sage for Break.

**Signature:** on timer screens the background shifts slowly with local time: morning, afternoon, evening, night. It comes from the product itself, which is built around clock times and your own daily rhythm. It is not decoration. The timer number uses an upright serif, the only serif in the product.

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

**Core loop (#16):** iOS, Mobbin flow and screen searches. These are also saved in the Flowtime collection.

| Reference | Role | Carry | Leave |
|---|---|---|---|
| [Opal, taking a break](https://mobbin.com/flows/39a1a1bd-44cf-47bf-b585-127cc7ea2077) | Focus → Break | One full-width action with quiet text under it; the same slot changes its label for the Break; an absolute range | Break length picker, Block list, red Stop |
| [Opal, session detail](https://mobbin.com/flows/dbd69008-e6d9-4fa1-8370-36ef93d031bc) | History bar | Away from the timer, the running Session as a bar with its action | Tab bar, stats |
| [Opal, starting a timer](https://mobbin.com/flows/b9e9caad-df96-47a8-9477-51ded4b72d37) | Start | Start as the lowest element, with its one option directly above | Duration stepper, stones, stats |
| [TIDE, focus card](https://mobbin.com/screens/f4e64ad4-04d4-4c21-a533-5075e17d05b7) | Start | Options gathered in the bottom half, under Start's thumb | Card chrome, Pomodoro |
| [stoic. breathing](https://mobbin.com/screens/ed178eee-3bd2-4b1e-a079-fc5af10e2a89) | Reach | One control near the bottom edge, nothing else to tap | Narrow pill |
| [TIDE, running focus](https://mobbin.com/flows/a2eef74c-3410-4efd-9b0d-97d1da48878a) | Reach | The top of the screen left to the mood | Small corner number, streak screen |
| [Atoms, ending a session](https://mobbin.com/flows/d8eadd3b-7d31-48a7-be53-47ed012b1bde) | Return | The finished state replaces the timer in the same frame | Confetti, "completed!" |
| [TIDE, alarm](https://mobbin.com/screens/951a907e-fbcd-4ba4-8e7f-c2ccec28ba5f) | Return | The time as the headline, actions low, the gradient carrying the moment | Snooze, dial |
| [TIDE, focus data](https://mobbin.com/flows/11fc3170-1bfa-44e6-a627-8d41c1c4aa94) | Moving around | No tabs; stats as a full sheet with a chevron and pull down | Its content |

These were rejected: a mid-screen Start (Atoms), corner pills and a dial (Tiimo), a break picker sheet (Opal), Pause and End (Atoms), a dock bar (Future), pressure copy with Snooze (Opal), a tab bar with a mini player (Deezer), a floating icon pill (Fabric), and a side drawer (Forest).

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

**Day light (timer screens only):** each time stop is a three-stop vertical gradient (top, middle, bottom). Interpolate between stops by local time: night until 05:00, morning in full at 08:00, afternoon at 14:00, evening at 19:00 and night again from 21:00, moving evenly between them. The ground changes at most once a minute, with no animation. On iPhone the status bar takes the ground's current top colour (`theme-color`, each scheme's meta in that scheme's colour, repainted with the ground), so the ground runs up behind it with no band; the page never rubber-bands.

| Stop | Light: top · middle · bottom | Dark: top · middle · bottom |
|---|---|---|
| Morning | `#F4E6D6` 0% · `#EFE9E0` 45% · `#ECE9E4` 100% | `#2A211B` 0% · `#1A1816` 50% · `#161514` 100% |
| Afternoon | `#EAE5DC` 0% · `#ECE8E2` 50% · `#F0E2D3` 100% | `#1B1A18` 0% · `#171615` 55% · `#241B15` 100% |
| Evening | `#E4E2E8` 0% · `#EAE5E2` 55% · `#F2E3D6` 100% | `#14141A` 0% · `#161515` 55% · `#2B1D16` 100% |
| Night | `#E3E3EA` 0% · `#E8E7E9` 50% · `#ECE9E6` 100% | `#111218` 0% · `#141414` 50% · `#191614` 100% |

On the Mac the gradient is two-stop: from `bg` at the top edge to the tint at the bottom. The tints are morning `#F4E6D6` / `#2A211B`, afternoon `#F0E2D3` / `#241B15`, evening `#F2E3D6` / `#2B1D16` and night `#E3E3EA` / `#111218` (light / dark).

The night stop is the evening with its warm glow gone: a cool top and a ground that settles back toward `bg`. In light it stays as light as the evening's top, the darkest ground muted text allows; in dark it sits just below `bg`.

## Type

- **Figtree** (400, 500, 600) for all interface text.
- **Newsreader**, upright 400, for the live timer number only: running Focus, Break countdown, and the Check-in timer. The break offer duration, History totals and every other number stay in Figtree.
- All numbers use tabular lining figures so digits don't shift while counting.
- On iPhone the timer is 108 px for `m:ss` / `mm:ss` and 82 px for `h:mm:ss`, so a running time over an hour fits a 390 px screen. History total is 56 px. Body text is 15–17 px.
- In the Mac glance the timer is 58 px for `mm:ss` and 44 px for `h:mm:ss`.

## Icons

Lucide (already in the stack) at a 1.8–2.2 stroke, used only for controls and the alert screen's bell. No emoji.

## Screens and states

All screens below are rendered in [`docs/design/prototypes/stress-test.html`](docs/design/prototypes/stress-test.html). For timer layout, navigation chrome (the History control, the reserved quiet slot) and sheet handles, [Core loop on iPhone](#core-loop-on-iphone) and its prototype supersede that render: Check-in and Correction sheets have no grab handle.

| Screen | Ground | Primary action | Quiet action / copy |
|---|---|---|---|
| Running Focus | Day light | Take a break | Intention above the number (optional); "Since 08:53" |
| Break offer | Day light | Start break | End session, or Discard after a Focus under one minute; "Add a note"; "47 min of Focus"; "Break until 15:01" |
| Break running | Day light | Back to Focus | "No alert on this device · Break ends 15:01" replaces "Until" when there is no alert |
| Break ended | Day light | Start Focus | End session; "Break ended at 15:01" (not a timer, so sans) |
| Start screen | Day light | Start Focus | "1 h 47 min of Focus today" (or "No Focus yet today"); "Intention (optional)" field and "Break 1/5 of Focus" above Start; layout in [Core loop on iPhone](#core-loop-on-iphone) |
| Start screen, alerts stopped | Day light | Start Focus | Bordered line at top: "Alerts stopped working · Turn back on" (#10 places it on the start screen). "Alerts off · Turn on" takes the same place after first-run is skipped |
| Check-in (2 h) | Day light, dimmed under a sheet | Yes, keep going | "I stopped at…" (outlined) |
| Forgotten Focus Correction | Sheet over day light | Save | Keep / Trim / Discard choice; Trim shows "Ended at" with ± steps and the trimmed duration |
| First-run alerts | Day light | Turn on alerts | Not now; "Know when time is up" / "Flowtime sends two alerts: when a Break ends, and a Check-in if Focus runs past 2 hours. Nothing else." |
| History | Flat | — | Total, day timeline, Longest and Usual start, year grid, Your rhythm, then rows: newest Session first, each Focus followed by its Break |
| History, insights not ready | Flat | — | A "Your rhythm" card in place of Longest and Usual start: "Usual start time and longest stretch appear after 7 days of Focus." with 7 pips beside "3 of 7 days" |

**Alert states from #10** (built in #40; see [Alert health and onboarding](#alert-health-and-onboarding)):
- **During Focus with no working alert:** the line under the timer reads "No alert on this device · Check-in at 10:53". #10's example names the Break end, which isn't known during Focus, so it names the Check-in instead. Elias confirmed this wording in #16.
- **Permission denied:** "No alert on this device" becomes a link to the steps for turning alerts on in iOS Settings.
- **"Alerts off":** shown on the start screen after first-run is skipped; one tap turns alerts on.
- **Failed send:** the next time the app opens it says "Your Break alert at 14:32 couldn't be delivered."

## Core loop on iPhone

How the loop feels in the hand: start Focus, take a Break, return, end the Session. These rules were decided in [#16](https://github.com/3ixas/flowtime-focus-timer/issues/16).

- **Prototype:** [`docs/design/prototypes/core-loop.html`](docs/design/prototypes/core-loop.html). It is tappable, and has a clock speed setting and simulations for the alert returns.
- **Renders:** [`core-loop-light.png`](docs/design/screens/core-loop-light.png) and [`core-loop-dark.png`](docs/design/screens/core-loop-dark.png).
- **Directions:** direction A, Still frame, is the rule. B and C can still be switched on in the prototype as explored alternatives.

### Layout

- **One action slot.** The 56 px primary button keeps the same position and size in every timer state. Only its label changes. It sits at the bottom, above the quiet slot.
- **One quiet slot.** It is 46 px tall and sits directly under the button.
  - It holds End session on the Break offer and on Break ended. After a Focus under one minute, the Break offer's quiet slot holds Discard instead: a Focus that short is most likely a mis-tap, and Discard keeps it out of History.
  - In every other state it stays empty but keeps its space, so the button never moves.
  - Navigation never goes in it.
- **The top stays still while time runs.** During Focus and Break the top carries the phase label ("Focus" or "Break" with its dot), the History control and the day light.
  - The only other tappable thing above the midline is the intention line during Focus.
  - The #10 alert lines keep their settled places.
- **The number stays centred**, as approved in #13.

### Start screen

- **Top:** "Alerts off · Turn on" or "Alerts stopped working · Turn back on", when one of them applies.
- **Middle:** today's total, "1 h 47 min of Focus today", or "No Focus yet today".
- **Above Start:**
  - **The intention field,** "Intention (optional)". Pressing Return on the keyboard starts Focus.
  - **A quiet line, "Break 1/5 of Focus".** It opens the Break length sheet: four presets (1/3, 1/4, 1/5, 1/6), each with an example ("9 min after 45 min"). The choice stays set. The same setting is under Settings → Break ratio.
- **Start Focus** sits in the action slot. With the keyboard open, the layout follows the visual viewport, so Start sits just above the keyboard.
- **Intention during Focus:** tapping the line above the number adds or edits the intention. When it is empty, the line reads "Add an intention". Elias agreed to this in #16. It keeps the one-tap Start free.

### Transitions

- **States change in place.** The Break offer and Break ended are states of the timer screen, not sheets or new screens.
- **Movement:**
  - The content above the button cross-fades: out over 160 ms while rising 8 px, then in from 8 px below.
  - The button's label cross-fades in 150 ms.
  - The button itself never moves.
- **Reduce Motion:** fades only, with no shift. Sheets fade instead of sliding.
- **Tap guard:** both slots ignore taps for 450 ms after any state change or after a sheet appears. Without it, a double tap on Take a break would also hit Start break.
- **Undo:** the Break offer shows "Focus ended at 14:52 · Undo" for 5 seconds, above the note field. Undo returns to the same Focus with its start time unchanged. This is #9's undo after stopping.
- **Break end with the app open:** the screen switches in place to Break ended and the chime plays (#10).

### Sheets

- **Sheets are only for questions that interrupt and for options.** These are the Check-in, "When did you stop?", the Forgotten Focus Correction, the choice between two running Focuses ([Live Session](#live-session)) and Break length.
- **Check-in, Correction and the two-Focus choice can't be dismissed.**
  - They have no grab handle, and neither pulling down nor tapping the scrim closes them.
  - A dismissal would be a silent answer, and #9 rule 1 forbids silent time changes.
- **History and Break length can be dismissed** by the chevron or Done, a tap on the scrim, or pulling down.
- **"I stopped at…"** opens "When did you stop?".
  - It has ± steps of 5 minutes, and the time starts at the Check-in (#10).
  - Save ends the Focus at that time and shows the Break offer for it.
  - The time stays between a minute into the Focus and now. These limits apply to Trim too.
- **The Correction** opens with Trim chosen, at the Check-in time. Keep ends the Focus at the moment of Save.
- **A window that runs out on screen:** if the 30 minutes pass while the Check-in or "When did you stop?" is open, the Correction replaces it.

### Returning

- **Opening the app always lands on the Session's current state.** If the state changed on another device after the alert was sent, the current state wins over the alert's target.
- **After the Break-end alert:** Break ended, in place.
- **After the Check-in alert:** the running timer, with the Check-in sheet over it.
- **After a Forgotten Focus,** meaning a Check-in left unanswered (#9):
  - the Correction sheet shows first;
  - after Save, the Session ends and the start screen shows.
  - Elias agreed to this in #16.

### Moving around

- **No tab bar.** The timer is home.
- **History:** a labelled "History" control at the top right of every timer screen opens History as a full sheet on the flat ground. The chevron or a pull down closes it.
- **A running Session stays in reach.** While a Session runs, History has a bar pinned at its bottom with:
  - the phase;
  - the time;
  - the current primary action.

  Tapping the phase or the time returns to the timer. The row matches the Mac glance.
- **Settings** open from the gear in History's header, never from the timer. A back chevron returns to History. Their rows are in [Settings](#settings).
- **Gestures only mirror a visible control.** Pull down mirrors the chevron, and nothing can be done by gesture alone.

### Explored, not chosen

- **B · Two places:** a labelled Timer · History bar at the bottom. It takes the thumb's best row and lifts the primary button about 60 px, for a destination that is opened less often than the action.
- **C · Low horizon:** the stretch. The number sits low and to the left, and Timer and History are pages you swipe between. It would change the approved centred number.

## Settings

Settings open from the gear in History's header, on the flat ground, with a back chevron to History and no Session bar. Decided in [#33](https://github.com/3ixas/flowtime-focus-timer/issues/33). Renders: [`settings-iphone.png`](docs/design/screens/settings-iphone.png) and [`settings-mac.png`](docs/design/screens/settings-mac.png), light then dark.

- **Groups, no headings.** Rows sit on `surface` cards (16 px radius) divided by `line` hairlines, in this order:
  1. **Account:** "Account" with "Sign in" as its value. Signed in, the value becomes the email, and the row leads to sign out and Delete account ([Account](#account)).
  2. **Timer:**
     - **Break ratio:** four presets (1/3, 1/4, 1/5, 1/6) in one row of 44 px choices, the chosen one filled with `ink`. The example for the chosen ratio sits to the right of the label ("9 min after 45 min"). It is the same setting as the Break length sheet.
     - **Check-in:** 1 h, 1 h 30, 2 h, 3 h, the same choices; 2 h by default. A change moves the running Focus's Check-in too, so while its Check-in is unanswered, a mark it has already passed is disabled: choosing it would make a Focus still being worked a Forgotten Focus at once.
     - **Chime:** on/off, "When a Break ends". On by default.
     - **Single-key shortcuts** (Mac only): on/off, "Space, H and ?".
  3. **Alerts:** "Alerts" on/off ("Break end and Check-in"), per device, then "Send test alert" ([Alert health and onboarding](#alert-health-and-onboarding)).
  4. **Tags:** a row leading to the tags ([Tags](#tags)).
  5. **Data:** "Export CSV", then "Privacy", leading to the privacy note.
- **Choices and switches** are outlined in `control` (3:1) and filled with `ink` when chosen or on.
- **Settings sync** with the account: Break ratio, Check-in and Chime, each the latest edit on any device. Alerts and Single-key shortcuts stay with the device.
- **Export CSV** writes every ended Session, oldest first: Date, Focus start, Focus end, Focus minutes, Break start, Break end, Break minutes, Intention, Note, Tags (named, in name order, separated by "; "). Times are local ("2026-12-06 14:05"); a Break still running has its start only. Fields with a comma, quote or line break are quoted, with quotes doubled; rows end in CRLF, after a byte-order mark. The file is `flowtime-YYYY-MM-DD.csv`: the share sheet saves it on an iPhone (an installed app can't keep a download), and a Mac downloads it.

## Tags

Light labels on Sessions, so insights can be split by kind of work. Decided in [#36](https://github.com/3ixas/flowtime-focus-timer/issues/36). Renders: [`tags-iphone.png`](docs/design/screens/tags-iphone.png) and [`tags-mac.png`](docs/design/screens/tags-mac.png), light then dark: the tag list, a delete asking first, Edit Session with tags chosen, and History's rows.

- **Managed in Settings → Tags,** on the flat ground with a back chevron to Settings and no Session bar.
  - At the top, a "New tag" field with Add; Return adds too.
  - Below, the tags on one `surface` card in name order, each with Rename and Delete as icon buttons (pencil, bin) named for the tag.
  - Rename turns the row into the field with Save; Escape cancels it without closing History.
  - Delete asks in the row: "Delete “Admin”? It comes off every Session." with Delete and Cancel. Deleting takes the tag off every Session.
  - With none: "No tags yet."
  - A name is one line of up to 40 characters. An empty name or one already used (ignoring case) is refused with "A tag needs a name." or "There’s already a tag with that name."
- **Attached in History:** Edit Session and Add a Session have a "Tags" group under the Note: every tag as a 44 px pill, outlined in `control` and filled with `ink` when chosen, then "New tag", which opens the field in place and chooses the tag it makes. Save writes the tags with the end and the Note, in one edit.
- **Not on the timer.** A Session is tagged after its Focus, in History: the timer stays one tap, and the timer route has no room in its JavaScript budget.
- **On a row:** the Session's tags sit under its time and Note as small labels (13 px, `ink` on `surface`, 6 px radius), in name order. A Session without tags shows none.
- **Stored** like Sessions, for the sync slice: each tag has an id, per-field edit times and a tombstone; a Session's tags are one field, `tagIds`, last write wins. Deletes win.

## Rhythm insights

What Elias's own rhythm looks like, shown only once there is enough of it. Built in [#37](https://github.com/3ixas/flowtime-focus-timer/issues/37). Renders: [`rhythm-iphone.png`](docs/design/screens/rhythm-iphone.png), light then dark: not ready, ready, and split by a tag not yet ready; [`rhythm-mac.png`](docs/design/screens/rhythm-mac.png), ready in the desktop layout.

- **After 7 days with Focus.** Until then History shows a "Your rhythm" card (`surface`, a `line` hairline, 16 px radius) where Longest and Usual start sit: "Usual start time and longest stretch appear after 7 days of Focus." with seven pips beside a visible count, "3 of 7 days". Longest and Usual start wait too.
- **Then "Your rhythm"** follows the year grid (on the Mac, in the left column), over the last 28 days with Focus, as numbers:
  - Typical Focus: the median Focus length.
  - Best hours: the clock hour with the most Focus, with the hour beside it (across midnight too) when that has at least half as much ("09:00 – 11:00").
  - Break earned against taken: "75%" "of earned Break taken". A Break offer or a Break still running isn't counted until it is settled.
  - "1 of 9" "Focus past the Check-in": Focus that reached the current Check-in mark.
  - Typical Focus by time of day: Morning (05:00–12:00), Afternoon (12:00–17:00), Evening (17:00–21:00) and Night (21:00–05:00), by when the Focus started. Each part appears once it has Focus on 7 days.
- **Split by tag:** a row of 44 px radio pills, All then each tag on a Session, styled like the Tags pills. A deleted tag never shows. A tag with Focus on fewer than 7 days shows "Insights for this tag appear after 7 days of Focus with it." with its pips and count.
- **No charts.** Numbers only, like the headline numbers above them.

## Alert health and onboarding

Flowtime never lets Elias rely on an Alert that won't come. Built in [#40](https://github.com/3ixas/flowtime-focus-timer/issues/40), which renders the five Alert screens #10 left unrendered. Renders: [`alert-health-iphone.png`](docs/design/screens/alert-health-iphone.png) and [`alert-health-mac.png`](docs/design/screens/alert-health-mac.png), light then dark.

- **Focus-mode step:** once Alerts are on (from first run, the start screen or Settings), the next full screen on the day light, shown once: the bell, "Allow Flowtime in your Focus modes", "A Focus mode holds back alerts from apps it doesn't allow.", then three numbered steps (iPhone: "Open Settings, then Focus." / "Choose a Focus, then Apps." / "Add Flowtime. Do the same for each Focus you use."; the Mac names System Settings and Allowed Notifications). Done sits where Turn on alerts was, and the quiet slot keeps its space.
- **Safari tab on iPhone:** on the first visit, a dismissable sheet over the start screen: "Add Flowtime to your Home Screen", "Alerts reach Flowtime only when it opens from your Home Screen.", then "Tap [Share icon] Share in Safari." / "Choose Add to Home Screen." / "Open Flowtime from your Home Screen.", with "Continue in Safari". Shown once; the timer works behind it. Not shown without Alert keys (preview builds).
- **Start screen notices:** the bordered line at the top of the start screen (and of Break ended): "Alerts off · Turn on" once first run was skipped or denied (not after Alerts were turned off in Settings, a choice), and "Alerts stopped working · Turn back on" when the launch check finds them broken. One tap fixes each: it turns Alerts on, and for a broken subscription drops it and subscribes anew. After a denial the browser can't ask again, so the tap opens the Settings steps instead.
- **Alerts paused:** past the month's Alert ceiling ([#48](https://github.com/3ixas/flowtime-focus-timer/issues/48)), a refused schedule puts "Alerts are paused until 1 January" in the same bordered line, with nothing to tap (the date is the next month's first day, in the browser's locale). It shows while Alerts are on, the date hasn't come and neither line above applies; it goes when a schedule lands. Meanwhile the running Focus or Break says "No alert on this device", as for any refused Alert. The owner's Alerts are never paused. Render: [`alerts-paused-iphone.png`](docs/design/screens/alerts-paused-iphone.png) (Break ended, light then dark).
- **Launch check:** on every launch, and on a return to the app after 5 minutes away, while Alerts are on: notification permission, the browser's subscription, and whether the server still holds it live. A schedule refused for want of a subscription (409) marks Alerts stopped working too. A check that can't reach the server changes nothing.
- **Failed send:** the same bordered line, under any other, says "Your Break alert at 14:32 couldn't be delivered." ("Check-in alert", "test alert" for the others) for the newest Alert since the last check that no push service took, or that this device's push service refused. Said once; gone when the next Focus starts from the start screen or Break ended, so one found on a launch into a running Focus waits for those.
- **No-alert line:** during Focus "No alert on this device · Check-in at 10:53", during a Break "No alert on this device · Break ends 15:01", whenever Alerts are off, broken or impossible here (a Safari tab), or the running Focus or Break's own Alert isn't scheduled: started offline, refused, or still failing 5 seconds after it was asked for. A schedule that lands later (back online, a retry) brings back "Since" or "Until".
- **Permission denied:** "No alert on this device" becomes a link (`ink`, semibold) that opens "Turn on notifications", a dismissable sheet: "Open Settings, then Notifications." / "Choose Flowtime." / "Turn on Allow Notifications." / "Come back to Flowtime and turn alerts on." (the Mac names System Settings and its "Allow notifications" switch).
- **Settings → Alerts:** the switch turns Alerts on (asking for permission in the tap) or off on this device; off cancels its pending Alerts. Without an account, off deletes the device's anonymous identity from the server, with its subscription and pending Alerts ([#46](https://github.com/3ixas/flowtime-focus-timer/issues/46)); a deletion that can't reach the server is tried again until it does. Its detail reads "Break end and Check-in"; outside the installed app it is disabled with "Only in the installed app", and where notifications can't work at all, "Not available here". After a denial the status line says "Notifications are off for Flowtime. Allow them in Settings → Notifications → Flowtime, then try again." (the Mac names System Settings); a failure, "Couldn't turn on alerts. Try again." or "Couldn't change alerts. Try again."
- **Send test alert:** enabled while Alerts are on. A real Alert, "Test alert" / "Alerts reach this device.", about 10 seconds after the tap, to every live subscription of the identity. At most one a minute and ten in any 24 hours, held on the server. The status line under it says "A test alert arrives in about 10 seconds.", "One test alert a minute. Try again shortly.", "That's 10 test alerts in 24 hours. Try again later.", "Alerts are paused until 1 January." (past the month's ceiling), "Alerts stopped working. Turn them off and on again." or "Couldn't send a test alert. Try again."
- **Mac glance:** with no working Alert the absolute time beside the phase names what is missing: "No alert · Check-in at 10:53" during Focus and "No alert · Break ends 15:01" during a Break, in place of "Since …" and "Until …". The start-screen notices wait for a larger window.

## Account

Signing in with a passkey or an email code, signing out and the privacy note, behind Settings. Built in [#42](https://github.com/3ixas/flowtime-focus-timer/issues/42) and [#43](https://github.com/3ixas/flowtime-focus-timer/issues/43); History sync in [#44](https://github.com/3ixas/flowtime-focus-timer/issues/44); Delete account in [#46](https://github.com/3ixas/flowtime-focus-timer/issues/46). Renders: [`account-iphone.png`](docs/design/screens/account-iphone.png) and [`account-mac.png`](docs/design/screens/account-mac.png), light then dark: the email step, the code step, signed in, the sign-out warning and the privacy note. Passkeys: [`account-passkey-iphone.png`](docs/design/screens/account-passkey-iphone.png) and [`account-passkey-mac.png`](docs/design/screens/account-passkey-mac.png), light then dark: sign in, a cancelled passkey, the passkey offer, and signed in with a passkey. Sync: [`account-sync-iphone.png`](docs/design/screens/account-sync-iphone.png) and [`account-sync-mac.png`](docs/design/screens/account-sync-mac.png), light then dark: Settings after a sign-in that added History, and the privacy note. Delete account: [`account-delete-iphone.png`](docs/design/screens/account-delete-iphone.png) and [`account-delete-mac.png`](docs/design/screens/account-delete-mac.png), light then dark: the export offer, the confirmation, a deletion that failed, and Settings after.

- **Settings → Account:** the row's value is "Sign in", or the email once signed in, with a chevron. It opens the Account view on the flat ground, back chevron to Settings, no Session bar. A build without Supabase's and Turnstile's keys (a preview) shows the row disabled.
- **Passkey:** the everyday sign-in; the email code creates the account and is the way back in. Where the browser can use passkeys, the email step starts with "Sign in with passkey" in the primary button, and "Send code" below the field turns outlined (`control`). The system's passkey prompt picks the account: no email is asked for. Its challenge is fetched behind invisible Turnstile when the view opens, so the prompt starts in the tap's own turn as Safari requires. A cancelled prompt says "No passkey used. Sign in with an email code instead."; one that fails, "Couldn’t sign in with a passkey. Try again, or use an email code."; one refused for too many tries, "Too many tries. Try again in a few minutes, or use an email code."; each under the button, with the email step still there (its own messages stay under the field).
- **Passkey offer:** a code sign-in to an account with no passkey, on a browser that can make one, shows "Sign in with a passkey next time, instead of a code." with "Add passkey" (primary) and "Not now" (quiet); both return to Settings once done. A cancelled prompt says "No passkey added."; a failure, "Couldn’t add a passkey. Try again."; too many tries, "Too many tries. Try again in a few minutes." Signed in, the Account card shows "Passkey" with its name (such as iCloud Keychain; "On" when the authenticator gives none; "2 passkeys" for more than one), or an "Add a passkey" row (also when the list can't be read) that opens the same view, with "Cancel" in place of "Not now". The relying-party ID is `flowtime.eliasb.dev`, fixed for good: a passkey works only for the domain it was made for.
- **Email step:** one "Email" field and "Send code" in the primary button's shape; Return sends too. Invisible Turnstile runs first; a challenge Cloudflare asks to be tapped shows under the button. "Privacy" sits below as a quiet text button.
- **Code step:** "Enter the code sent to owner@example.com.", then a "Code" field (6 digits, one-time-code autofill, digits only, spaces and dashes dropped) and "Sign in". Below, "Send a new code" (status "New code sent.") and "Change email".
- **Messages** (in `focus-ink`, under the field): "Flowtime isn't open for new accounts yet." for any address but the owner's until Open to others; "Check the email address."; "Too many tries. Try again in a few minutes."; "Couldn't send the code. Try again."; "That code didn't work. Check it, or send a new one."; "Couldn't sign in. Try again."
- **Signed in:** signing in returns to Settings, whose row now shows the email. The device's History joins the account without asking; once it is on the server, a line under the Account row, in `muted`, says "Added 12 Sessions from this device." ("Added 1 Session…"), until Account opens again. Nothing shows when nothing was added or it couldn't be sent yet (it goes on the next sync). The Account view shows the email (and the passkey) on a `surface` card, then "Sign out" and "Delete account".
- **Sign out** returns to Settings showing "Sign in". The device is back in device-only mode: no identity and Alerts off, so the start screen offers "Alerts off · Turn on". The account keeps the History; the device's copy of its Sessions and tags goes, apart from a Session still running and anything the account doesn't hold yet, which stay with the device, with the tags they use, and join the account at the next sign-in (a device signed in before sync that never synced keeps all of it). A sign-out the page didn't live to finish is finished the next time the app opens. So is one the server made, by deleting the account or ending its session: each device asks when it opens, comes back on screen or a sync fails, and an open one hears of a deletion at once. Settings stay as they are. Changes are sent first; if some still can't be, it asks first, in the card: "3 changes haven't synced. Sign out anyway?" ("1 change hasn't synced."), with "Sign out" filled in `ink` and "Cancel" outlined. If the device itself fails, "Couldn't sign out. Try again." shows under the card.
- **Delete account** asks in the card, in two steps, with the Sign out row hidden meanwhile. First the export: "Deleting the account removes your History from the server and signs out every device. Export it first?", with "Export CSV" filled in `ink` (the same file as Settings → Export CSV; once saved, the next step shows; a share sheet closed unsaved stays here) and "Continue" outlined. Then: "Delete the account? This can't be undone.", with "Delete account" filled and "Cancel" outlined. Deleting removes at once everything the server holds for the account (Sessions, Notes, tags, settings, passkeys, push subscriptions, pending Alerts cancelled) and signs out every device: this one returns to Settings showing "Sign in", with "Account deleted." under the Account row, left as a sign-out leaves it (a Session still running and anything the account never took stay). Every other device open on the account signs out within 2 seconds, the rest when they next open. If the server can't be reached, "Couldn't delete the account. Try again." shows under the card and nothing changes; if the device's session had already ended, so it can't ask, it signs out instead, returning to Settings with "Signed out. Sign in again to delete the account." under the Account row. Cancel returns focus to the Delete account row.
- **Privacy:** a note in five short parts under semibold headings: On this device, On the server, Services, Where, and who can see it, Deleting it. It opens from Settings → Privacy and from the email step, and goes back to where it was opened. Its text scrolls as a focusable region.

## Live Session

One Session runs per account, and every signed-in device shows it. Built in [#45](https://github.com/3ixas/flowtime-focus-timer/issues/45). Renders: [`live-session-iphone.png`](docs/design/screens/live-session-iphone.png) and [`live-session-mac.png`](docs/design/screens/live-session-mac.png), light then dark: the two-Focus choice.

- **Live:** while the app is open, a Session started, ended or changed on one device shows on the others within 2 seconds, with no notice of its own: the timer simply moves to the Session's current state. Undo stays on the device that was tapped. A device that was closed or in the background catches up when it opens, comes back on screen or takes focus.
- **Starting:** a tap on Start Focus (or Back to Focus after a Break) first asks the account whether a Session is already running, for up to 1.5 seconds; taps wait meanwhile. If one is, the device shows it instead of starting another. An Intention typed for the Focus that didn't start stays in its field for the next one. Offline, or if the account doesn't answer in time, the Focus starts as before, at the time of the tap.
- **Two Focuses started offline:** the device that syncs second asks once, on a sheet over its timer: "A Focus was already running on your iPhone from 09:14" ("your iPad", "your Mac"; "another device" when the other app didn't say), then "This one started at 09:21." Two buttons: "Keep that one" and "Keep this one", the earlier start's filled (`ink`) and first, the other outlined. The one not kept is discarded, as a discarded Focus is. Like the Check-in, the sheet can't be dismissed and holds taps for 450 ms when it appears. Until it's answered, this device's Focus stays on this device only and its Alerts are not scheduled.
- **Device names:** iPhone, iPad or Mac, from the browser. "MacBook" can't be told from an iMac, so it says "your Mac".
- **Alerts:** a Break-end or Check-in Alert goes to every device with Alerts on, and each one checks the account's current state when it's due: a Break ended early, a Check-in answered or a Session deleted on any device stops it everywhere, even when that device has Alerts off.

## Owner Alert page

The standing proof that Alerts are on time, for the alert bar, the soak and after launch. Built in [#47](https://github.com/3ixas/flowtime-focus-timer/issues/47). Renders: [`owner-alerts-iphone.png`](docs/design/screens/owner-alerts-iphone.png) (the page, then not found; light then dark) and [`owner-alerts-mac.png`](docs/design/screens/owner-alerts-mac.png) (light, dark).

- **At `/alerts`, for the owner only.** The page holds no data and says nothing of itself: it asks the owner-only route with the device's signed-in account, and shows nothing until it answers. Without an account, or with any account but the owner's, it shows "Page not found", which looks the same as any address Flowtime doesn't have (the page itself is served to anyone, so only its data route answers 404). No link leads to it: the owner opens it in Safari, signed in there.
- **On the flat ground**, one column (640 px at most): "Alerts", then the period as 44 px radio pills, "24 hours", "7 days" (chosen first) and "30 days", styled like the Tags pills.
- **Numbers, as in Your rhythm:** the 95th percentile lateness of the sent Alerts ("1.2 s", "Late at the 95th percentile"; "None sent" when there are none) and the number of Alerts in the period, those still to come included. Failed attempts and Alerts not sent show in the counts, not in the percentile. Under them, in `muted`, the results that happened: "38 sent · 3 cancelled · 1 failed · 1 not sent · 2 scheduled" (sent always; the rest only when there are some).
- **The Alerts, newest first,** on one `surface` card, each row: the kind ("Break end", "Check-in", "Test") and its result on the right, then "Due 10 Dec 14:32:05 · Sent 14:32:06 · 1.2 s late" in `muted`. Results: Sent, Cancelled, Scheduled; "Failed · 410" (each push service's status; "unreachable", "refused", or "no device" when there was nothing to send to), whose attempt reads "Tried …"; and "Not sent", a scheduled Alert 5 minutes past its time with no send. Failed and Not sent are in `focus-ink`. A send before its time says "early". The newest 500 are listed: "Showing the newest 500 of 1,234." ("Showing the newest 500." when the numbers are capped). The numbers count them all, up to the newest 50,000 in the period; past that, "The numbers leave out the oldest Alerts in the period."
- **Empty:** "No Alerts in the last 7 days." **Failed to load:** "Couldn’t load Alerts." with "Try again", outlined.
- **Delivery records only:** each Alert's kind, times, result and push statuses. No person, Session, device or subscription leaves the server, and nothing is recorded about the visit.

## Mac

The Mac surface is the Safari Dock web app (`display: standalone`), so all navigation lives inside the app. This comes from [#15](https://github.com/3ixas/flowtime-focus-timer/issues/15#issuecomment-7424000629); see `docs/research/macbook-surface.md` on `research/macbook-surface`. Renders: [`docs/design/prototypes/mac.html`](docs/design/prototypes/mac.html).

- **Layouts by window size:**
  - **Glance** when the content is at most 320 px tall. A real window starts at the minimum of about 336 × 186.
  - **Phone layout** when the window is narrower than 640 px.
  - **Desktop layout** otherwise.
- **Glance:**
  - Top row: the phase (dot + Focus or Break) on the left, and an absolute time on the right ("Since 14:05", "Until 15:01"; with no working Alert, "No alert · Check-in at 16:05" and "No alert · Break ends 15:01").
  - Bottom row: the serif timer (58 px, or 44 px for `h:mm:ss`) and one primary button, 40 px tall.
  - Break ended shows "Break ended at 15:01" with Start Focus, and End session as quiet text.
  - Check-in shows "Still focusing?" with both answers side by side.
  - The start screen shows today's total with Start Focus. The Break offer shows "Break until 15:01" and the Focus it follows, with Start break, End session (or Discard) as quiet text, and Undo in the phase's place while it lasts. The Intention, the Note and Break length wait for a larger window.
  - A sheet over the glance fills the window. The taller ones ("When did you stop?" and the Correction) scroll.
  - The same layout becomes the Float window wherever Document Picture-in-Picture exists. It needs no separate design. "Float" sits in the top bar outside the glance, and while the timer floats the window behind says "Flowtime is floating" with Bring back.
  - **Checked 2026-12-06 (#50):** Safari and iOS Safari have no Document Picture-in-Picture (MDN's compatibility data: Chrome 116 and Firefox 151 only, Safari no), and WebKit under Playwright has no `documentPictureInPicture`. Float is therefore absent in the Dock app until WebKit ships it.
- **Keyboard and menus:**
  - Single keys, no ⌘: Space presses the primary button, H opens History, Escape closes a dismissable sheet, and ? opens the shortcut list (a sheet). They are ignored while typing in a field, while a sheet is open, and with ⌘, Control or Option; Space on a focused button presses that button.
  - Settings has a "Single-key shortcuts" row on a Mac, on by default, that turns Space, H and ? off on that device (WCAG 2.2, 2.1.4 Character Key Shortcuts: speech input can type a lone letter). Escape still closes a sheet.
  - The manifest's shortcuts put Start Focus and End Focus in the File and Dock menus. Start Focus also works during a Break (Back to Focus); End Focus is Take a break. Anything else does nothing.
- **Login item:** the Dock app's first open, on the start screen, suggests opening Flowtime at login in a sheet with the steps: Control-click Flowtime in the Dock, then choose Options, then Open at Login. It is shown once.
- **Desktop:**
  - Timer and History are tabs at the top of the window.
  - The timer is centred at 150 px with the button directly below it.
  - History runs in two columns: the day and the year on the left, Sessions on the right. It stays on the flat ground.
  - A window too short for the whole timer scrolls rather than overlapping.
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

- [ ] On a 390 × 844 iPhone in light and dark, every screen in the table matches the stress-test render in hierarchy, copy and tokens, with the core-loop layout, navigation and sheet rules applied on top.
- [ ] A timer over an hour (`h:mm:ss`) fits without clipping at 375 px wide.
- [ ] Day light appears only on timer screens. History and lists stay flat.
- [ ] All text passes AA at every day-light stop, checked with real colours, not just the token pairs.
- [ ] Interactive control outlines reach 3:1. Phase dots, the timeline and the pips have their information repeated as visible text.
- [ ] The year grid shows a visible total, can be inspected day by day by keyboard, hover and touch-scrub with an `ink` outline on the active day, and has a screen-reader summary.
- [ ] Reduce Motion produces no movement apart from fades.
- [ ] At 336 × 186 the glance layout shows the phase, the time and one primary action, with nothing clipped, in every state.
- [ ] The Dock app's title bar matches the top of the window in light and dark.
- [ ] In the installed iPhone app, the status bar matches the top of the day light in light and dark, and the page doesn't bounce.
- [ ] The primary button keeps the same position and size in every timer state, and the quiet slot keeps its space when empty.
- [ ] Two taps 80 ms apart on Take a break never start a Break. Undo returns to the same Focus with its start time unchanged.
- [ ] With the keyboard open on the start screen, Start Focus stays visible.
- [ ] The Check-in and Correction sheets can't be dismissed by pulling down or tapping the scrim. History and Break length can.
- [ ] The Session's action is reachable from History while a Session runs.

**Device checks for the build**, on an installed Home Screen app, one-handed and with each hand:
- **Cold open, then Start Focus, ten times.** Each start takes one tap with no change of grip.
- **The full loop.** The thumb stays in one place, and the state is clear without reading the button.
- **Open History and come back, during Focus and during Break.** A miss or a change of grip on the top-right History control more than 2 times in 10 sends navigation back for review, with B's bar as the fallback.
- **Pull down to close History.** No page rubber-banding and no clash with the home gesture.
- **A real Break-end push and a Check-in push from the lock screen** land on the right state.
- **Forgotten Focus Trim and Save** work one-handed.
- **Reduce Motion** produces fades only.

## Open decisions and gaps

- **Mac:** the glance and desktop layouts are rendered. Not yet checked: the phone layout in a narrow, tall window, and a real Safari Dock app's title bar in dark mode.
- **Core loop, not yet checked on a device as an installed app:**
  - Elias used the prototype on his iPhone inside T3 Code, not as a Home Screen app.
  - Standalone behaviour, the keyboard against the visual viewport, sheet dragging against overscroll, and safe areas still need the device checks above.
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
6. **Core loop (#16):**
   - **References:** seven Mobbin searches produced 19 iOS candidates across five questions: start, the move into a Break, reach, returning, and moving around. Elias had no examples of his own.
   - **Decision:** Elias handed the reference decision to the Principal (Fable 5.2). It kept the approved still layout as the rule and proposed three directions: A Still frame, B Two places, and C Low horizon as the stretch.
   - **Prototype:** one file with all three directions, a tap guard and Undo, and the alert-return simulations. It was checked in headless Chromium in light and dark.
   - **Choice:** Elias used it on his iPhone through T3 Code and chose A.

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

- 2026-12-04, #16: Elias approved the core loop with direction A, Still frame. He also agreed to:
  - editing the intention during Focus;
  - the start screen after a Forgotten Focus Correction;
  - the during-Focus no-alert line, "No alert on this device · Check-in at 10:53".

- 2026-12-06, #33 (PR #70): Elias approved the Settings design: the row groups, the inline Break ratio and Check-in choices, disabled rows for later slices, and the passed-mark rule for a running Focus.
- 2026-12-06, #36 (PR #71): Elias approved the Tags design: managing tags in Settings → Tags, tag pills in Edit and Add a Session with New tag in place, small labels on History rows, and tagging after the Focus rather than on the timer.
- 2026-12-06, #37 (PR #72): Elias approved the Rhythm insights design: the not-ready card in place of Longest and Usual start, "Your rhythm" after the year grid as numbers, parts of the day each after 7 days, and the split by tag.
- 2026-12-10, #40 (PR #78): Elias approved the Alert health and onboarding design as rendered: the "Alerts stopped working · Turn back on" notice, the once-said failed-send line, the no-alert line when Alerts aren't working, and the Settings Alerts rows with the test Alert and its limits.

Routing: lead=opus-5.5×1 (interface-design, this thread).
Routing (#16): lead=opus-5.5 (interface-design, pickup thread); principal=fable-5.2@medium×1 (reference decision).
