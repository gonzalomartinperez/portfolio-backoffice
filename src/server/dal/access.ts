import "server-only";
import { getAuthRuntime } from "../auth/session.ts";
import { authorize } from "./authorize.ts";

type AccessList = Awaited<ReturnType<ReturnType<typeof getAuthRuntime>["store"]["list"]>>;

export type AccessListing =
  | { kind: "available"; members: AccessList["members"]; invitations: AccessList["invitations"] }
  | { kind: "unavailable" };

/**
 * Members and invitations for the owner's `/access` page. Authorization happens before the read
 * and outside the error handling, so a redirect is never swallowed as "unavailable".
 */
export async function listAccess(): Promise<AccessListing> {
  await authorize("access:read");
  try {
    const { members, invitations } = await getAuthRuntime().store.list();
    return { kind: "available", members, invitations };
  } catch {
    return { kind: "unavailable" };
  }
}
