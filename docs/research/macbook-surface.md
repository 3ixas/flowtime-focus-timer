# How Flowtime lives on the MacBook

Research for [#15](https://github.com/3ixas/flowtime-focus-timer/issues/15), part of the [clean-slate rebuild map](https://github.com/3ixas/flowtime-focus-timer/issues/2). Checked on 2026-12-04 against Apple Support, WebKit release notes up to Safari 27.2 and Safari Technology Preview 257, WebKit source on `main`, and Supabase documentation. Terms as in `GLOSSARY.md` (Focus, Break, Session).

Settled elsewhere and not reopened here: Mac alerts come only through the Safari web app in the Dock, always with sound ([#10](https://github.com/3ixas/flowtime-focus-timer/issues/10)); the live Session uses Supabase Realtime while the app is open plus a fresh fetch on foreground ([#11](https://github.com/3ixas/flowtime-focus-timer/issues/11)); the app is one client-rendered Next.js app with no native shell ([#12](https://github.com/3ixas/flowtime-focus-timer/issues/12)).

## Answer

**Use the Safari web app in the Dock as the one Mac surface, and keep the running Session in view by making the app usable as a small ordinary window, not by floating it.** No shipping Safari route can keep web content above other windows. Document Picture-in-Picture is missing from Safari 27.2. WebKit landed an experimental Mac version on 16 November 2026, but whether it ships is unknown. Classic video Picture-in-Picture can float a canvas drawing of the timer, but it is a view-only hack. It probably freezes when its window is hidden, so it is not worth building.

A small window works because of how WebKit throttles timers. A window that is visible on screen runs at full speed, even when another app has focus. Only a window that is minimised or completely covered counts as hidden. So a small Flowtime window kept beside your work ticks every second and keeps Realtime live. A hidden one slows down, and Flowtime must catch up when it is shown again.

What Visual direction should design for:

1. **A compact "glance" layout** that the full app switches to when its window is small. It shows the phase (Focus or Break), the time (elapsed Focus, or Break remaining with its end time) and one primary action. It must fit macOS's minimum web app window of about 336 × 186 points.
2. **The normal app at any desktop size**, with no browser toolbar (`display: standalone`), so all navigation lives in the app.
3. **The same compact layout as a floating window where Document Picture-in-Picture exists** (Chrome and Firefox today, perhaps Safari later). Feature-detect it and offer a "Float" control. This is progressive enhancement with no separate design.

Confidence: high on what Safari supports and on how WebKit throttles hidden pages (Apple and WebKit primary sources, plus WebKit source code). Medium on how the Dock app behaves in detail: window size on relaunch, the effect of throttling on a Realtime connection, and video Picture-in-Picture while hidden. Those rest on secondary sources or on inference from the source code, and nothing was tested on this Mac (see the last section).

## The surfaces compared

| | Safari tab | Safari Dock web app | Document Picture-in-Picture | Video Picture-in-Picture (canvas drawing) | Small ordinary window | Menu bar |
|---|---|---|---|---|---|---|
| Push with app closed | Yes in Safari, but not supported by #10 | **Yes** (#10's chosen route) | n/a (needs an opener) | n/a | Same as the Dock app | No web route |
| Stays above other windows | No | No | **Yes**, but not in shipping Safari | Yes (snaps to corners) | No | No web route |
| Keyboard shortcuts | In-page only, when focused; Safari's own shortcuts take priority | In-page when focused, plus manifest `shortcuts` in the File and Dock menus | Its own focused window | None (view-only) | In-page when focused | n/a |
| Shows a Session started on the iPhone | Yes while visible; throttled when hidden | Yes while visible; throttled when hidden | Yes while open | Inferred to freeze while the opener is hidden | **Yes; full speed while any part is on screen** | n/a |
| Verdict | Works, no alerts | **Primary** | Progressive enhancement | Don't build | **The way to stay visible** | Not available |

## Findings by surface

### Safari Dock web app (recommended)

- **What it is.** Since macOS Sonoma 14, Safari's File → Add to Dock saves any page as an app in `~/Applications` with its own Dock icon, window and menu bar. It shares no cookies, website data or settings with Safari, apart from a one-time copy of cookies when it is added ([Apple Support 104996](https://support.apple.com/en-us/104996); [WWDC23 What's new in web apps](https://developer.apple.com/videos/play/wwdc2023/10120/)). Verified. On this Mac, an existing Dock app is a template bundle (`com.apple.Safari.WebApp.<UUID>`) that carries the site's manifest in its `Info.plist` (checked on macOS 26.5.2).
- **Opens at login.** "You can even add it as a login item so that it opens automatically when you log in" ([Apple Support 104996](https://support.apple.com/en-us/104996)). Verified. This is a user setting (System Settings → General → Login Items, or the Dock's Options menu), not something the app can set. Onboarding can suggest it.
- **Push with the app closed.** Safari on macOS delivers Web Push "even if Safari is not currently running" ([WWDC22 Meet Web Push for Safari](https://developer.apple.com/videos/play/wwdc2022/10098/)). Dock web apps support Web Push and badging, and show notifications under the web app's own icon, "giving you a way to reach your users even when they're not actively using your web app" ([WWDC23](https://developer.apple.com/videos/play/wwdc2023/10120/); [WebKit: Safari 17.0](https://webkit.org/blog/14445/webkit-features-in-safari-17-0/)). Verified as documented. #10 already plans the Mac test alert as the device check.
- **Window.** `display: standalone` removes the toolbar entirely; other modes show Back, Forward and Share ([WWDC23](https://developer.apple.com/videos/play/wwdc2023/10120/)). Verified. There is no manifest control over window size. A hands-on write-up on macOS 26.6.2 reports a minimum window of 336 × 186 CSS px, and says size and position were **not** restored after quitting and relaunching ([joe-bell/skills, macOS Add to Dock reference](https://github.com/joe-bell/skills/blob/main/skills/apple-web-app/references/macos-add-to-dock.md)). Secondary source, not verified here. If it holds, a glance-sized window has to be resized by hand after each launch (see "a sized mini window" below).
- **Title bar colour** is captured once at Add to Dock from the page's `<body>` background, and changing it later needs a remove and re-add (same secondary source, macOS 26.6.2). This is a design note: give `<body>` the intended background from the first deploy.
- **Menu-bar commands.** The manifest `shortcuts` member adds commands to the web app's File menu and Dock menu. Each one opens a URL inside the app. Users can bind keys to them in System Settings → Keyboard → Keyboard Shortcuts → App Shortcuts, and macOS assigns none by default ([Safari 17.4 release notes](https://developer.apple.com/documentation/safari-release-notes/safari-17_4-release-notes); [WebKit: Safari 17.4](https://webkit.org/blog/15063/webkit-features-in-safari-17-4/)). Verified. App Shortcuts work only while the app is frontmost, so this is not a global hotkey. Not verified: whether the Dock menu shows these items while the app is not running.
- **Nothing new for Mac web apps in Safari 26 or 27.** Safari 26.0 extended "any site becomes a web app" to iOS ([WebKit: Safari 26.0](https://webkit.org/blog/17333/webkit-features-in-safari-26-0/)). A keyword scan of the Safari 27 release notes found no Mac web app changes ([Safari 27 release notes](https://developer.apple.com/documentation/safari-release-notes/safari-27-release-notes)).

### Keeping it visible: Document Picture-in-Picture

- **Not in shipping Safari.** MDN's compatibility data lists `documentPictureInPicture` as unsupported in Safari. It is in Chrome and Edge 116 and in Firefox 151 desktop ([MDN](https://developer.mozilla.org/en-US/docs/Web/API/Document_Picture-in-Picture_API)). Can I Use lists Safari 27.2 and 27.3/TP as not supported ([caniuse](https://caniuse.com/wf-document-picture-in-picture)). Verified.
- **WebKit's position is unresolved.** On 2026-04-23 Anne van Kesteren proposed resolving the position as **oppose**. He cited the lack of an iOS primitive and the risk of user-hostile always-on-top windows, and suggested Media Session extensions instead. The issue is still open, carries concern labels and has no position label ([WebKit standards-positions #41](https://github.com/WebKit/standards-positions/issues/41)). Verified.
- **But an experimental Mac implementation landed.** Jer Noble's "[Mac] Add experimental support for Document Picture-in-Picture" was committed as 326891@main on 2026-11-16 ([WebKit bug 330806](https://bugs.webkit.org/show_bug.cgi?id=330806)). The window is a HUD-style panel with a close button only, shows its origin in the title bar, snaps to the nearest corner and is limited to half the screen's width or height ([WebKit PR 80339](https://github.com/WebKit/WebKit/pull/80339)). Verified. Safari Technology Preview 257 covers changes only up to 326096@main, so the commit is not in any released build yet ([STP 257](https://webkit.org/blog/18652/release-notes-for-safari-technology-preview-257/)). That it is off by default ("experimental") is an inference from the title. Whether it would also work inside a Dock web app is unknown.
- **What this means.** Don't plan on it, but make it free to adopt: if the glance layout is a self-contained component, opening it with `documentPictureInPicture.requestWindow()` is a small addition. Chrome users get it today, within #10's "whatever works, untested" policy.

### Keeping it visible: video Picture-in-Picture with a canvas drawing

- **Possible in Safari.** You draw the timer to a `<canvas>`, feed `canvas.captureStream()` into a muted `<video>` and call `requestPictureInPicture()` from a click. This is the standard trick ([W3C Picture-in-Picture explainer](https://github.com/w3c/picture-in-picture/blob/main/explainer.md)). Safari on macOS has system PiP that "floats on top of everything else", can be dragged to any corner and stays put across Spaces ([Apple Support: Play web videos in Safari on Mac](https://support.apple.com/guide/safari/play-web-videos-ibrw27291639/mac)). Verified. PiP of a stream set as the video's `srcObject` was broken on macOS Sonoma and reported working in Safari 18 on Sequoia ([WebKit bug 262479](https://bugs.webkit.org/show_bug.cgi?id=262479)). Secondary (a bug reporter's comment).
- **Why not build it.** It is view-only: no Start or End buttons, only media controls. It snaps to corners. Most importantly, it is drawn by the page's own timers. When the opener's window is hidden, WebKit throttles those timers (next section). Paul Kinlan's demo notes that the video route "stops while the tab is hidden" ([html-in-canvas.page/pip](https://html-in-canvas.page/pip/)). For Safari this is inferred from WebKit's throttling code and was not tested. A floating timer that freezes exactly when you have switched away defeats its purpose.

### The Safari tab

It works like any page. Web Push reaches Safari even when it is closed, but #10 deliberately supports alerts only in the Dock app. In-page shortcuts work only while the tab is focused. A hidden tab is throttled like a hidden Dock window. One cheap gain applies to both: put the running time in `document.title` (for example "Break · ends 14:32"). The tab shows it in Safari, and the Window menu and Mission Control may show it for the Dock app (not verified). It updates more slowly while hidden.

### Menu bar and Dock badge

- **Menu bar:** no web API can place an item in the macOS menu bar. Every menu-bar timer needs a native app, which the map rules out for this phase.
- **Dock badge:** the Badging API works in Dock web apps and comes with notification permission ([WWDC23](https://developer.apple.com/videos/play/wwdc2023/10120/)). It could show a number such as Break minutes left in the always-visible Dock. #10 decided "no icon badge", so this is noted, not proposed.

## Shortcuts

- **In-page shortcuts** (kept by #8) fire only while a Flowtime window has keyboard focus. That is a web platform limit, so no surface gives a global hotkey.
- **Conflicts:** in both the tab and the Dock app, the app's menu commands (⌘W, ⌘Q, ⌘H, ⌘M and in the tab ⌘T, ⌘L and the rest) are handled by Safari first. Apple does not document which combinations a page can override, so this is not verified. Practical rule: use single keys without ⌘ (for example Space to start or end, B for Break) and ignore them while a text field (intention, note) has focus.
- **Dock and File menu commands** via manifest `shortcuts` give "Start Focus" or "End Focus" from the Dock without switching to the app. Each opens a URL, so the build must make such URLs idempotent (no double start on reload) and safe if the action is stale.

## The live Session on a Mac that is not looking

- **WebKit's rule, from source.** On macOS a page counts as not visible when its window is minimised, hidden, or fully covered by other windows (occlusion detection; `PageClientImpl::isViewVisible` in [PageClientImplMac.mm](https://github.com/WebKit/WebKit/blob/main/Source/WebKit/UIProcess/mac/PageClientImplMac.mm)). A visible but unfocused window counts as visible.
- **Timers while hidden.** Timers in a hidden page are aligned to 1 s (`hiddenPageAlignmentInterval`). If the page is also silent and idle and the auto-increase setting is on, the alignment grows with the time spent hidden. The cap is 20 s per counted hidden page ("one timer fire per 100x [200 ms]"), so it rises with the number of hidden pages (`Page::updateTimerThrottlingState`, `Page::updateDOMTimerAlignmentInterval` in [Page.cpp](https://github.com/WebKit/WebKit/blob/main/Source/WebCore/page/Page.cpp); `WebProcessPool::updateHiddenPageThrottlingAutoIncreaseLimit` in [WebProcessPool.cpp](https://github.com/WebKit/WebKit/blob/main/Source/WebKit/UIProcess/WebProcessPool.cpp); constants in [DOMTimer.h](https://github.com/WebKit/WebKit/blob/main/Source/WebCore/page/DOMTimer.h)). Verified in source. Not verified: whether Safari's Dock app host turns the auto-increase setting on (Safari's own settings are not public). macOS App Nap can throttle a whole WebKit process on top of this ([WebKit bug 185575, Chris Dumez](https://bugs.webkit.org/show_bug.cgi?id=185575)).
- **Effect on the timer:** none, if the display is computed from stored timestamps (already required by [#9](https://github.com/3ixas/flowtime-focus-timer/issues/9)). A hidden window simply repaints the correct time when shown.
- **Effect on Realtime:** Supabase's client sends a heartbeat every 25 s from a page timer. Supabase documents that background throttling can make the connection drop silently, with no error. It recommends `realtime: { worker: true }` (heartbeat from a Web Worker) plus a `heartbeatCallback` that reconnects on `disconnected` ([Supabase: silent disconnections in backgrounded applications](https://supabase.com/kb/troubleshooting/realtime-handling-silent-disconnections-in-backgrounded-applications-592794); [heartbeats](https://supabase.com/kb/troubleshooting/realtime-heartbeat-messages); [`RealtimeClient.ts`](https://cdn.jsdelivr.net/npm/@supabase/realtime-js@2.111.0/src/RealtimeClient.ts)). Verified as documented. Not verified: that a worker escapes WebKit's throttling and App Nap. An open bug reports worker-mode clients wrongly closing a healthy connection after a reconnect ([supabase-js #2625](https://github.com/supabase/supabase-js/issues/2625)). Messages sent while disconnected are not queued ([SupaHost KB](https://supahost.app/kb/realtime-background-disconnects), secondary).
- **So "foreground" on the Mac must mean more than launch.** Refetch the Session and reconnect Realtime on `visibilitychange` to visible and on window `focus`, as well as on launch and after wake from sleep. The under-2-second target from #11 then holds for any Flowtime window you can see. A hidden window catches up the moment it is shown.

## A sized mini window (option for the build to check)

A Dock app can open a second window: `window.open()` opened a new Dock app window on macOS 26.6.2 (joe-bell reference, secondary). A "Mini timer" command could open the glance route with `window.open('/glance', 'glance', 'popup,width=360,height=200')`. That gives a correctly sized small window without asking anyone to resize, and works around the size not being restored. Not verified: whether Safari honours the `width`/`height` features in a Dock app. It is still not always on top.

## Not covered or not verified

- **No hands-on check was run.** Driving Safari's Add to Dock and Picture-in-Picture on this Mac needs UI scripting, which stopped at a macOS Automation permission prompt. This Mac runs macOS 26.5.2 with Safari 26.5.2, not the current 27.x. The following were not tested:
  - Dock app window size and position after relaunch.
  - Whether `window.open` popup sizes are honoured.
  - Whether Realtime survives a hidden Dock window, with and without `worker: true`.
  - Whether a canvas-to-video PiP freezes when its window is hidden.
  - Whether Stage Manager's side strip counts as hidden.
  - Whether manifest shortcuts appear in the Dock menu of a closed app.

  These belong with the build's device checks (Quality gates on the map), next to #10's Mac test alert.
- **Whether WebKit's experimental Document PiP ships, when, and whether it works in Dock web apps.** Re-check the Safari Technology Preview release after 257 and the standards-position issue before the build.
- **Whether the Safari Dock host enables auto-increasing timer throttling.** The cap above comes from WebKit source. Safari's own settings are not public.
- **Which ⌘ shortcuts a page can intercept in Safari or a Dock app.** Undocumented.
- **Safari 27.1 and 27.2 release notes** were scanned by keyword only.
- **Media Session API** as a route to "Now Playing" in Control Center was not explored. It needs audible media playing, which conflicts with a silent timer.
- **Chrome and other browsers' installed apps** (Chrome supports Document PiP and its own app windows) were out of scope under #10's policy.
