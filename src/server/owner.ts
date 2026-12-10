// The owner (#42's `public.owner`, set by hand in production): the one
// account the owner Alert page (#47) answers. Anyone else is told the page
// isn't there.
import type { User } from "@supabase/supabase-js";
import type { Db } from "@/server/alerts/supabase";

export type OwnerCheck = "owner" | "notOwner" | "unavailable";

/** The account the user signs in as is the owner's: a confirmed, non-anonymous account with the owner's address. */
export function isOwnerAccount(user: Pick<User, "email" | "email_confirmed_at" | "is_anonymous">, owner: string | null): boolean {
  if (!owner || user.is_anonymous || !user.email_confirmed_at) return false;
  return user.email?.trim().toLowerCase() === owner;
}

/**
 * Whether the access token signs in as the owner. A token Supabase Auth
 * refuses is not the owner's; `unavailable` when Supabase can't answer now
 * (unreachable, failing or rate-limited), so the owner is never told their
 * page isn't there.
 */
export async function ownerCheck(db: Db, token: string | null): Promise<OwnerCheck> {
  if (!token) return "notOwner";
  try {
    const { data, error } = await db.auth.getUser(token);
    if (!data.user) {
      if (error?.name === "AuthSessionMissingError" || error?.code === "user_not_found") return "notOwner";
      if (error?.status && error.status >= 400 && error.status < 500 && error.status !== 429) return "notOwner";
      console.error("Couldn't check the access token", error);
      return "unavailable";
    }
    const { data: owner, error: unread } = await db.from("owner").select("email").maybeSingle<{ email: string }>();
    if (unread) {
      console.error("Couldn't read the owner", unread);
      return "unavailable";
    }
    return isOwnerAccount(data.user, owner?.email ?? null) ? "owner" : "notOwner";
  } catch (error) {
    console.error("Couldn't check the owner", error);
    return "unavailable";
  }
}
