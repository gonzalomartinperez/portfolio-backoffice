import "server-only";
import {
  type AccessListing,
  listAccess as listAccessUseCase,
} from "../../features/auth/application/list-access.ts";
import { getAuthRuntime } from "../auth/session.ts";
import { authorize } from "./authorize.ts";

export type { AccessListing };

/**
 * Members and invitations for the owner's `/access` page. Authorization happens before the read
 * and outside the error handling, so a redirect is never swallowed as "unavailable".
 */
export async function listAccess(): Promise<AccessListing> {
  const access = await authorize("access:read");
  return listAccessUseCase(access, getAuthRuntime().store, new Date());
}
