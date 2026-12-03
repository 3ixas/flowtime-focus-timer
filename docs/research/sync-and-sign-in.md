# Sync and sign-in options for iPhone and MacBook

Research for [#6](https://github.com/3ixas/flowtime-focus-timer/issues/6), part of the [clean-slate rebuild map](https://github.com/3ixas/flowtime-focus-timer/issues/2). Checked against vendor and Apple/WebKit sources on 2026-12-03.

## Answer

**Sync:** use Supabase (Postgres, Auth, Realtime) behind a small local-first layer you write yourself: IndexedDB is the source of truth on each device, every record gets a client-generated ID, and an outbox pushes changes with idempotent upserts when online. Flowtime's data is tiny and mostly append-only (a finished session never changes), so a general sync engine buys little and costs a second service, a second free tier and a Safari storage risk. The same protocol works from a Swift app with `supabase-swift`. Firestore is the strong runner-up if you would rather not write any sync code; PowerSync is the upgrade path if hand-rolled sync outgrows itself.

**Sign-in:** passkeys as the everyday sign-in, with a six-digit email code to create the account and to recover it. Never magic links. Passkeys live in iCloud Keychain, so one passkey works in the iPhone Home Screen app, Safari, the Mac Dock app and a future native app on the same domain, which sidesteps the separate-storage problem entirely.

Confidence: high on the iOS platform facts (WebKit and Apple primary sources); high on free-tier figures as published today; medium on the ranking, which rests on judgement about Flowtime's data shape and on Supabase passkeys still being beta.

## Constraints used to rank

1. Works offline and survives iOS suspending or killing the app: local data must be the source of truth, not a cache of the server.
2. Shared history across iPhone and MacBook; a live running session on both is a stretch.
3. Sign-in must complete inside a Home Screen web app.
4. Free tier holds for one daily user, with no surprise pause or paid gate.
5. Reusable from a native iOS app later.
6. Defensible as portfolio architecture; maintained, with a credible future.

## iOS and macOS facts that shape every option

- **Home Screen web apps have their own storage, separate from Safari, by design.** WebKit: "Home Screen apps are created as isolated entities without shared state with the browser" ([WebKit bug 181849](https://bugs.webkit.org/show_bug.cgi?id=181849)). WWDC23: Home Screen web apps have "separate cookies and storage from the browser" ([What's new in web apps](https://developer.apple.com/videos/play/wwdc2023/10120/)).
- **Only cookies are copied, once, when the app is added.** Since iOS/iPadOS 17.2, adding to the Home Screen copies Safari's cookies, "including the information about login state"; "No other kind of local storage is copied over", and nothing is shared afterwards ([WebKit Features in Safari 17.2](https://webkit.org/blog/14787/webkit-features-in-safari-17-2/), as quoted by the secondary [OpenPWA reference](https://openpwa.net/reference/storage/home-screen-storage-isolation/); the Web Apps section of the primary post was not reached in the fetch). The Mac Dock app behaves the same way ([Apple Support: Use Safari web apps on Mac](https://support.apple.com/en-us/104996); [WebKit Safari 17 beta](https://webkit.org/blog/14205/news-from-wwdc23-webkit-features-in-safari-17-beta/)). A token kept in localStorage or IndexedDB does not carry over: the user signs in again inside the installed app.
- **Each install is its own container.** Two Home Screen copies of the same site do not see each other's data (OpenPWA device test, secondary). Since iOS 26, any site added to the Home Screen opens as a web app by default unless the user turns "Open as Web App" off (Safari 26.0 notes, quoted by [progressivewebapps.com](https://progressivewebapps.com/platforms/ios-safari/), secondary).
- **Home Screen app storage is exempt from the 7-day deletion.** "The first-party domain of home screen web applications is exempt from ITP's 7-day cap on all script-writeable storage" ([WebKit Tracking Prevention](https://webkit.org/tracking-prevention/), verified). One exception: cookies written by JavaScript are still capped at 7 days' expiry everywhere; server-set `HttpOnly` cookies are not (John Wilander, [WebKit bug 237350](https://bugs.webkit.org/show_bug.cgi?id=237350)). Keep any session token in IndexedDB/localStorage or an `HttpOnly` cookie, never a JS-set cookie.
- **Storage can still be evicted under disk pressure** unless the origin asks for persistence with `navigator.storage.persist()` (Safari 17+; [WebKit: Updates to Storage Policy](https://webkit.org/blog/14403/updates-to-storage-policy/)). Standalone apps get the same quota as Safari. Unsynced local data is therefore at small but real risk: sync promptly and request persistence.
- **Magic links break sign-in.** Apple: "Since links from email will open in the default browser, this will not automatically sign users in to the web app that they already have. You may want to provide an alternative one-time code … consider adopting passkeys" ([WWDC23 What's new in web apps](https://developer.apple.com/videos/play/wwdc2023/10120/)).
- **OAuth redirects are fragile.** Out-of-scope links in an iOS Home Screen app open in Safari View Controller; on the Mac, third-party OAuth stays in the web app "through heuristics", and Apple recommends `window.open` to guarantee it. Apple has published no equivalent guarantee for iOS (same WWDC23 session).
- **Passkeys work in Home Screen web apps** and are stored in iCloud Keychain, so a passkey made in Safari works in the installed app and on the Mac (WebAuthn in Home Screen apps since iOS 13 per [progressivewebapps.com](https://progressivewebapps.com/capabilities/authentication/), secondary; iCloud Keychain storage per [Apple: Supporting passkeys](https://developer.apple.com/documentation/authenticationservices/supporting-passkeys)). A native app uses the same passkeys through the Associated Domains `webcredentials` entitlement, which needs the paid Apple Developer Program ([Apple: Supporting passkeys](https://developer.apple.com/documentation/authenticationservices/supporting-passkeys); [Apple: supported capabilities](https://developer.apple.com/help/account/reference/supported-capabilities-ios/)).

## Sync: ranked shortlist

### 1. Supabase with a hand-written local-first layer (recommended)

- **How it would work:** IndexedDB holds sessions, breaks, settings. Each record has a client UUID and `updated_at`. Writes go to IndexedDB and an outbox; when online, the outbox upserts to Postgres (idempotent, so a replay after iOS kills the app is harmless) and a pull fetches rows changed since a cursor. Settings resolve last-write-wins; finished sessions are immutable. Row Level Security limits each row to its owner. For the stretch goal, the running session is one row broadcast over Supabase Realtime.
- **Free tier** ([pricing](https://supabase.com/pricing), [billing](https://supabase.com/docs/guides/platform/billing-on-supabase)): 500 MB database, 50,000 MAU, 5 GB egress, 2 million Realtime messages and 200 peak Realtime connections a month, 2 active projects. **Paused after a week of low activity**; data and settings are kept and the project is restored from the dashboard. Requests from the app count as activity ([pause FAQ](https://supabase.com/kb/faqs/platform/free-project-pausing)). Daily use keeps it awake; a holiday could pause it, and because the client is local-first the app keeps working and syncs after restore.
- **Auth:** email OTP codes (switch the email template to `{{ .Token }}`; Swift `verifyOTP` exists) ([passwordless email](https://supabase.com/docs/guides/auth/auth-email-passwordless)). Passkeys in **beta, experimental opt-in**, since June 2026, JS v2.105.0+ and `supabase-swift` v2.48.0+; a passkey can only be registered by an already-confirmed user, so OTP creates the account first ([passkeys guide](https://supabase.com/docs/guides/auth/passkeys), [changelog](https://supabase.com/changelog/46689-developer-update-june-2026)). The built-in email sender is limited to **2 emails per hour**; set up custom SMTP before relying on OTP ([rate limits](https://supabase.com/docs/guides/auth/rate-limits), verified).
- **Native iOS:** `supabase-swift` covers Auth (OTP, passkeys) and PostgREST; a Swift app keeps its own local store (SwiftData/GRDB) and speaks the same outbox protocol.
- **Portfolio case:** the sync design is small, explicit and explainable (idempotent outbox, cursor pull, LWW where it matters, immutable history), on standard Postgres with no lock-in.
- **Cost of the choice:** you write and test the sync layer (estimate a few hundred lines plus tests); conflict handling beyond LWW is on you.

### 2. Firebase: Cloud Firestore and Firebase Auth

- **Offline:** the most mature option. Web persistence is opt-in (`persistentLocalCache`, multi-tab manager) and supported on Safari; Apple platforms have it on by default; queued writes sync on reconnect, "last write wins" per document ([Access data offline](https://firebase.google.com/docs/firestore/manage-data/enable-offline)). No sync code to write.
- **Free tier (Spark)** ([pricing](https://firebase.google.com/pricing), [quotas](https://firebase.google.com/docs/firestore/quotas)): 1 GiB stored, 50,000 reads, 20,000 writes and 20,000 deletes a day, 10 GiB egress a month. No inactivity pause; going over a quota shuts that product off until the period resets ([pricing plans](https://firebase.google.com/docs/projects/billing/firebase-pricing-plans)).
- **Sign-in is the weak point:** no passkey sign-in in the documented methods ([Firebase Auth](https://firebase.google.com/docs/auth/)); a JS public-preview PR has been open since July 2026 ([firebase-js-sdk #10141](https://github.com/firebase/firebase-js-sdk/pull/10141)) and the iOS feature request is still open ([#11548](https://github.com/firebase/firebase-ios-sdk/issues/11548)). Its passwordless email method is a link, which is the broken pattern above; there is no built-in email code. Email/password works in-app; Google/Apple sign-in relies on popups or redirects.
- **Native iOS:** excellent; the Firebase Apple SDK with offline on by default is the most turnkey path.
- **Pick it if** you value zero sync code and no pause over passkeys and owning the design.

### 3. Supabase plus PowerSync

- **What it adds:** a real sync engine (Postgres → SQLite on each device, upload queue to your backend), with official JavaScript Web and Swift SDKs ([pricing](https://powersync.com/pricing), [supported platforms](https://docs.powersync.com/resources/supported-platforms)). The most native-ready sync engine on this list.
- **Free tier:** 2 GB synced and 500 MB hosted a month, 50 peak concurrent clients; **deactivated after inactivity**: the pricing page says 1 week in one place and 2 weeks in another. That is a second free service that can pause alongside Supabase.
- **Safari risk:** PowerSync's own docs warn that on Safari "the database can fail to open after a page reloads or navigates away, because of a known issue", and recommend `OPFSCoopSyncVFS` until it is fixed ([VFS docs](https://docs.powersync.com/client-sdks/reference/javascript-web-storage)). For an app iOS regularly kills and relaunches, that is a direct hit on constraint 1 until proven on a device.
- **Pick it if** the data model grows (tags, edits, multi-device editing of the same records) beyond what an outbox handles comfortably. It can be added to option 1 later.

### 4. Dexie Cloud

- **Fit:** the best web-only developer experience for offline-first: write to IndexedDB with Dexie and the add-on syncs over WebSocket; built-in **email OTP** sign-in with long-lived sessions and a non-exportable device key ([authentication](https://dexie.org/docs/cloud/authentication), [Dexie Cloud](https://dexie.org/cloud)).
- **Free tier:** 3 production users, 100 MB (25 MB object storage), 10 connections, 50 syncs per 5 minutes per user; unknown users get a 30-active-day evaluation and stop syncing until upgraded to a production seat ([pricing](https://dexie.org/pricing)). Fine for one person if you assign yourself a seat.
- **Native iOS:** no Swift SDK; a native app would talk to its REST API or migrate. Small vendor.

### 5. Convex

- Realtime, a Swift client ([Swift docs](https://docs.convex.dev/client/swift/overview)) and Convex Auth v2 with username + passkey and magic links ([Convex Auth](https://docs.convex.dev/auth/convex-auth)). Free: 0.5 GB database, 1 million function calls a month ([pricing](https://www.convex.dev/pricing)).
- **Fails the offline constraint as shipped:** "Convex doesn't currently provide a full offline sync mechanism" ([Convex sync FAQ](https://www.convex.dev/sync)). You would build the same outbox as option 1, on a proprietary backend.

### Ruled out

| Option | Why |
|---|---|
| InstantDB Cloud | Team joined OpenAI on 2026-08-22; new signups closed; all cloud apps shut down 2027-08-31 ([announcement](https://www.instantdb.com/essays/instant_team_joins_openai); date from [HN thread](https://news.ycombinator.com/item?id=49396888)). Self-hosting only. |
| Triplit | Founder joined Supabase in October 2025; "Our focus isn't to directly integrate Triplit into our platform" ([Supabase blog](https://supabase.com/blog/triplit-joins-supabase)). |
| Replicache | Maintenance mode, no new features; users told to migrate to Zero ([replicache.dev](https://replicache.dev/)). |
| Zero (Rocicorp) | Stable since 1.0 in June 2026 ([release notes](https://zero.rocicorp.dev/docs/release-notes/1.0)), but needs Postgres plus a `zero-cache` server you host, and has no Swift client. Heavy for one user. |
| Jazz | Redesigned on 2026-12-01 as a self-hosted toolkit ([blog](https://jazz.tools/blog/the-data-layer-you-own)); no Swift client; the new version is days old. Its device accounts with passkey or recovery-phrase backup are the closest thing to a ready-made pairing flow ([docs](https://jazz.tools/docs/setup/auth/device-accounts)). |
| CloudKit JS | The strongest native story (private iCloud database, sign-in with Apple Account) but needs the paid Apple Developer Program from day one ([Enabling CloudKit](https://developer.apple.com/documentation/cloudkit/enabling-cloudkit-in-your-app.md)), has no offline layer on the web, and signs in through an Apple redirect whose behaviour inside a Home Screen app is untested. Its web services reference sits in Apple's documentation archive. Worth revisiting only if the native app becomes the main client. |

## Sign-in: ranked shortlist

1. **Passkey, with email code for account creation and recovery.** Stays on your origin, works in the Home Screen app, syncs to the Mac through iCloud Keychain, and carries over to a native app via `webcredentials` (paid Apple Developer Program needed then). Fixes the separate-storage problem: signing in again in a fresh container is one Face ID tap. Supabase support is beta; Convex Auth's is stable; Firebase has none yet. Pick the relying-party ID (the bare domain) once: changing it orphans every passkey ([Supabase passkeys guide](https://supabase.com/docs/guides/auth/passkeys)).
2. **Email one-time code alone.** Apple's own recommendation for web apps; the user types six digits without leaving the app, and `autocomplete="one-time-code"` helps. Needs reliable email delivery (custom SMTP on Supabase). Fine as the only method; slower than a passkey every time the app loses its session.
3. **Device pairing code.** The signed-in Mac shows a short code or QR; the phone enters it and receives a session. No vendor offers this as a primitive (Jazz's device-account key export is the nearest), so you would design the token exchange, expiry and rate limiting yourself. Interesting for a portfolio, but it still needs a first sign-in somewhere and adds security surface. Only worth it if you want no email at all.
4. **OAuth (Sign in with Apple or Google).** Works, but the redirect leaves your scope; the Mac keeps it in the web app by heuristic, iOS has no stated guarantee. Test on a device before relying on it.
5. **Avoid: magic links.** They open in Safari and sign in the wrong container (Apple, WWDC23).

## Live session on both devices (stretch)

Any of the top three can carry it: Supabase Realtime (within the free 2 million messages and 200 connections), Firestore snapshot listeners, or a PowerSync-synced row. The hard part is not transport but that iOS suspends the web app, so the phone sees the live state only when foregrounded; alerts while closed belong to the push research (#5).

## Sharp questions this raises

- **Paid Apple Developer Program for the native phase.** Native passkey sharing (`webcredentials`), Sign in with Apple on the web, and CloudKit all need it (about $99 a year). If the native app is certain, that cost is coming anyway and is worth deciding now.
- **Account required, or local-first with optional sign-in?** The app could work fully signed out on one device and offer sign-in only to turn on sync. That changes onboarding and how history merges when a second device joins.
- **Is a free-tier pause acceptable?** Supabase and PowerSync both pause idle free projects. A local-first client tolerates it, but the owner has to notice and restore.

## Not covered or not verified

- **No device testing.** Nothing here was run on an iPhone or Mac: passkey creation inside a Home Screen app, Supabase passkeys beta from a standalone app, PowerSync's Safari issue under iOS app kills, and OAuth behaviour on iOS are all unproven for Flowtime.
- **Safari 17.2 cookie-copy wording** comes from secondary quotes of the WebKit post; the fetched copy of the primary post stopped before its Web Apps section. The macOS behaviour is confirmed by primary sources.
- **WebAuthn-in-Home-Screen-app since iOS 13** rests on a secondary compatibility table; Apple does not state it on a page I reached. Passkeys being shared across Safari and the installed app is inferred from iCloud Keychain storage, not stated by Apple for web apps.
- **Safari 26.0 "Open as Web App" default** rests on secondary quotes of the WebKit release notes.
- **Firebase passkeys:** whether the JS public preview has shipped in a release was not checked beyond the open PR.
- **Convex** free-plan inactivity behaviour and whether Convex Auth's magic-link method can send a code instead were not found.
- **PowerSync** deactivation window is inconsistent on its own pricing page (1 week vs 2 weeks).
- **Not researched:** ElectricSQL, Turso/libSQL embedded replicas, Cloudflare D1/Durable Objects as a do-it-yourself backend, Automerge/Yjs CRDT approaches, AWS Amplify DataStore, Appwrite and PocketBase. None was expected to beat the shortlist for one user on free tiers, but none was checked.
- **Free-tier figures** are as published on 2026-12-03 and change without notice; Supabase egress and Realtime limits were read from the billing page, not tested.
- **Effort estimate** for the hand-written sync layer is a judgement, not measured.
