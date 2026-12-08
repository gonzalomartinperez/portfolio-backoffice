import { createHmac } from "node:crypto";
import type { AuditIdentity } from "../domain/audit-event.ts";

/**
 * Keyed, non-reversible identifier that correlates events for one identity without storing
 * the email. Email wins when known; the provider account id is the fallback. The HMAC key is
 * derived from the Better Auth secret with a fixed label, so the secret itself never keys
 * two different purposes.
 */
export function actorHash(secret: string, identity: AuditIdentity): string | null {
  const email = identity.email?.trim().toLowerCase();
  const message = email
    ? `email:${email}`
    : identity.accountId
      ? `account:${identity.accountId}`
      : null;
  if (!message) return null;
  const key = createHmac("sha256", secret).update("backoffice-audit-actor-v1").digest();
  return createHmac("sha256", key).update(message).digest("hex");
}
