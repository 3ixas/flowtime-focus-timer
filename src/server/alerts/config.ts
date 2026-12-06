// The Alert service's settings, read from the environment when used (the
// workflow's steps run long after the request that scheduled them). The
// server reads its own names first and falls back to the public ones the
// browser build uses, so one value can serve both.

const read = (name: string) => process.env[name] || undefined;

function required(name: string, fallback?: string): string {
  const value = read(name) ?? (fallback ? read(fallback) : undefined);
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

export const supabaseUrl = () => required("SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL");
export const publishableKey = () =>
  required("SUPABASE_PUBLISHABLE_KEY", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
export const secretKey = () => required("SUPABASE_SECRET_KEY");

export const vapid = () => ({
  publicKey: required("VAPID_PUBLIC_KEY", "NEXT_PUBLIC_VAPID_PUBLIC_KEY"),
  privateKey: required("VAPID_PRIVATE_KEY"),
  // Apple requires a contact: a URL here, so no address is published.
  subject: read("VAPID_SUBJECT") ?? "https://flowtime.eliasb.dev",
});
