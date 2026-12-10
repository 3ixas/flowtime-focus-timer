import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/owner/alerts/route";
import type { Db } from "@/server/alerts/supabase";
import { isOwnerAccount, ownerCheck } from "./owner";

const OWNER = "owner@example.com";
const account = { email: OWNER, email_confirmed_at: "2026-12-10T12:00:00Z", is_anonymous: false };

describe("isOwnerAccount", () => {
  it("is the confirmed, non-anonymous account with the owner's address", () => {
    expect(isOwnerAccount(account, OWNER)).toBe(true);
    expect(isOwnerAccount({ ...account, email: " Owner@Example.com " }, OWNER)).toBe(true);
  });

  it("is no one else", () => {
    expect(isOwnerAccount({ ...account, email: "someone@example.com" }, OWNER)).toBe(false);
    expect(isOwnerAccount({ ...account, email: undefined }, OWNER)).toBe(false);
    expect(isOwnerAccount({ ...account, email_confirmed_at: undefined }, OWNER)).toBe(false);
    expect(isOwnerAccount({ ...account, is_anonymous: true }, OWNER)).toBe(false);
    expect(isOwnerAccount(account, null)).toBe(false);
  });
});

/** Supabase as `ownerCheck` uses it: Auth's answer for the token, and the owner row. */
function fakeDb(
  auth: { user?: object; error?: object; throws?: boolean },
  owner: { email: string } | null = { email: OWNER },
  unread: object | null = null,
) {
  const getUser = vi.fn(async () => {
    if (auth.throws) throw new Error("unreachable");
    return { data: { user: auth.user ?? null }, error: auth.error ?? null };
  });
  const maybeSingle = vi.fn(async () => (unread ? { data: null, error: unread } : { data: owner, error: null }));
  return { auth: { getUser }, from: () => ({ select: () => ({ maybeSingle }) }) } as unknown as Db;
}

describe("ownerCheck", () => {
  it("is the owner only for the owner's account", async () => {
    expect(await ownerCheck(fakeDb({ user: account }), "token")).toBe("owner");
    expect(await ownerCheck(fakeDb({ user: { ...account, email: "someone@example.com" } }), "token")).toBe("notOwner");
    expect(await ownerCheck(fakeDb({ user: account }, null), "token")).toBe("notOwner");
    expect(await ownerCheck(fakeDb({ user: account }), null)).toBe("notOwner");
  });

  it("is not the owner for a token Supabase Auth refuses", async () => {
    for (const error of [
      { status: 401, name: "AuthApiError" },
      { status: 403, code: "user_not_found" },
      { status: 403, code: "session_not_found" },
      { name: "AuthSessionMissingError" },
    ]) {
      expect(await ownerCheck(fakeDb({ error }), "token")).toBe("notOwner");
    }
  });

  it("can't say while Supabase Auth is rate-limited, failing or unreachable, so the owner is never told the page isn't there", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await ownerCheck(fakeDb({ error: { status: 429, code: "over_request_rate_limit" } }), "token")).toBe("unavailable");
    expect(await ownerCheck(fakeDb({ error: { status: 500 } }), "token")).toBe("unavailable");
    expect(await ownerCheck(fakeDb({ error: { status: 0, name: "AuthRetryableFetchError" } }), "token")).toBe("unavailable");
    expect(await ownerCheck(fakeDb({ throws: true }), "token")).toBe("unavailable");
    expect(await ownerCheck(fakeDb({ user: account }, null, { code: "57014", message: "timeout" }), "token")).toBe("unavailable");
    quiet.mockRestore();
  });
});

describe("the owner Alert route without the server's Supabase keys", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("is not found, as on a preview build", async () => {
    for (const name of ["SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SECRET_KEY"]) vi.stubEnv(name, "");
    const response = await GET(new Request("https://flowtime.test/api/owner/alerts", { headers: { Authorization: "Bearer token" } }));
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "notFound" });
  });
});
