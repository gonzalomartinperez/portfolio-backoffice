type AuditAction =
  | "invite"
  | "revoke-invitation"
  | "revoke-member"
  | "sign-in"
  | "admission"
  | "denial"
  | "link"
  | "sign-out";

/** Who an event is about, as far as the caller knows. Never persisted verbatim. */
export interface AuditIdentity {
  email?: string | undefined;
  accountId?: string | undefined;
}

export interface AuditEvent {
  action: AuditAction;
  subjectId: string;
  actorId?: string | null;
  identity?: AuditIdentity;
  requestId: string;
}
