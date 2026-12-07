export interface AccessUser {
  id: string;
  name: string;
  email: string;
}

export interface Access {
  user: AccessUser;
  role: "owner" | "viewer";
}

export type RevocationKind = "member" | "invitation";

export interface MemberRecord {
  id: string;
  email: string;
  role: Access["role"];
  revokedAt: Date | null;
}

export interface InvitationRecord {
  id: string;
  email: string;
  expiresAt: Date;
  consumedAt: Date | null;
  revokedAt: Date | null;
}

export type InvitationStatus = "used" | "revoked" | "expired" | "pending";

// Precedence matches what the owner sees: a used invitation stays "used" even if it also expired
// or was revoked later. `now` is passed in so the rule stays pure.
export function invitationStatus(invitation: InvitationRecord, now: Date): InvitationStatus {
  if (invitation.consumedAt) return "used";
  if (invitation.revokedAt) return "revoked";
  return invitation.expiresAt.getTime() < now.getTime() ? "expired" : "pending";
}

export function validEmail(value: string): boolean {
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}
