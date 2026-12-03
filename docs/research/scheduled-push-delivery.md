# Delivering a push at a scheduled time on free tiers

Research for [#5](https://github.com/3ixas/flowtime-focus-timer/issues/5), part of the [clean-slate rebuild map](https://github.com/3ixas/flowtime-focus-timer/issues/2). Checked against vendor docs and pricing pages on 2026-12-03.

## Answer

Flowtime needs one delayed, cancellable job per break (typically 5 to 15 minutes out) that sends one Web Push to one iPhone. At one person's volume, no candidate below forces a paid plan. What separates them is documented timing accuracy, how cleanly a pending send can be cancelled, and how much new infrastructure each adds.

**Ranked shortlist**

1. **Vercel Workflows** (`sleep(date)`, then a step that sends the push; cancel with `run.cancel()`). Stays on the current host and in the same repo, with no new account. Cancellation and Hobby allowances fit well. Weakness: Vercel documents no timing accuracy for `sleep`, so the delay has to be measured.
2. **Cloudflare Durable Object alarms** (one object per user, `setAlarm(breakEnd)`, `deleteAlarm()` to cancel). The only candidate with a documented accuracy figure: millisecond granularity, "usually" a few milliseconds late, up to a minute during failover. It is free, but adds a second platform and runs under Workers Free CPU limits. Choose it if measured Vercel timing is not good enough.
3. **Upstash QStash** (publish with `Upstash-Not-Before` to a Vercel function; cancel by message ID). It is one HTTP call to schedule and one to cancel, and 1,000 messages a day is ample. It adds a third-party account. Timing accuracy is not documented.
4. **Vercel Queues directly** (`delaySeconds`). It is free and on-platform, but has no API to cancel a pending message. The consumer would have to drop stale messages itself, and Workflows already wraps this.
5. **Supabase pg_cron polling every second, then pg_net, then an Edge Function.** Timing stays within about 1 to 2 seconds and cancelling is a row update. Worth it only if Supabase is already the sync backend. Free projects pause after a week of low activity.
6. **OneSignal** (`send_after` plus the Cancel message API). It is free for web push, but it takes over the subscription and service worker, and its scheduling precision is undocumented. That is too much for a one-person app.

**Ruled out:** **Vercel Schedules** (and legacy Cron Jobs). On Hobby every run has a fixed **15-minute jitter window**, one-time `at` values have minute resolution, and Pro only narrows the jitter to 1 minute. That rules it out for a break that ends at a precise moment.

**Recommendation:** prototype with Vercel Workflows first, and measure how late the alert arrives on a real iPhone (scheduled time compared with notification arrival) over a few dozen breaks. If the 95th percentile is more than a few seconds late, move the scheduler to a Durable Object alarm. Whichever is chosen, make the send step check a per-break version token before sending, because a push already handed to Apple cannot be recalled.

## Comparison

| | Timing accuracy (documented) | Cancel or reschedule | Free-tier limits that matter | Operational weight |
|---|---|---|---|---|
| Vercel Workflows | Not documented. `sleep` takes a `Date`, but it is implemented with delayed Vercel Queues messages, whose delays are whole seconds | `getRun(runId).cancel()` stops the run at its next suspension point, which includes `sleep` | Hobby: 50,000 Workflow events a month, 1 GB data written, 1M Queue operations. Hard caps with no overage on Hobby | Lowest: same project and deploy. Requires "Enable access to System Environment Variables" |
| Cloudflare DO alarm | "Millisecond granularity … usually within a few milliseconds … can be delayed by up to a minute" | `deleteAlarm()`. A new `setAlarm()` overrides the old one, and each object holds one alarm | Free: 100k DO requests a day (alarm invocations count), 100k rows written a day (each `setAlarm` is 1), 10 ms CPU per Worker invocation | Medium: a second platform, a Worker plus DO class, a separate deploy and secrets |
| Upstash QStash | Not documented. Delay is in seconds (`Upstash-Delay: 10s`, or a Unix-seconds `Upstash-Not-Before`) | `client.messages.cancel(msgId)` | Free: 1,000 messages a day (each retry counts), 7-day maximum delay | Low: one SDK call, one signed receiving endpoint, one more vendor |
| Vercel Queues | Not documented. `delaySeconds` is a whole number | **No cancel for a pending message**. The consumer must drop stale ones | Hobby: 1M operations a month. Beta | Low-medium: consumer and idempotency handling |
| Supabase pg_cron poll | Bounded by the poll interval (1–59 s intervals supported), plus asynchronous pg_net | Update or delete the row | Free: 500k Edge Function invocations a month. Project **pauses after 1 week of low activity** | Medium: a 24/7 one-second job, Vault secrets, pg_net debugging |
| OneSignal | Not documented. `send_after` is an ISO 8601 timestamp up to 30 days ahead | Cancel message API. "May not fully prevent" a send already in progress | Free web push: 10,000 subscribers per send, unlimited sends. API 150 requests/s on Free | Medium-high: vendor SDK and service worker, vendor holds subscriptions |
| Vercel Schedules | **15-minute jitter on Hobby**, 1 to 15 minutes on Pro | `Schedules.delete()`, except while a run is being dispatched | Hobby: 500 dynamic schedules and 5,000 runs per billing period | Ruled out on accuracy |

## Candidate detail

### 1. Vercel Workflows

- **Shape:** `start(breakWorkflow, [subscription, breakEndsAt])` when a focus session ends. The workflow runs `await sleep(new Date(breakEndsAt))`, then a `'use step'` function sends the push. Store the `runId`. Ending a break early calls `getRun(runId).cancel()`, and a changed end time means cancel and start again.
- **Cancellation:** "The workflow stops at its next suspension point (step call, hook await, or sleep)". A step that is already executing runs to completion, so there is a narrow race if the user ends the break as the sleep fires ([Cancellation](https://workflow-sdk.dev/docs/foundations/cancellation), [getRun](https://workflow-sdk.dev/docs/api-reference/workflow-api/get-run)).
- **Timing:** `sleep` accepts a duration or a `Date` ([sleep](https://workflow-sdk.dev/docs/api-reference/workflow/sleep)). On Vercel it is implemented with delayed Vercel Queues continuation messages ([Vercel World](https://workflow-sdk.dev/worlds/vercel): "Maximum delay, in seconds, that Workflow uses for one Vercel Queues continuation message when implementing `sleep()`"). Queue delays are whole seconds ([Queues SDK](https://vercel.com/docs/queues/sdk)). Neither page gives an accuracy or latency figure. Resuming also replays the workflow and invokes a function, which may add a cold start.
- **Free tier:** Hobby includes 50,000 Workflow events a month and 1 GB data written. Workflow Data Retained is "not available on Hobby" ([Workflow pricing](https://vercel.com/docs/workflows/pricing)). Vercel's own estimate is 3 events per run, 3 per successful step and 2 per `sleep`, so a break costs about 8 events, or roughly 6,000 breaks a month. A suspended run uses no compute. Workflow also consumes Vercel Queues operations, of which Hobby includes 1M a month ([Queues pricing](https://vercel.com/docs/queues/pricing)). Hobby cannot buy overage: "you are limited to the usage caps and cannot purchase additional usage" ([Vercel pricing](https://vercel.com/pricing)). Exceeding a cap typically disables the feature for up to 30 days ([Hobby plan](https://vercel.com/docs/plans/hobby)).
- **Gotcha:** without "Enable access to System Environment Variables" in project settings, Workflow selects the local filesystem world and every run fails on Vercel ([Vercel World](https://workflow-sdk.dev/worlds/vercel)).
- **Maturity:** Workflows is GA, but it runs on Vercel Queues, which is still **beta** ([Queues](https://vercel.com/docs/queues)).

### 2. Cloudflare Durable Object alarms

- **Shape:** a Worker endpoint routes to one Durable Object per user (`idFromName(userId)`). The object stores the push subscription and calls `setAlarm(breakEndsAt)`. Its `alarm()` handler sends the push. Ending a break calls `deleteAlarm()`, and rescheduling calls `setAlarm()` again, because "If you call `setAlarm` when there is already one scheduled, it will override the existing alarm" ([Alarms API](https://developers.cloudflare.com/durable-objects/api/alarms/)). One alarm per object matches one pending break-end per user.
- **Timing (verified on the storage API page):** "Alarms can be set to millisecond granularity and will usually execute within a few milliseconds after the set time, but can be delayed by up to a minute due to maintenance or failures while failover takes place" ([SQLite storage API](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/)). Delivery is at least once, with retries on exceptions (exponential backoff from 2 s, up to 6 retries), so the handler must be idempotent.
- **Free tier:** Durable Objects are on Workers Free, SQLite-backed only. Free includes 100,000 requests a day (alarm invocations count), 13,000 GB-s duration a day, 5M rows read a day, 100,000 rows written a day (each `setAlarm()` is one row written, deletes count as writes) and 5 GB storage. Exceeding a limit makes further operations fail rather than bill ([DO pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/)). Alarm handlers have a 15-minute wall-time limit ([DO limits](https://developers.cloudflare.com/durable-objects/platform/limits/)).
- **Possible paid trigger:** Workers Free allows **10 ms CPU per invocation** ([Workers limits](https://developers.cloudflare.com/workers/platform/limits/)). The Web Push send involves ECDH, HKDF, AES-GCM and an ES256 JWT, all done with WebCrypto. Whether that fits in 10 ms, and whether the 10 ms limit applies to DO alarm handlers on Free, is not verified. If it does not fit, Workers Paid costs $5 a month.
- **Libraries:** the Node `web-push` package relies on `node:crypto` and `node:https`. Use a WebCrypto library on Workers, such as `@block65/webcrypto-web-push` 2.x (1.x sent `aesgcm`, which "Apple [does not] accept") ([npm](https://www.npmjs.com/package/@block65/webcrypto-web-push)), or `@pushforge/builder` ([npm](https://www.npmjs.com/package/@pushforge/builder)).
- **Weight:** a second platform with its own account, `wrangler` deploys and secrets. The rest of Flowtime can stay on Vercel and call the Worker over HTTPS.

### 3. Upstash QStash

- **Shape:** when a break starts, `client.publishJSON({ url: 'https://<app>/api/break-end', body, notBefore: breakEndUnixSeconds })` and store the returned `messageId`. Ending a break early calls `client.messages.cancel(messageId)` ([Messages SDK](https://upstash.com/docs/qstash/sdks/ts/examples/messages), [Delay](https://upstash.com/docs/qstash/features/delay)). The receiving Vercel function verifies `Upstash-Signature` and sends the push.
- **Free tier:** 1,000 messages a day, 7-day maximum delay, 10 active schedules, 1 MB maximum message size. "Each delivery attempt counts as one message", so retries count ([QStash pricing](https://upstash.com/pricing/qstash.md)).
- **Timing:** delay granularity is seconds. No delivery-accuracy figure is published.
- **Untested idea:** QStash forwards `Upstash-Forward-*` headers and passes the body "as is, we do not modify it at all" ([Publishing](https://upstash.com/docs/qstash/howto/publishing), [Receiving](https://upstash.com/docs/qstash/howto/receiving)). A fully pre-built, encrypted Web Push request (VAPID `Authorization`, `TTL`, `Content-Encoding`, `Urgency`) could in principle be published straight to the `web.push.apple.com` endpoint, so no function would run at break end. Apple must accept the extra Upstash headers and the binary body for this to work, and the VAPID JWT must not have expired. Unverified.

### 4. Vercel Queues (direct)

`send(topic, payload, { delaySeconds })` delays visibility from 0 seconds up to 7 days ([Queues SDK](https://vercel.com/docs/queues/sdk), [Concepts](https://vercel.com/docs/queues/concepts)). The API has Send, Receive, ReceiveById, Acknowledge and ExtendLease, but **no way to delete a pending, unreceived message** ([Queues API](https://vercel.com/docs/queues/api)). Cancelling would need a per-break version in a store, checked by the consumer. Delivery is at least once. Hobby includes 1M operations a month. It is a reasonable building block, but Workflows already provides cancellation on top of it.

### 5. Supabase (pg_cron + pg_net + Edge Function)

pg_cron has no one-off "run at this second" job. The pattern is a table of pending alerts plus a job such as `cron.schedule('due-alerts', '1 seconds', …)` that selects due rows and calls an Edge Function through `net.http_post`. Sub-minute intervals of 1 to 59 seconds need Postgres 15.1.1.61 or later ([Cron quickstart](https://supabase.com/docs/guides/cron/quickstart)). Supabase advises "no more than 8 Jobs run concurrently" ([Cron](https://supabase.com/docs/guides/cron)). Cancelling deletes or flags the row. The Free plan includes 500,000 Edge Function invocations a month ([Edge Functions pricing](https://supabase.com/docs/guides/functions/pricing)). Free projects "are paused after 1 week of inactivity", and jobs cannot run while paused. Paid plans are never paused ([Project pausing](https://supabase.com/docs/guides/platform/free-project-pausing), [Pricing](https://supabase.com/pricing)). Daily use should keep the project awake, but the guarantee to stay awake costs **$25 a month (Pro)**.

### 6. OneSignal

`send_after` schedules delivery up to 30 days ahead. The Cancel message API stops a scheduled message, but "if a message is in the process of sending, then canceling it may not fully prevent all targeted users from receiving it" ([Create message](https://documentation.onesignal.com/reference/create-message), [Cancel message](https://documentation.onesignal.com/reference/cancel-message)). Free web push allows 10,000 subscribers per send and unlimited sends ([Pricing](https://onesignal.com/pricing)). It supports iOS Home Screen web apps through standard Web Push ([iOS web push setup](https://documentation.onesignal.com/docs/en/web-push-for-ios)). OneSignal's SDK and service worker own the subscription, which adds a vendor script and a data processor for one user's timer. Scheduled-send precision is undocumented.

### Ruled out: Vercel Schedules

One-time schedules exist (`expression: { type: 'single', at: 'YYYY-MM-DDTHH:mm' }`, with minute resolution) and can be deleted ([JS SDK](https://vercel.com/docs/schedules/sdk/javascript), [CLI](https://vercel.com/docs/cli/schedules)). However, "Vercel picks a start time within the schedule's jitter window", and on Hobby the window is "Always 15 minutes". Pro is 1 to 15 minutes ([Concepts](https://vercel.com/docs/schedules/concepts), [Limits](https://vercel.com/docs/schedules/limits)). Hobby also caps dynamic schedule creation at 500 and runs at 5,000 per billing period. A deletion attempted during dispatch fails with `schedule_single_at_passed`. A break-end alert up to 15 minutes late is useless, so this is out.

## Sending Web Push to Apple

Primary sources: Apple, [Sending web push notifications in web apps and browsers](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers); WebKit, [Web Push for Web Apps on iOS and iPadOS](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/) and [Meet Declarative Web Push](https://webkit.org/blog/16535/meet-declarative-web-push/).

**Requirements**

- iOS/iPadOS 16.4+ **Home Screen web app**. Permission must be requested from a user gesture. No Apple Developer Program membership is needed. Endpoints live under `https://*.push.apple.com` (in practice `web.push.apple.com`).
- **VAPID** key pair. The `Authorization` header carries the VAPID JWT and public key, and the key must match the `applicationServerKey` used to subscribe (`VapidPkHashMismatch`). `BadJwtToken` covers a JWT that is unsigned or wrongly signed, a `sub` claim that is not a URL or `mailto:`, an `aud` claim that is not the push service origin, and an `exp` more than one day out. Apple: "Don't refresh your JWT more frequently than once per hour."
- **Payload encryption** per RFC 8291, declared in `Content-Encoding` (`aes128gcm`). Payloads have a **4 KB** limit (`PayloadTooLarge`).
- **Headers:** `TTL` is required (`BadTtl`). `Urgency`: "To attempt to deliver the notification immediately, specify `high`." `Topic` (up to 32 base64url characters) coalesces undelivered notifications.
- **Transport:** TLS with SNI, HTTP/1.1 or HTTP/2, no more than 100 unacknowledged pipelined requests on HTTP/1.1.
- **Libraries:** the Node `web-push` package works in Vercel's Node.js functions (it needs Node crypto). WebCrypto alternatives for Workers and other edge runtimes are `@block65/webcrypto-web-push` 2.x and `@pushforge/builder` (see above). Make sure whichever library you pick sends `aes128gcm`, not legacy `aesgcm`.

**Declarative Web Push** (iOS/iPadOS 18.4+ Home Screen web apps, macOS Safari 18.5+): the push body is JSON with `"web_push": 8030` and a `notification` object that needs at least `title` and `navigate`. The system displays it without a service worker. A service worker can still replace it, and the declarative content is the fallback. Because a visible notification is guaranteed, "browsers don't have to apply their 'silent push penalties'". JSON that has the magic key but describes an invalid notification is dropped silently ([WebKit](https://webkit.org/blog/16535/meet-declarative-web-push/), [Safari 18.4](https://webkit.org/blog/16574/webkit-features-in-safari-18-4/), [WWDC25](https://developer.apple.com/videos/play/wwdc2025/235/)). This suits Flowtime: send declarative JSON for the break-end alert, and keep a small service worker that shows the same content, for older versions.

**Delivery behaviour and throttling**

- **No silent push.** "Safari doesn't support invisible push notifications … If you don't [present them], Safari revokes the push notification permission for your site." Every push Flowtime sends must show an alert. Cancellation therefore has to happen *before* the send: there is no way to send a "never mind".
- **Storage while offline:** Apple stores an undeliverable notification for up to the `TTL` (at most 30 days) and delivers it "the next time the device activates". The number stored per offline device is limited. For a break-end alert, set a **short TTL** (for example 60 to 300 s), so an alert that cannot arrive on time is dropped rather than delivered late.
- **Throttling:** `429 TooManyRequests` means "too many consecutive requests to the same device token". The documentation gives no number. One push per break is far below any plausible threshold.
- **Expired subscriptions:** `410` means the token has expired. Delete the subscription and prompt for a new one on the next app open.
- **Focus and Scheduled Summary:** Home Screen web app notifications "integrate with Focus". Native apps can mark a notification **Time Sensitive** so it breaks through Focus and Scheduled Summary. Apple documents that only for native `UNNotificationInterruptionLevel` and APNs payloads ([HIG, Managing notifications](https://developer.apple.com/design/human-interface-guidelines/managing-notifications), read through a third-party mirror and not on Apple's page; [WWDC21](https://developer.apple.com/videos/play/wwdc2021/10091/)). No Web Push or Declarative Web Push field for it was found. **A Focus mode or Scheduled Summary set to hold Flowtime could delay the alert, whatever the server's timing.**
- **Latency:** Apple publishes no delivery-latency figure for Web Push. `Urgency: high` is the only documented lever.

## What could force a paid plan

At one user's volume, nothing in the shortlist does. The thresholds:

- **Vercel Hobby**: hard caps (50k Workflow events and 1M Queue operations a month), no overage purchase, and the feature is blocked for up to 30 days if exceeded. Precise scheduling through Vercel Schedules is not available even on Pro (1-minute jitter).
- **Cloudflare Workers Free**: 10 ms CPU per invocation. If Web Push crypto in an alarm handler exceeds it, Workers Paid ($5 a month) is needed. Not verified.
- **Supabase Free**: pausing after a week of low activity. Only Pro ($25 a month) guarantees no pause.
- **QStash Free**: 1,000 messages a day (retries count). More than enough.
- **OneSignal Free**: web push free up to 10,000 subscribers per send.

## Not covered or not verified

- **Measured timing for any candidate.** Vercel Workflows `sleep`, Vercel Queues delay, QStash and OneSignal publish no accuracy figure. Only Cloudflare documents one. Nothing was run or provisioned, so the ranking of Workflows above Durable Objects rests on operational weight, not on measured lateness.
- **Apple delivery latency** from `web.push.apple.com` to a locked iPhone, including Low Power Mode, poor connectivity and Wi-Fi sleep. Apple publishes no figures.
- **Whether a Web Push notification can be Time Sensitive**, and how Focus and Scheduled Summary treat a Home Screen web app alert by default. No Apple or WebKit source covers it.
- **Whether the 10 ms Workers Free CPU limit applies to Durable Object alarm handlers**, and whether a WebCrypto Web Push send fits within it.
- **The QStash direct-to-Apple forwarding idea** (Apple accepting the extra `Upstash-*` headers and the binary body).
- **Whether Vercel Workflow events and Queue operations from a cancelled run** count differently from a completed one. Cost is negligible either way at this volume.
- **Vercel Hobby fair-use or commercial-use terms.** Assumed fine for a personal timer, not re-read.
- **Google Cloud Tasks, AWS EventBridge Scheduler, Inngest, Trigger.dev** and similar schedulers were not evaluated. Most need a billing account or add yet another vendor, but that was not checked.
- **A client-only fallback.** Safari has no scheduled local-notification API comparable to the abandoned Notification Triggers origin trial. This was not re-verified for iOS 26.
- Library maintenance status of `web-push` (Node) was not re-checked. The WebCrypto libraries' details come from their npm READMEs, which are first-party for those packages but not independently tested.
