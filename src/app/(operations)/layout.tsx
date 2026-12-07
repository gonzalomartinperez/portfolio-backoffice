import type { ReactNode } from "react";
import { requireSession } from "../../server/dal/session";

// The access check runs here, outside the loading.tsx boundary below, so an anonymous request is
// redirected with a real HTTP redirect before any streamed shell is sent (PBO-M3-5). Pages keep
// their own requireSession() for the role they need.
export default async function OperationsLayout({ children }: { children: ReactNode }) {
  await requireSession();
  return children;
}
