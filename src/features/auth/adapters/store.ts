import type { Pool, PoolClient } from "pg";
import type { AuditTrail } from "#features/audit/application/audit-trail.ts";
import type { AccessDirectoryPort } from "../application/list-access.ts";
import type { AccessManagementPort } from "../application/manage-access.ts";
import type { Access, AccessUser, RevocationKind } from "../domain/access.ts";
import { admitIdentity } from "./pg/admission.ts";
import {
  createInvitation,
  isOpenInvitation,
  listInvitations,
  revokeInvitation,
} from "./pg/invitation-store.ts";
import { listMembers, lockOwner, revokeViewer, roleOf } from "./pg/membership-store.ts";
import { deleteSessionsOf } from "./pg/session-store.ts";
import { inTransaction, Rollback } from "./pg/transaction.ts";

type Trail = AuditTrail<PoolClient>;

/** Returns the database identifier that was revoked, or undefined for an unknown invitation. */
async function applyRevocation(
  client: PoolClient,
  subjectId: string,
  kind: RevocationKind,
): Promise<string | undefined> {
  if (kind === "invitation") return revokeInvitation(client, subjectId);
  const revoked = await revokeViewer(client, subjectId);
  await deleteSessionsOf(client, revoked);
  return revoked;
}

/**
 * The access store composes the membership, invitation and session stores. Each multi-table
 * write runs in one transaction that rechecks live owner membership and writes its audit row
 * with the same connection, so a failed audit write rolls the change back.
 */
export function createAccessStore(pool: Pool, ownerEmail: string, audit: Trail) {
  async function admitInTransaction(
    userId: string,
    token: string | null,
    requestId: string,
  ): Promise<boolean> {
    return inTransaction(pool, async (client) => {
      const admission = await admitIdentity(client, ownerEmail, userId, token);
      if (admission.kind === "refused") return new Rollback(false);
      if (admission.kind === "admitted")
        await audit.record(client, {
          action: "admission",
          subjectId: userId,
          actorId: userId,
          identity: { email: admission.email },
          requestId,
        });
      return true;
    });
  }
  const store = {
    async mayRegister(
      email: string,
      verified: boolean,
      token: string | null,
      requestId = audit.requestId(undefined),
    ): Promise<boolean> {
      const allowed = await (async () => {
        if (!verified) return false;
        if (email.toLowerCase() === ownerEmail) return true;
        if (!token) return false;
        return isOpenInvitation(pool, token, email);
      })();
      // The same generic refusal is returned whatever the reason; only the audit row differs.
      if (!allowed)
        await audit.tryRecord({
          action: "denial",
          subjectId: "registration",
          identity: { email },
          requestId,
        });
      return allowed;
    },
    async admit(
      userId: string,
      token: string | null,
      requestId = audit.requestId(undefined),
    ): Promise<boolean> {
      const admitted = await admitInTransaction(userId, token, requestId);
      if (!admitted)
        await audit.tryRecord({
          action: "denial",
          subjectId: "session",
          actorId: userId,
          identity: { email: await audit.emailOf(userId) },
          requestId,
        });
      return admitted;
    },
    async access(user: AccessUser): Promise<Access | null> {
      return roleOf(pool, user);
    },
    async invite(
      actorId: string,
      email: string,
      requestId = audit.requestId(undefined),
    ): Promise<string> {
      return inTransaction(pool, async (client) => {
        const actorEmail = await lockOwner(client, actorId);
        const { id, token } = await createInvitation(client, email, actorId);
        await audit.record(client, {
          action: "invite",
          subjectId: id,
          actorId,
          identity: { email: actorEmail },
          requestId,
        });
        return token;
      });
    },
    async revoke(
      actorId: string,
      subjectId: string,
      kind: RevocationKind,
      requestId = audit.requestId(undefined),
    ): Promise<void> {
      await inTransaction(pool, async (client) => {
        const actorEmail = await lockOwner(client, actorId);
        // Audit only identifiers returned by the database, never the submitted text. An
        // unknown invitation id keeps the previous silent outcome but leaves no audit row.
        const revokedId = await applyRevocation(client, subjectId, kind);
        if (revokedId)
          await audit.record(client, {
            action: kind === "member" ? "revoke-member" : "revoke-invitation",
            subjectId: revokedId,
            actorId,
            identity: { email: actorEmail },
            requestId,
          });
      });
    },
    async list() {
      const [members, invitations] = await Promise.all([listMembers(pool), listInvitations(pool)]);
      return { members, invitations };
    },
  };
  return store satisfies AccessManagementPort & AccessDirectoryPort;
}
