// The Break-end Alert as it goes to the push service: a Declarative Web Push
// message (WebKit, iOS 18.4+ Home Screen apps and the Mac Dock app), which the
// browser shows without running any script. `mutable` lets the service
// worker's push handler show it instead, the fallback for browsers without
// declarative push; both read the same `notification`.

/** A late Alert still carries the real time, and is dropped after this long. */
export const ALERT_TTL_SECONDS = 30 * 60;

export interface PushNotification {
  title: string;
  body: string;
  /** Absolute URL the app opens on, which lands on the current state. */
  navigate: string;
  silent: false;
}

export interface DeclarativePush {
  web_push: 8030;
  notification: PushNotification;
  mutable: true;
}

/** "Break's over" / "Ended at 14:32", opening the app. `endedAt` is the time as the app shows it. */
export function breakEndPush(endedAt: string, appUrl: string): DeclarativePush {
  return {
    web_push: 8030,
    notification: { title: "Break’s over", body: `Ended at ${endedAt}`, navigate: appUrl, silent: false },
    mutable: true,
  };
}

/** The notification in a push message's data, or null when it isn't one of ours. */
export function notificationOf(data: unknown): PushNotification | null {
  const notification = (data as { notification?: Partial<PushNotification> } | null)?.notification;
  if (typeof notification?.title !== "string") return null;
  return {
    title: notification.title,
    body: typeof notification.body === "string" ? notification.body : "",
    navigate: typeof notification.navigate === "string" ? notification.navigate : "/",
    silent: false,
  };
}
