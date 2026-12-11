# Evidence

The proof behind the case study, decided in [Case study](https://github.com/3ixas/flowtime-focus-timer/issues/21). Each item is captured by the check that produces it, when that check runs, never re-staged later.

- Screenshots and numbers live in this folder.
- Raw video stays in Elias's private folder; its path goes in **Source**.
- Figures are totals with their sample size ("19 of 20"), never personal timestamps.

## Items

| Item | What it is | Captured by | Date | Source | Result |
|---|---|---|---|---|---|
| `alert-lock-recording` | The 5 timed lock-screen recordings from the alert bar; the best is the case study's hero | [Alert bar](https://github.com/3ixas/flowtime-focus-timer/issues/53) | | | |
| `alert-bar-result` | Noticed out of 20, split by condition (locked, Low Power Mode, a Focus mode allowing Flowtime), with arrival times | [Alert bar](https://github.com/3ixas/flowtime-focus-timer/issues/53) | | | |
| `alert-lateness` | Send lateness at the 95th percentile, with the number of Alerts | [Seven-day soak](https://github.com/3ixas/flowtime-focus-timer/issues/55) | | | |
| `true-time-2h` | The app beside a wall clock after a Focus over 2 hours, phone locked | [True-time bar](https://github.com/3ixas/flowtime-focus-timer/issues/52) | | | |
| `forgotten-overnight` | An overnight Focus returning as a Forgotten Focus, through the Correction | [True-time bar](https://github.com/3ixas/flowtime-focus-timer/issues/52) | | | |
| `cold-open-offline` | Time from Home Screen tap to a usable timer, offline, with a recording | [Milestone 1](https://github.com/3ixas/flowtime-focus-timer/issues/28) | 2026-12-10 | [Key frames](cold-open-offline.png); recording `~/.agents/handoffs/flowtime-focus-timer/evidence/cold-open-offline-2026-12-10.mp4` | 0.86 s from tap to Start Focus drawn (first paint at 0.74 s), airplane mode, 1 of 1 cold opens; target under 1 s |
| `live-view` | iPhone and Mac glance together as a Session starts and ends, with the measured delay | [Milestone 4](https://github.com/3ixas/flowtime-focus-timer/issues/51) | | | |
| `screens-final` | The installed app in light and dark, two day-light stops, the Correction sheet, History, the Mac glance | [Case study rewrite](https://github.com/3ixas/flowtime-focus-timer/issues/56) | | | |
| `limits-observed` | What happened with a Focus mode that excludes Flowtime, and any condition accepted as a limit | [Alert bar](https://github.com/3ixas/flowtime-focus-timer/issues/53) | | | |
| `soak-log` | 7 days: Sessions, missed Alerts, wrong times, and Elias's note of anything odd | [Seven-day soak](https://github.com/3ixas/flowtime-focus-timer/issues/55) | | | |
| `design-trail` | Direction screenshots and prototypes | [Visual direction](https://github.com/3ixas/flowtime-focus-timer/issues/13), [Core loop feel](https://github.com/3ixas/flowtime-focus-timer/issues/16) | 2026-12-04 | [`docs/design/`](../design/), [`DESIGN.md` exploration trail](../../DESIGN.md#exploration-trail) | Done: direction B3 and core loop A approved by Elias |

Already on record, needing no capture: the first device batch (5 of 5 noticed, sent 0.5 to 1.5 s late) in [Prove the break-end alert](https://github.com/3ixas/flowtime-focus-timer/issues/14), the old case study's wording in the eliasb.dev history, and the [map](https://github.com/3ixas/flowtime-focus-timer/issues/2) itself.

## What went wrong

One line each, with a link. The case study rewrite picks which to mention.

### Fix tickets

- [Installed iPhone app: band under the status bar, and the page bounces](https://github.com/3ixas/flowtime-focus-timer/issues/89), from Milestone 1.

### Checks waived

- Milestone 1's Mac Dock app check (offline open, title bar in light and dark): waived by Elias on 2026-12-10, who uses Flowtime on his iPhone.

### Soak restarts

None yet.

### Scheduler fallback

Not used. Vercel Workflows schedules Alerts; Cloudflare Durable Object alarms take over only if the alert bar measures Alerts arriving more than 10 seconds late.
