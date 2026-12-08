import type { Pool, PoolClient } from "pg";
import { log } from "#server/log.ts";
import type { AuditTrail } from "../application/audit-trail.ts";
import type { AuditEvent } from "../domain/audit-event.ts";
import { actorHash } from "./actor-hash.ts";
import { requestIdFrom } from "./request-id.ts";

type Queryable = Pick<Pool | PoolClient, "query">;

export function createAuditTrail(pool: Pool, secret: string): AuditTrail<Queryable> {
  const insert = async (db: Queryable, event: AuditEvent): Promise<void> => {
    await db.query(
      "INSERT INTO backoffice_access_audit(actor_id,action,subject_id,request_id,actor_hash) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING",
      [
        event.actorId ?? null,
        event.action,
        event.subjectId,
        event.requestId,
        event.identity ? actorHash(secret, event.identity) : null,
      ],
    );
  };
  return {
    requestId: requestIdFrom,
    /** Writes inside the caller's transaction; failures roll that transaction back. */
    record: insert,
    /**
     * Best effort for events that must never change an access decision (denials, sign-in,
     * link, sign-out): a failed write is logged without detail and swallowed.
     */
    async tryRecord(event: AuditEvent): Promise<void> {
      try {
        await insert(pool, event);
      } catch {
        log.error("audit write failed", { component: "audit" });
      }
    },
    async emailOf(userId: string): Promise<string | undefined> {
      try {
        const result = await pool.query<{ email: string }>('SELECT email FROM "user" WHERE id=$1', [
          userId,
        ]);
        return result.rows[0]?.email;
      } catch {
        log.error("audit identity lookup failed", { component: "audit" });
        return undefined;
      }
    },
    /** True when the user holds a second or later account, which makes a new one a link. */
    async hasFurtherAccount(userId: string): Promise<boolean> {
      try {
        const result = await pool.query<{ total: string }>(
          'SELECT count(*) AS total FROM account WHERE "userId"=$1',
          [userId],
        );
        return Number(result.rows[0]?.total ?? 0) > 1;
      } catch {
        log.error("audit account lookup failed", { component: "audit" });
        return false;
      }
    },
  };
}
