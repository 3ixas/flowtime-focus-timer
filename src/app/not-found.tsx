// Any address Flowtime doesn't have, and the owner Alert page (#47) for
// anyone but the owner. A Server Component with no script: it is sent with
// every route, the timer's included.
export default function NotFound() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center px-4 py-16 text-center">
      <h1 className="text-[22px] font-semibold tracking-[-0.01em]">Page not found</h1>
    </main>
  );
}
