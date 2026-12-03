# What the best focus timers do well

Research for [#7](https://github.com/3ixas/flowtime-focus-timer/issues/7), part of the [clean-slate rebuild map](https://github.com/3ixas/flowtime-focus-timer/issues/2). Surveyed 3 December 2026.

**Question.** What do the strongest focus and Flowtime-style timers do well on iPhone and Mac today, and where do they fall short? Covers the core loop, alerts, forgotten or interrupted sessions, history and insight, and stand-out design ideas.

**Method.** App Store listings and release notes, the apps' own sites, pricing pages, changelogs, READMEs and help docs. User reviews and review-aggregator counts are used only as evidence of sentiment and are labelled as such. Nothing was installed, bought or signed up for, so every behavioural claim below is what the vendor or a reviewer *says*, not what I observed in the app. Sections mark **Observed** (what a source states) apart from **Judgement** (my reading for Flowtime).

## Bottom line

The native Apple-platform leaders (Flow, Session, Focused Work, Quartz, FlowTime) have solved the problem that sank the old Flowtime: the timer runs on the clock rather than the screen, an alert arrives with the app closed, and the session sits on the Lock Screen as a Live Activity. Web timers, Flowtime-style ones included, mostly say outright that a locked iPhone will delay or swallow the alarm. **No web Flowtime timer surveyed claims a reliable locked-iPhone alert.** That is the clearest gap for the rebuild to own.

The second gap is honesty about forgotten count-up sessions. Time trackers (Toggl, Clockify) ask "you went idle at 14:10, keep, trim or split?". Flowtime apps either say nothing, auto-stop at a hard cap (Focus Flow, 3 h), or only auto-stop Pomodoros (FlowTime). Nobody surveyed brings a Toggl-style correction to the Flowtime loop and recomputes the break from the corrected time.

Across the category, the complaints are about friction and pressure: extra screens at session end (Forest's 2026 redesign), reminders that break hyperfocus, paywalled history, ads, streak anxiety. The praise goes to calm, one-tap, honest tools that carry the session across devices.

## Apps surveyed

| App | Platforms | Loop | Why it matters here |
|---|---|---|---|
| **FlowTime** (Baltasar Jimenez) | iPhone | Pomodoro, Flowmodoro, % ratio | Most complete native Flowmodoro: alerts with app closed, Live Activity, widget, auto-stop rules |
| **Flowmo** | Web, iOS, Android | Flowmodoro x/5, configurable | Open-source web origin (AGPL), later native with Live Activity |
| **Flowtime°** (Ava Thalheim) | iPhone, Android | Classic, Pomodoro, Flowmodoro, Flow Session | Time-awareness reminders that don't end the session |
| **Focus Flow** | Web (PWA) | Pomodoro + Flowmodoro 1:5 | Explicit floor, cap, nudge and auto-stop rules |
| **Tobydoro**, **Flowmodoro** (RaynearSoft), **Quartz** | iPhone, iPad, Mac (Quartz + Watch) | Flowmodoro + others | Newer native entrants; Quartz's "honest record" and Mac menu bar |
| **Plyne** | macOS menu bar (open source) | Pomodoro + Flowmodoro hybrid | Overflow phase, retroactive entry, calm dashboard |
| **Session** | Mac, iPhone, iPad | Pomodoro with intention + reflection | Best cross-device story (start on Mac, phone shows it) |
| **Flow** (Yugen) | iPhone, iPad, Mac, Watch | Pomodoro | Category benchmark: 4.8★ on 1.8K ratings, 1M+ downloads (vendor figure) |
| **Focused Work** | iPhone, iPad, Mac | Templates incl. Flowmodoro | Deepest iOS system integration; instructive reviews |
| **Forest** | iPhone, Android, browser ext. | Tree grows while you stay off the phone | Cautionary 2026 redesign |
| **Toggl Track**, **Clockify** | Desktop, web, mobile | Time tracking | Reference pattern for idle and forgotten timers |

Web Flowmodoro pages (getflowtime.com, meetpeeka.com, flowmodorotimer.com, PomoFocus, TimerKit) were read for how web timers describe their own limits.

## Findings

### 1. Core loop

**Observed**

- Every Flowtime app counts up, then counts down a break computed from a ratio. The ratio is always adjustable: FlowTime has a "Percentage" mode, Flowmo lets you tweak x/5, Tobydoro offers "three break formulas", Focus Flow offers 1:5, 1:4 or 1:3, and RaynearSoft defaults to 1:6.
- Several cap or floor the break. Focus Flow saves nothing under 10 min and caps a break at 15 min. getflowtime.com keeps breaks between 1 and 30 min.
- Most Flowtime apps now also ship Pomodoro. Focus Flow argues the two fix different problems ("Pomodoro helps when starting is hard. Flowmodoro helps when the bell keeps cutting off the work") and writes both into one history.
- Session puts a stated intention before each session and a short reflection after it. A user review credits "the breath before each section" with helping them lock in.
- Session's contextual action button does one thing per state: start; save and take a break; save and start the next session; abandon.

**Judgement.** The loop itself is a commodity. Feel and trust are where apps differ. A single contextual primary action (Session) is the right model for a one-handed iPhone Home Screen app. Adding Pomodoro would dilute the identity of a personal Flowtime tool; leave it out unless the product-scope ticket says otherwise.

### 2. Alerts

**Observed**

- FlowTime: "The timer runs on the clock, not on the screen. You get an alert at the end of each phase even if the app is closed." It adds a Lock Screen and Dynamic Island Live Activity with pause and stop, plus a widget.
- Session: Live Activities "start automatically whenever macOS / iOS app starts a timer" (iOS 17.4+). Pro sends a "push notification: get notified on iPhone / watch when timer on Mac ended / went too long".
- Focused Work: "Session Alerts on all devices", Picture-in-Picture floating timer, StandBy, Control Center widgets.
- Flow, Be Focused, Flowmo, Tobydoro, Quartz and RaynearSoft all list Live Activities and Dynamic Island. They are now table stakes for native timers.
- Web timers describe their own limits. PomoFocus: "Phones aggressively suspend background apps, especially iPhones with the screen locked. The countdown will be correct when you return, but the sound may lag." meetpeeka: "phones lock their screens and pause web pages, so it works best on a laptop." One web timer's alarm "rings only while this page is open".
- The platform path for web exists: Web Push for Home Screen web apps since iOS 16.4, delivered "exactly like notifications from other apps", on the Lock Screen and a paired Watch ([WebKit](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)). Declarative Web Push, which needs no service worker, arrived in iOS 18.4 ([WebKit](https://webkit.org/blog/16535/meet-declarative-web-push/)).
- User review (Flow, 2022): the notification sound could not be muted and there was no vibration. The developer later fixed the sound. User review (Pomodoro Focus Timer, native, 2024): the notification did not arrive until the phone was picked up. The developer fixed it in 2025.

**Judgement.** On iPhone, "the alert arrives" is the product. Native apps meet it with local notifications. A web app can only meet it with a push scheduled on a server at the moment the break starts. No web Flowtime timer surveyed does this, which makes it the rebuild's headline differentiator and a strong case-study story. The scheduled-push and iOS-capability tickets own the how. The alert must also respect Silent mode and Focus, since users complain both when it is too loud and when it is too quiet.

### 3. Forgotten and interrupted sessions

**Observed**

- **Hard caps and auto-stop.** Focus Flow nudges at 90 min, then every 30 min, and stops the session at 3 h. FlowTime 2.14.0: "Left a Pomodoro running? It stops after four blocks in a row, so your stats only count real focus" (Pomodoro only; nothing stated for Flowmodoro).
- **Check-ins that don't end the session.** Flowtime°: "Gentle reminders help you notice passing time without automatically ending your session." Its developer's guide frames these as "a moment of awareness", not a command. Tobydoro "notices when your sessions run long and suggests a pause". Session Pro pushes when a timer "went too long".
- **Pause watchdog.** A Focused Work review (2024) complained that sessions "get paused and never restarted". The developer then added a 10-minute pause notification, and the reviewer added half a star.
- **Idle correction (time trackers).** Toggl's desktop app asks, on return, whether to *discard idle time*, *discard and continue*, *start a new entry for the idle time* or *keep it*. It can also end the entry at the moment the Mac sleeps. Clockify offers the same four choices.
- **Reversible and retroactive edits.** Session lets you undo an accidental abandon. Plyne offers "Retroactive entry. Forgot to start the timer? Add a past session by hand." Quartz promises that "History keeps an honest record: finished sessions, skipped ones, and exactly how long each really ran", and "always asks before ending a running session, on every device".
- **Overrun shown calmly.** Plyne's "overflow phase lets a session run a few minutes past the bell". Spooltime's Presenter mode turns the digits red at zero and "quietly count[s] up" instead of ringing.

**Judgement.** This was the second reason the old app was abandoned, and the category's best ideas compose into a clear design. Store a start timestamp, never ticks. Send a quiet check-in at a sensible point in long focus. When you return after a gap, ask once: "Focus looks like it ended around 15:40, keep, trim to then, or discard?". Recompute the earned break from the answer. Allow after-the-fact edits. Toggl shows the trim prompt; Plyne and Session show edit and undo. No Flowtime app surveyed puts these together.

### 4. History and insight

**Observed**

- Common: totals by day, week and month, session list, tags or projects, daily goal, streaks, CSV export (FlowTime Pro, Be Focused, Focused Work, RaynearSoft Pro, flowmodoro-app Pro).
- Richer: FlowTime Pro's weekly report shows best day, best hour, tags and change versus last week, plus a year heatmap. Quartz Pro shows best hours and days, a heatmap, and "clear headline numbers, not just charts". Session shows reflections per session and writes each session to Apple Calendar. Flow syncs to Calendar and Health.
- Deliberately calm: Plyne's dashboard is "a vertical timeline of your day and a week heatmap of focus minutes. No grades, no 'best day' badge, no red days". It offers observations only "when the signal is" strong ("Your focus usually lands between 9 AM and 11 AM"). FocusX offers "simple contribution-style stats, no dashboards", with no streaks or gamification.
- Streak softening: FlowTime gives "one free day a week" so a bad day does not break the streak.
- Paywalled memory: Session's free plan keeps "analytics from past 2 days". Flowtime° free keeps "1 day of history". User reviews of Flowmo object to $7.19/month for a timer; the developer later lowered it to $4.99.
- Reflection praised (user reviews): Session reviewers single out after-session notes as unexpectedly valuable over weeks.

**Judgement.** Generic totals are everywhere. Insight specific to the technique is not: what your natural focus length actually is, how often you overran a check-in, earned versus taken break. A timeline plus one heatmap plus two or three honest headline numbers beats a chart dashboard. Notes and tags look worth re-earning, because reviews praise reflection and tags are cheap. Streaks and badges do not.

### 5. Design ideas that stand out

**Observed**

- **Session**: a dial showing the block of time, intention-first start, a Mac mini player that stays "always on top" (built because the menu-bar icon got hidden), and actions from Live Activities and Control Center.
- **Forest**: the growing tree as a visible reason not to touch the phone.
- **Flowmodoro (RaynearSoft)**: "Flow Zones", where the session moves "from Struggle to Warm-up to Flow to Deep Flow… you'll think twice before stopping."
- **getflowtime.com**: shows the clock time the break ends ("Ends at"), not only a countdown.
- **Mac presence**: menu-bar timers (Vibr, Quartz, Plyne) and Session's floating mini player recur as the Mac pattern.
- **Calm, native craft**: Plyne respects Reduce Transparency, Increase Contrast and Reduce Motion. Reviewers describe Tide's full-screen photography as calm (secondary review, habi.app).

**Judgement.** The ideas worth borrowing are the calm ones: the session's shape made visible, an absolute end time ("break until 15:52"), and an always-visible small surface on the Mac. "Flow Zones" is clever but works against the technique. It pressures you to keep going, and the technique says stop when focus breaks.

### 6. Cautionary tale: Forest's 2026 redesign

**Observed (review-aggregator counts, all from sites that sell or promote competing apps).**

- StudyDuo dates the redesign to version 5.25.0 on 7 September 2026. The round dial became a bar, favourites disappeared, and "a finished session now stops on reward screens before you can plant again". Its count of one-star reviews per 50 US reviews rose from 12–17 before September to 27–29 in mid-September to mid-October.
- Stint counted 36 of the 150 most recent US reviews mentioning extra taps or screens between sessions, and 5 reporting that restarting from the Lock Screen became unreliable.
- ProdApps counted 72 reviews about extra screens around each session.
- Forest's own release notes for those versions say only "fixes for known issues and general performance improvements" (per StudyDuo).

**Judgement.** The end of a session is the most sensitive moment in a focus app. It should take one tap, and nothing else should compete for it.

## Patterns to adopt

1. **Clock-anchored timing.** Persist start and end timestamps and derive everything from them (FlowTime, TimerKit, PomoFocus).
2. **An OS-level alert that doesn't need the page alive.** On the web that means a server-scheduled Web Push to the Home Screen app, plus the same alert on the Mac.
3. **A quiet check-in during long focus, plus a ceiling.** One nudge (Flowtime°, Focus Flow at 90 min, Session's "went too long"), never a stream of them.
4. **Return-from-gap correction.** Keep, trim or discard, as Toggl and Clockify do, with the break recomputed. Add retroactive entry (Plyne) and undo (Session).
5. **One contextual primary action per state** (Session's action button).
6. **Absolute times in the UI**: "Break until 15:52" (getflowtime.com).
7. **Cross-device continuity**: start on the Mac and see or hear it on the phone (Session, Focused Work).
8. **Calm, honest history**: a timeline, one heatmap and a few headline numbers; observations only when the signal is real (Plyne, Quartz, FocusX).
9. **Light intention and reflection**: an optional one-line note (Session reviews, Plyne).
10. **Accessibility settings respected**: Reduce Motion and Increase Contrast (Plyne).

## Patterns to avoid

1. **Friction around session end**: reward screens, upsells, multiple taps (Forest 2026).
2. **Chatty or default-on in-session reminders** that break hyperfocus (Focused Work review, 2022). Check-ins should be sparse and quiet.
3. **Pressure mechanics**: streak anxiety, badges, "Flow Zones" goading you not to stop. Even FlowTime had to soften streaks with a free day.
4. **Silent failure**: a web alarm that only rings while the page is open, with the limitation buried in an FAQ.
5. **Feature sprawl**: ambient-sound mixers, co-op rooms, task-app integrations, achievements, 11 themes (FlowTime ships all of these). They make good marketing bullets but don't strengthen the core loop.
6. **Hiding history behind a paywall or a 1–2 day window.** For a personal tool, the record *is* the product's memory.

## Gaps a portfolio-grade rebuild could own

1. **The reliable web Flowtime timer.** A Home Screen web app whose break-end alert arrives on a locked iPhone, proven on a real device. No surveyed web Flowtime timer claims this, and several disclaim it. It is also the map's success bar.
2. **Honest time for count-up sessions.** The first Flowtime app to treat "I forgot to stop" as a first-class flow: a check-in, return-from-gap trim, and break recomputation. The parts exist across trackers; nobody combines them for Flowtime.
3. **Cross-device live session without a native app.** Session charges a Pro subscription for start-on-Mac, alert-on-iPhone. A synced web app can show the same session on both.
4. **Insight about the technique itself**: your natural focus length, check-in overruns, earned versus taken break. Most apps show generic totals.
5. **Craft.** Most Flowmodoro apps look like template utility UIs. A calm, typographic, well-animated one with excellent accessibility would stand out, and it suits a portfolio piece.

## Implications for the features that must re-earn their place

My judgement, offered as input to the product-scope ticket:

| Old feature | Landscape signal | Lean |
|---|---|---|
| Break ratio setting | Universal and expected | Keep, simple (one ratio, maybe a cap) |
| Tags | Common, cheap, feeds insight | Keep, minimal |
| Notes | Reflection praised in Session reviews | Keep as an optional one-liner |
| Heatmap | Common in the calm apps | Keep one |
| Charts | Generic; headline numbers preferred | Replace with a timeline and 2–3 numbers |
| Streaks | Source of pressure complaints | Drop or soften |
| CSV export | Common, low value daily | Cheap to keep if sync exists; low priority |
| Keyboard shortcuts | Mac apps use global hotkeys; web can't | Keep in-app; low priority |

## New sharp question

**Should the rebuild ever speak during focus?** The technique says never interrupt. The forgotten-session failure says something must. The landscape offers three answers: silence plus correction on return (Toggl-style), one quiet check-in at N minutes (Flowtime°, Session), or a hard auto-stop (Focus Flow at 3 h). The choice shapes the alert design, the push schedule and the honest-time logic. It belongs with the session-reliability or product-scope decision.

## Sources

Primary (vendor sites, App Store listings and release notes, docs, READMEs):

- FlowTime (Baltasar Jimenez), App Store listing and version history: https://apps.apple.com/us/app/flowtime-pomodoro-study-timer/id6819302003 and https://apps.apple.com/be/app/flowtime-pomodoro-focus-timer/id6819302003
- Flowmo, App Store listing, version history and user reviews: https://apps.apple.com/us/app/flowmo-flowmodoro-timer/id6670529689 ; GitHub: https://github.com/flowmoio/flowmo
- Flowtime° (Ava Thalheim): https://flowtime-app.com/ ; FAQ: https://flowtime-app.com/faq/ ; hyperfocus guide: https://flowtime-app.com/guides/hyperfocus-how-to-stop-without-killing-your-focus/ ; App Store: https://apps.apple.com/tw/app/flowtime-focus-time-tracker/id6768056969
- Focus Flow Flowmodoro rules: https://focusflowstudy.com/flowmodoro
- Tobydoro: https://apps.apple.com/us/app/tobydoro-focus-flow-timer/id6760758188
- Flowmodoro (RaynearSoft): https://apps.apple.com/us/app/flowmodoro-focus-flow-timer/id6756621130
- Flowmodoro (The Nomad Code): https://apps.apple.com/us/app/flowmodoro-flow-timer/id6759843315
- Quartz: https://apps.apple.com/us/app/quartz-focus-flow/id6767556559
- Plyne README: https://github.com/MolodykhV/Plyne
- FocusX: https://apps.apple.com/us/app/focusx/id6758237011
- Session: https://www.stayinsession.com/ ; pricing: https://www.stayinsession.com/pricing ; changelog: https://www.stayinsession.com/changelog ; App Store and reviews: https://apps.apple.com/us/app/session-pomodoro-focus-timer/id1521432881
- Flow (Yugen): https://www.flowapp.info/ ; features: https://www.flowapp.info/features ; App Store and reviews: https://apps.apple.com/us/app/flow-focus-pomodoro-timer/id1423210932
- Focused Work, App Store and reviews: https://apps.apple.com/us/app/focused-work-pomodoro-timer/id1523968394
- Pomodoro Focus Timer, App Store review and release notes: https://apps.apple.com/us/app/pomodoro-focus-timer/id1504867122
- Toggl desktop idle detection and sleep: https://docs.toggl.com/toggl-2-0-desktop-app
- Clockify idle detection: https://clockify.me/help/track-time-and-expenses/idle-detection-reminders ; https://clockify.me/help/apps/mac-desktop-app
- Web timers: https://getflowtime.com/flowmodoro-timer ; https://meetpeeka.com/flowmodoro-timer ; https://pomofocus.dirtsimple.app/docs/PomoFocus_UserGuide ; https://timerkit.app/ ; https://mihata.jp/en/clock/30-minute-timer ; https://github.com/tomdeabreucodes/flowmodorotimer
- Spooltime (developer post): https://forums.macrumors.com/threads/app-spooltime-2-1-pull-down-from-the-mac-menu-bar-to-set-a-countdown-or-clock-time-reminder-floating-timer-presenter-overtime.2495791/
- WebKit: https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/ ; https://webkit.org/blog/16535/meet-declarative-web-push/ ; https://webkit.org/blog/16574/webkit-features-in-safari-18-4/

Secondary (review sites and aggregators; several are run by competing apps, so treat them as sentiment, not fact):

- Forest review counts: https://studyduo.app/blog/forest-app-alternatives ; https://stintfocus.com/compare/stint-vs-forest ; https://productivity-apps.com/apps/forest/advisor ; https://www.mindfulsuite.com/reviews/best-focus-timer-apps
- Category comparisons used for discovery only: https://ioslovers.blog/blog/best-pomodoro-app-iphone-mac-vibr-be-focused-focus-keeper-forest-focus-to-do-flow-session/ ; https://www.nicecoder.com/blog/best-pomodoro-apps-for-iphone/ ; https://habi.app/insights/best-focus-timer-apps/
- Hacker News "Alternatives to the Pomodoro technique?" (Feb 2024): https://news.ycombinator.com/item?id=39348500

## Not covered or not verified

- **No hands-on testing.** Nothing was installed or run. Whether FlowTime's closed-app alert, Session's cross-device push or any Live Activity behaves as listed is unverified. So is how any app actually handles a forgotten Flowmodoro session beyond what its listing states.
- **Flow (Yugen) Flowtime support.** Flow is a Pomodoro timer. I did not confirm whether it has any count-up or Flowtime mode, or how its break notification behaves when ignored.
- **Live Activities for web apps.** I found no source saying Home Screen web apps can show a Live Activity. I assumed they can't; the iOS-capabilities ticket should confirm.
- **Mac surface for a web app.** Whether a Safari "Add to Dock" web app or Document Picture-in-Picture can give a menu-bar or always-on-top presence like Session's mini player was not researched.
- **Review samples.** App Store reviews come from the handful shown on each listing page; I did not read full review feeds. The Forest numbers come from third-party counts by competing apps, not my own count.
- **Evidence for the technique.** meetpeeka cites a 2023 study in which self-chosen breaks led to longer stretches with more fatigue. I did not read the study.
- **Android-only and Windows apps, Apple Watch-specific behaviour, ambient sound and app-blocking quality** were out of scope.
- **Not surveyed:** Rize, Timing, Opal, Structured, Be Focused's and Vibr's own sites (seen only via comparison articles), and Tide beyond a secondary review.
- **Prices** are as listed on the pages read on 3 December 2026 (US store) and vary by region.
