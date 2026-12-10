/**
 * "Page not found": for any address Flowtime doesn't have (`app/not-found.tsx`),
 * and the owner Alert page (#47) shown to anyone but the owner, so the two
 * look the same.
 */
export function NotFoundView() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center px-4 py-16 text-center">
      <h1 className="text-[22px] font-semibold tracking-[-0.01em]">Page not found</h1>
    </main>
  );
}
