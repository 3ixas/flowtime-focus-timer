import type { Metadata } from "next";
import { AlertLogPage } from "@/components/owner/alert-log";

// The owner Alert page (#47). The page holds no data, and says nothing of
// itself (its title comes with the owner's data): it asks the owner-only route
// with the device's account, and shows not found to anyone else.
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function Page() {
  return <AlertLogPage />;
}
