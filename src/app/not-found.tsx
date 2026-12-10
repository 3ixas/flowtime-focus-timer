import { NotFoundView } from "@/components/not-found-view";

// Any address Flowtime doesn't have. A Server Component with no script: it is
// sent with every route, the timer's included.
export default function NotFound() {
  return <NotFoundView />;
}
