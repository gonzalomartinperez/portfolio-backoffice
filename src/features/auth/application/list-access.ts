import {
  type Access,
  type InvitationRecord,
  type InvitationStatus,
  invitationStatus,
  type MemberRecord,
} from "../domain/access.ts";
import { allows } from "../domain/permissions.ts";

export interface AccessDirectoryPort {
  list(): Promise<{ members: MemberRecord[]; invitations: InvitationRecord[] }>;
}

interface InvitationEntry extends InvitationRecord {
  status: InvitationStatus;
}

export type AccessListing =
  | { kind: "available"; members: MemberRecord[]; invitations: InvitationEntry[] }
  | { kind: "forbidden" }
  | { kind: "unavailable" };

// Members and invitations for the owner. The permission check repeats the DAL's so the use case
// cannot be wired to a caller that skipped it; a storage failure is reported, never thrown.
export async function listAccess(
  actor: Access,
  port: AccessDirectoryPort,
  now: Date,
): Promise<AccessListing> {
  if (!allows(actor.role, "access:read")) return { kind: "forbidden" };
  try {
    const { members, invitations } = await port.list();
    return {
      kind: "available",
      members,
      invitations: invitations.map((invitation) => ({
        ...invitation,
        status: invitationStatus(invitation, now),
      })),
    };
  } catch {
    return { kind: "unavailable" };
  }
}
