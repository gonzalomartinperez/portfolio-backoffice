import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import type { InvitationRecord } from "#features/auth/domain/access.ts";
import type { Queryable } from "./queryable.ts";

/** Only this digest is stored, never the bearer token itself. */
const digest = (token: string) => createHash("sha256").update(token).digest("hex");

/** Stores a 48-hour invitation and returns its id and the one-time token (32 random bytes). */
export async function createInvitation(
  client: PoolClient,
  email: string,
  createdBy: string,
): Promise<{ id: string; token: string }> {
  const token = randomBytes(32).toString("hex");
  const id = randomUUID();
  await client.query(
    "INSERT INTO backoffice_invitation(id,email,token_hash,created_by,expires_at) VALUES($1,$2,$3,$4,now()+interval '48 hours')",
    [id, email.toLowerCase(), digest(token), createdBy],
  );
  return { id, token };
}

/** Read-only check used before an account exists. */
export async function isOpenInvitation(
  db: Queryable,
  token: string,
  email: string,
): Promise<boolean> {
  const result = await db.query(
    "SELECT id FROM backoffice_invitation WHERE token_hash=$1 AND email=$2 AND expires_at>now() AND consumed_at IS NULL AND revoked_at IS NULL",
    [digest(token), email.toLowerCase()],
  );
  return result.rowCount === 1;
}

/** Atomic single use: true only for the one caller that flips `consumed_at`. */
export async function consumeInvitation(
  client: PoolClient,
  token: string,
  email: string,
): Promise<boolean> {
  const result = await client.query(
    "UPDATE backoffice_invitation SET consumed_at=now() WHERE token_hash=$1 AND email=$2 AND expires_at>now() AND consumed_at IS NULL AND revoked_at IS NULL RETURNING id",
    [digest(token), email.toLowerCase()],
  );
  return result.rowCount === 1;
}

/** Returns the identifier the database revoked, or undefined for an unknown invitation. */
export async function revokeInvitation(
  client: PoolClient,
  invitationId: string,
): Promise<string | undefined> {
  const result = await client.query<{ id: string }>(
    "UPDATE backoffice_invitation SET revoked_at=now() WHERE id=$1 RETURNING id",
    [invitationId],
  );
  return result.rows[0]?.id;
}

export async function listInvitations(db: Queryable): Promise<InvitationRecord[]> {
  const result = await db.query<{
    id: string;
    email: string;
    expires_at: Date;
    consumed_at: Date | null;
    revoked_at: Date | null;
  }>(
    "SELECT id,email,expires_at,consumed_at,revoked_at FROM backoffice_invitation ORDER BY created_at DESC LIMIT 100",
  );
  return result.rows.map((row) => ({
    id: row.id,
    email: row.email,
    expiresAt: row.expires_at,
    consumedAt: row.consumed_at,
    revokedAt: row.revoked_at,
  }));
}
