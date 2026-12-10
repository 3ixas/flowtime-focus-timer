// Signing in on a device that holds an anonymous identity (Alerts without an
// account) converts it to the account (#42): its push subscriptions move to
// the account, its scheduled Alerts are cancelled for the device to ask for
// again as the account, and the anonymous identity is deleted. The request
// carries both access tokens, so only the device holding both can join them.
import { asService } from "@/server/alerts/supabase";
import { cancelRun, failed, personOf, type Result } from "@/server/alerts/schedule";

export interface JoinRequest {
  /** The device's anonymous identity's access token. */
  anonymous: string;
}

export function parseJoin(body: unknown): JoinRequest | null {
  const { anonymous } = (body ?? {}) as { anonymous?: unknown };
  return typeof anonymous === "string" && anonymous.length > 0 && anonymous.length <= 4096 ? { anonymous } : null;
}

/**
 * Joins the anonymous identity to the account signed in with `token`.
 * `joined: false` when the anonymous identity is already gone: there is
 * nothing left to move.
 */
export async function joinAccount(token: string, { anonymous }: JoinRequest): Promise<Result<{ joined: boolean }>> {
  const [account, visitor] = await Promise.all([personOf(token), personOf(anonymous)]);
  if ("failure" in account) return account;
  if (account.anonymous) return { failure: "unauthorized" };
  // Refused by Supabase Auth: the anonymous identity is gone.
  if ("failure" in visitor) return visitor.failure === "unauthorized" ? { joined: false } : visitor;
  if (!visitor.anonymous || visitor.id === account.id) return { failure: "invalid" };

  const db = asService();
  const { data: runs, error } = await db.rpc("join_account", { anonymous: visitor.id, account: account.id });
  if (error) return failed(error, "Couldn't join the anonymous identity to the account");
  // The rows already stop the sends; cancelling the runs saves their events.
  await Promise.all(((runs ?? []) as (string | null)[]).map((run) => (run ? cancelRun(run, "Joined to an account") : null)));
  // Nothing is left on it: if this fails, it holds no subscription and no Alert.
  const { error: undeleted } = await db.auth.admin.deleteUser(visitor.id);
  if (undeleted) console.error("Couldn't delete the joined anonymous identity", undeleted);
  return { joined: true };
}
