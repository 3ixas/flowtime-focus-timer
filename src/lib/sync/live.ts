// The live view (#45): while the app is open and signed in, Supabase
// Realtime tells this device the moment another one changes the account's
// records, and sync pulls them. The database announces each change on the
// account's private Broadcast topic, `records:<user id>`, which only that
// account can join ("Own records: hear changes"); the message is empty and
// only says when to pull.
//
// The socket's heartbeat runs in a worker (`worker: true`), so a page the
// browser throttles keeps the connection alive; a heartbeat that goes
// unanswered closes it, and it reconnects. Every (re)subscription pulls,
// since changes made while disconnected aren't replayed. Loaded only once
// signed in, so it adds nothing to any first load.
import type { RealtimeClient } from "@supabase/realtime-js";

export interface LiveOptions {
  /** The Supabase project URL. */
  url: string;
  /** Its publishable key. */
  key: string;
  /** The account's user id. */
  account: string;
  /** A fresh access token for the account, or null once signed out. */
  token: () => Promise<string | null>;
  /** Something may have changed on the account: pull. */
  onChange: () => void;
  /** The account was deleted (#46): sign out. */
  onDeleted: () => void;
}

export interface Live {
  readonly account: string;
  /** The app is back on screen: reconnect now rather than after the backoff. */
  wake(): void;
  stop(): void;
}

/** Watches the account's records. */
export function watchAccount({ url, key, account, token, onChange, onDeleted }: LiveOptions): Live {
  let client: RealtimeClient | null = null;
  let stopped = false;
  void import("@supabase/realtime-js")
    .then(async ({ RealtimeClient }) => {
      if (stopped) return;
      const live = new RealtimeClient(`${url.replace(/^http/, "ws")}/realtime/v1`, {
        params: { apikey: key },
        worker: true,
        accessToken: token,
      });
      // The first join carries the token only once it's in hand; without it,
      // Realtime takes the join as anonymous and refuses the private topic.
      await live.setAuth();
      if (stopped) return;
      client = live;
      live
        .channel(`records:${account}`, { config: { private: true } })
        .on("broadcast", { event: "changed" }, () => onChange())
        .on("broadcast", { event: "deleted" }, () => onDeleted())
        .subscribe((status, error) => {
          if (status === "SUBSCRIBED") onChange();
          else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") console.error("Live view interrupted", status, error);
        });
    })
    .catch((error: unknown) => console.error("Couldn't start the live view", error));
  return {
    account,
    wake() {
      if (client && !stopped && !client.isConnected()) client.connect();
    },
    stop() {
      stopped = true;
      const closing = client;
      client = null;
      if (closing) void closing.removeAllChannels().finally(() => closing.disconnect());
    },
  };
}
