# Why the current app loses time and never alerts

Research for [#4](https://github.com/3ixas/flowtime-focus-timer/issues/4), part of the [clean-slate rebuild map](https://github.com/3ixas/flowtime-focus-timer/issues/2). Diagnosis only; no app code was changed.

Code traced at `origin/main` (`3e355e7`). Line numbers below refer to that commit. Researched 2026-12-03.

## Answer in brief

Both failures have the same root: **the app only does anything while its page is alive and in the foreground**, and on an iPhone Home Screen web app the page is suspended when the phone locks or the app is switched away, and can be evicted outright. The code then compounds that platform limit with its own design faults:

- **No alert.** The break-end signal is a check inside a 1-second `setInterval` in the page. Nothing is scheduled outside the page: no push subscription, no service-worker notification, no server. When the page is suspended, the check never runs, so the chime and notification fire late (on return) or never (if the page was evicted). Even when it does run, the notification uses `new Notification()`, which iOS Home Screen web apps do not display; iOS only shows notifications sent from a service worker.
- **Lost or wrong time.** Only the running focus session is persisted, and only as a start timestamp. Results, break and break-complete state live only in React memory, so an eviction or a tap on History/Settings after a session ends silently drops that session from history. A running session older than five minutes can never be resumed after a reload, because "stale" is measured from session start rather than from when the app was last seen. When it is ended instead, the recorded duration is start-to-reopen wall-clock time, with no way to tell work from time away.

## How the pieces are wired

- `HeroSection` is rendered only by the `/` page (`src/app/page.tsx:10`). It owns `useTimer`, `useAudioChime` and `useNotifications` and passes `handleBreakComplete` (chime + notification) into `useTimer` as `onBreakComplete` (`src/components/hero/HeroSection.tsx:28-34`, `:59`).
- The header links to `/history` and `/settings` with client-side `Link`s (`src/components/layout/Header.tsx:44`, `:58`). Navigating there unmounts `HeroSection` and all its in-memory timer state.
- The service worker is registered in production only (`src/hooks/useServiceWorker.ts:56-62`) and handles only `install`, `activate` and `fetch` for offline caching (`public/sw.js:20-135`). It has no `push`, `notificationclick` or `showNotification` code (grep of `public/sw.js` for those terms finds nothing).

## Failure 1: no notification or signal when time was up

"Time up" exists only at the end of a break: focus counts up and has no target. Causes, in the order a signal would have to pass through:

| # | Cause | Where | Kind | Evidence |
|---|---|---|---|---|
| A1 | The break end is detected only by an in-page interval tick. `onBreakComplete` runs from `updateRemaining` inside `setInterval(…, 1000)`; no timer, notification or push is scheduled for the end time itself. If the page is suspended, the end passes unnoticed until the next tick after the user returns. | `src/hooks/useTimer.ts:192-223` (fires at `:198-208`, interval at `:215`) | Code design meeting platform limit | **Confirmed by execution** (probe P1): with the wall clock moved 30 min past a 5 min break end and no timer callbacks run, `onBreakComplete` had been called 0 times and state was still `break`; it fired once on the first tick after "resume". |
| A2 | If iOS evicts the suspended page during a break, the break is gone and no signal ever fires: `startBreak` writes nothing to storage, and the break end time lives only in React state. On reload the app opens at `stopped`, with no recovery prompt. `ActiveSession.isBreak` exists (`src/types/index.ts:17`) but is only ever written as `false` (`useTimer.ts:230`, `:353`). | `src/hooks/useTimer.ts:305-316` | Code | **Confirmed by execution** (P2): during a break, `localStorage` held no keys; after unmount and remount, state was `stopped`, `needsRecovery` was `false`. |
| A3 | The notification uses the page-context constructor `new Notification(title, …)`. In Safari on iOS the `Notification` interface exists only in Home Screen web apps, and even there "a notification can only be sent from a service worker" (MDN browser-compat-data `api.Notification.Notification`, `safari_ios`: `partial_implementation`). MDN notes the constructor fails in nearly all mobile browsers and recommends `ServiceWorkerRegistration.showNotification()`. So on the iPhone this call shows nothing even when the page *is* awake and permission is granted. | `src/hooks/useNotifications.ts:133` | Code (wrong API for the platform) | Inferred from reading plus current primary compat data; not run on a device. |
| A4 | There is no background delivery path at all. A notification while the app is closed or the phone is locked needs Web Push: a push subscription, a service-worker `push` handler that calls `showNotification`, and a server that sends the push at the right time. None of the three exists (`public/sw.js` handles caching only; no `PushManager.subscribe` anywhere in `src/`; no backend). | `public/sw.js:20-135` | Platform limit the code never addressed | Inferred from reading. WebKit and Apple state that Home Screen web app notifications are delivered through Push API + Notifications API + service worker (sources below). |
| A5 | The chime cannot sound while the page is suspended, and may not sound on return. The `AudioContext` is created on mount, outside a user gesture (`src/hooks/useAudioChime.ts:131-136`), unlocked once when the break starts (`HeroSection.tsx:65`, `useAudioChime.ts:139-150`), and resumed later from a timer callback, not a gesture (`useAudioChime.ts:166-175`). After a lock/unlock cycle iOS may leave the context suspended or interrupted. | `src/hooks/useAudioChime.ts:81-97`, `:166-188` | Platform limit, made worse by code | Inferred; the iOS audio-interruption behaviour was not verified against a primary source or a device. |
| A6 | Permission is requested in a narrow window: only on the first break start of a page lifetime, only if the permission state is `default`, and fire-and-forget (`HeroSection.tsx:68-71`). Outside a Home Screen web app `Notification` is undefined, so `isSupported` is `false` and the whole path is skipped silently (`useNotifications.ts:80`, `:129`). There is no UI signal that alerts are off. | `src/components/hero/HeroSection.tsx:64-74`, `src/hooks/useNotifications.ts:99-129` | Code | Inferred from reading. |
| A7 | On desktop, where the constructor works, the notification closes itself after 5 seconds (`useNotifications.ts:138`), so a break end that lands while the user is away from the screen leaves no lasting trace. | `src/hooks/useNotifications.ts:138` | Code | Inferred from reading. Minor for the iPhone case. |

**Net:** on an iPhone with the phone locked, A1, A3 and A4 each independently guarantee silence; A2 makes it permanent if the page is evicted. The code cannot be patched into working: the alert has to be scheduled and delivered outside the page.

## Failure 2: long sessions forgotten, or the wrong time worked

| # | Cause | Where | Kind | Evidence |
|---|---|---|---|---|
| B1 | **Finished sessions are held only in memory until the break flow ends.** `endSession` clears the persisted active session (`useTimer.ts:267`) and keeps the completed session in React state as `pendingSession` (`:258-264`). It is written to history only by `startNewSession` (`:337-340`) or `reset` (`:372-381`). Any eviction, reload or History/Settings tap while on the results, break or break-complete screen drops the session silently. A long session implies a long break (focus ÷ 5; a 2 h session gets 24 min), which is exactly when the phone gets locked and the page evicted. | `src/hooks/useTimer.ts:248-281`, `:335-404` | Code | **Confirmed by execution** (P2, P2b): a 120 min session ended and put on break, then remounted 10 min later: state `stopped`, no recovery, `flowtime_history` absent. Same for a 90 min session remounted on the results screen. |
| B2 | **A running session older than five minutes can never be resumed after a reload.** "Stale" is computed as `now - startTime >= 5 min` (`useTimer.ts:152-154`, threshold `src/lib/constants.ts:62`). The spec intended "tab closed > 5 minutes ago" (`project-spec.md:81-83`), but `ActiveSession` stores no last-seen time (`src/types/index.ts:13-19`). The stale modal offers only End or Discard (`src/components/recovery/SessionRecoveryModal.tsx:74-110`); Resume exists only in the fresh branch (`:111-147`). So any long session interrupted for even a second (page eviction, or opening History and coming back) is forced to end. | `src/hooks/useTimer.ts:149-165` | Code (spec mismatch) | **Confirmed by execution** (P3): a session ticking normally for 40 min, unmounted and remounted with 0 s gap, came back `isStale: true`. |
| B3 | **The recovered duration is wall-clock from start to reopen, frozen at mount.** `endRecoveredSession` uses `recoveryInfo.elapsedSeconds`, computed once when the page mounted (`useTimer.ts:450`, computed at `:152`). All time away is counted as work, and time spent reading the modal is not. The app cannot tell "worked on, app evicted" from "stopped working, forgot the app". | `src/hooks/useTimer.ts:447-483` | Code design; the gap itself is a platform limit (nothing runs while the app is gone) | **Confirmed by execution** (P4): app seen for 30 min, reopened 3 h later, End tapped 2 min after that: recorded 210 min (neither the 30 min the app saw nor the 212 min at the tap). |
| B4 | **Ending a session records the last rendered tick, not `now - startTime`.** `endSession` uses the `elapsedSeconds` React state (`useTimer.ts:249`). After a suspension, that value is stale until the interval next fires. | `src/hooks/useTimer.ts:248-249` | Code | **Mechanism confirmed by execution** (P5): 10 min of ticks, then 50 min with no tick, then `endSession`: recorded 10 min, true 60 min. Real-world impact is probably small, because a resumed page usually ticks within a second, before the user can tap Stop; not measured on a device. |
| B5 | The focus timer itself is timestamp-based and correct while the page survives: each tick recomputes from the stored start time (`useTimer.ts:120-124`, `:173-189`), and `resumeSession` does the same (`:425-440`). So the code's "timestamp-based timing" claim holds for the display; the failures are in what is persisted and how interruptions are interpreted. | `src/hooks/useTimer.ts:120-189` | — | Read; covered by the existing suite (189 tests pass). |
| B6 | Storage writes and reads swallow errors (`src/lib/storage.ts:17-23`, `:29-33`), and the app never requests persistent storage (`navigator.storage.persist` is not called anywhere in `src/`). WebKit says Home Screen web apps are exempt from ITP's 7-day cap, but best-effort storage can still be evicted under storage pressure. | `src/lib/storage.ts:14-44` | Platform limit (low likelihood) | Inferred; not observed. |

**About "resuming from where it cut off".** No code path in the current focus timer resumes the *display* from the moment it was cut off: on return it recomputes from the start time (B5). The behaviours that would look like this are B2 to B4: after a reload the user cannot continue, the recorded time is either all wall-clock time or the last rendered tick, and finished sessions vanish (B1). Whether the owner saw an older build with different behaviour, or the iOS app-switcher snapshot briefly showing the old time, was not checked.

## Platform limits, separated from code

- **Pages do not run in the background on iOS.** MDN: "web pages on mobile devices almost never 'run in the background'" (Notification constructor page). The W3C Page Visibility spec lists the lock screen as a cause of `hidden`. No Apple or WebKit page states the exact iOS suspension and eviction rules; the sibling platform ticket covers this.
- **Notifications on iPhone require a Home Screen web app and a service worker.** WebKit, iOS 16.4: Web Push for Home Screen web apps works through "Push API, Notifications API, and Service Workers all working together", and the permission request must be "in response to direct user interaction". Apple's guide adds that every push must show a notification immediately or Safari revokes permission. MDN compat data: on Safari iOS the `Notification` constructor is a partial implementation, and a notification can only be sent from a service worker.
- **Web Push needs a server.** Apple's guide: the server holds the subscription and VAPID keys and sends to `*.push.apple.com`. A client-only app cannot schedule a future alert on iOS.
- **Storage.** Home Screen web apps are exempt from ITP's 7-day cap (WebKit Tracking Prevention). Since iOS 17, origins are evicted least-recently-used under overall-quota or storage pressure unless persistent; WebKit grants `persist()` using heuristics such as running as a Home Screen web app.

## Design rules for the rebuild

1. **Schedule the break-end alert outside the page, at the moment the break starts.** On iPhone that means Web Push from a server, delivered by a service-worker `push` handler calling `showNotification`. Never rely on an in-page timer for the alert. (A1, A2, A4)
2. **Show notifications only through `ServiceWorkerRegistration.showNotification()`**; never the `Notification` constructor. (A3)
3. **Ask for notification permission deliberately, from an explicit tap, in the installed app**, and show clearly in the UI when alerts are off or unsupported (for example in a Safari tab). (A6)
4. **Treat in-app sound as a foreground extra, never the alert.** (A5)
5. **Persist every phase as timestamps, not just the running focus session.** Focus start, focus end, break start and planned break end are all durable facts; screens are derived from them on every load. Never hold a completed session only in memory. (A2, B1)
6. **Derive every duration from stored timestamps at the moment of the action** (`now - start` when Stop is tapped), never from rendered state. (B4)
7. **Record when the app was last seen, and treat an unobserved gap as a question, not as work.** A long session interrupted briefly must stay resumable; a long gap must be confirmed by the user rather than silently counted or dropped. (B2, B3)
8. **Write history at focus end, not after the break.** The break can be attached later. (B1)
9. **Request persistent storage, and keep authoritative history off the device** once sync exists. (B6)
10. **Test interruption, not just ticking.** The existing tests mock a live page; the rebuild needs tests that suspend (move the clock with no timers firing), evict (unmount and remount) and navigate mid-phase, plus a real-device check with the phone locked. (all)

## New sharp question

**What counts as "true time worked" when the app was not observed?** The client cannot know whether the user kept working while the phone was locked for three hours. The rebuild must choose a policy: count wall-clock time, cap it, ask on return, or rely on an explicit Stop from another device. This belongs to the session-reliability or product-scope decision, not to platform research.

## Method and evidence

- Read every file named in the ticket plus `src/app/page.tsx`, `src/components/layout/Header.tsx`, `src/hooks/useServiceWorker.ts`, `src/types/index.ts`, `src/lib/constants.ts`, `project-spec.md` and the git history of the timer files.
- `npm install` then `npm run test:run`: 9 files, 189 tests, all passing on `origin/main`.
- Throwaway Vitest probes (P1 to P5, not committed) drove `useTimer` with fake timers and an in-memory `localStorage`. "Suspension" was simulated by moving the system clock without running timer callbacks; "eviction" or navigation by unmounting and remounting the hook. All six probe tests passed with the outputs quoted above.

### Sources

- WebKit, [Web Push for Web Apps on iOS and iPadOS](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/) (2023-02-16).
- Apple Developer, [Sending web push notifications in web apps and browsers](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers).
- MDN, [Notification() constructor](https://developer.mozilla.org/en-US/docs/Web/API/Notification/Notification) (page last modified 2026-10-11; read 2026-12-03).
- MDN browser-compat-data, [`api/Notification.json`](https://github.com/mdn/browser-compat-data/blob/main/api/Notification.json), `safari_ios` entries for `Notification`, `Notification()` and `requestPermission` (read from `main` on 2026-12-03).
- W3C, [Page Visibility](https://w3c.github.io/page-visibility/).
- WebKit, [Tracking Prevention in WebKit](https://webkit.org/tracking-prevention/) (Home Screen web app exemption from the 7-day cap).
- WebKit, [Updates to Storage Policy](https://webkit.org/blog/14403/updates-to-storage-policy/) (2023-08-10).

## Not covered or not verified

- **No real-device reproduction.** Nothing was run on an iPhone. Every iOS behaviour (suspension on lock, page eviction timing, `new Notification()` doing nothing in a Home Screen web app, AudioContext state after lock/unlock) comes from documentation or compat data, not observation.
- **iOS background suspension and eviction rules** are not stated in any Apple or WebKit primary source found; the claim rests on MDN's general statement and the W3C spec. The sibling platform ticket owns this.
- **Exact current behaviour of `new Notification()` in an iOS 26-era Home Screen web app** (silently ignored versus throws) was not confirmed; the compat data says only that notifications must come from a service worker.
- **The deployed build** the owner used was not compared with `origin/main`. If production ran an older commit, some details (for example, the recovery modal) may have differed.
- **The "resumes from where it cut off" symptom** was not reproduced by any code path; the explanation above is a best mapping, not a confirmed match.
- **AudioContext interruption on iOS** (A5) was not checked against a primary source.
- **Probe P5's real-world impact** (stale tick on Stop) was not measured.
- **Desktop behaviour** (MacBook browser tab or installed app) was not analysed beyond A7.
- **Free-tier cost of a push server** is out of scope here and belongs to the platform and stack tickets.
