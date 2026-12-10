// The Alert route handlers' shared edges: the person's access token in, a
// status code and JSON out. Nothing here is cached.
import type { Failure } from "./schedule";

const STATUS: Record<Failure, number> = {
  unauthorized: 401,
  invalid: 400,
  noSubscription: 409,
  limited: 429,
  limitedToday: 429,
  unavailable: 503,
  // The Alert's id is spent: ask again under a new one.
  spent: 410,
};

/** The bearer token, or null. */
export function accessToken(request: Request): string | null {
  const header = request.headers.get("authorization") ?? "";
  const token = /^Bearer (\S+)$/i.exec(header)?.[1];
  return token ?? null;
}

export async function jsonBody(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

export function reply<T extends object>(result: T | { failure: Failure }): Response {
  if ("failure" in result) return Response.json({ error: result.failure }, { status: STATUS[result.failure] });
  return Response.json(result);
}

/**
 * Runs a handler for a signed-in request: 401 without a token, 400 when the
 * body doesn't parse.
 */
export async function handle<B, T extends object>(
  request: Request,
  parse: (body: unknown) => B | null,
  run: (token: string, body: B) => Promise<T | { failure: Failure }>,
): Promise<Response> {
  const token = accessToken(request);
  if (!token) return reply({ failure: "unauthorized" });
  const body = parse(await jsonBody(request));
  if (body === null) return reply({ failure: "invalid" });
  return reply(await run(token, body));
}
