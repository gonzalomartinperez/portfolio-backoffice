import type { PoolClient } from "pg";
import type { Access, AccessUser, MemberRecord } from "#features/auth/domain/access.ts";
import type { Queryable } from "./queryable.ts";

/** Locks the acting owner's membership row and returns their email, or refuses. */
export async function lockOwner(client: PoolClient, actorId: string): Promise<string> {
  const actor = await client.query<{ email: string }>(
    "SELECT u.email FROM backoffice_member m JOIN \"user\" u ON u.id=m.user_id WHERE m.user_id=$1 AND m.role='owner' AND m.revoked_at IS NULL FOR UPDATE OF m",
    [actorId],
  );
  if (actor.rowCount !== 1 || !actor.rows[0]) throw new Error("Access denied");
  return actor.rows[0].email;
}

/** Locks the user row; only a provider-verified identity may be admitted. */
export async function lockVerifiedIdentity(
  client: PoolClient,
  userId: string,
): Promise<{ email: string } | null> {
  const user = await client.query<{ email: string; emailVerified: boolean }>(
    'SELECT email, "emailVerified" FROM "user" WHERE id=$1 FOR UPDATE',
    [userId],
  );
  const identity = user.rows[0];
  return identity?.emailVerified ? { email: identity.email } : null;
}

export async function hasActiveMembership(client: PoolClient, userId: string): Promise<boolean> {
  const existing = await client.query<{ revoked_at: Date | null }>(
    "SELECT role, revoked_at FROM backoffice_member WHERE user_id=$1",
    [userId],
  );
  return !!existing.rows[0] && !existing.rows[0].revoked_at;
}

export async function upsertMember(
  client: PoolClient,
  userId: string,
  role: Access["role"],
): Promise<void> {
  await client.query(
    "INSERT INTO backoffice_member(user_id,role) VALUES($1,$2) ON CONFLICT(user_id) DO UPDATE SET role=EXCLUDED.role,revoked_at=NULL",
    [userId, role],
  );
}

/** Revokes a viewer and returns their id; owners and unknown ids are refused. */
export async function revokeViewer(client: PoolClient, userId: string): Promise<string> {
  const result = await client.query<{ user_id: string }>(
    "UPDATE backoffice_member SET revoked_at=now() WHERE user_id=$1 AND role='viewer' RETURNING user_id",
    [userId],
  );
  const revoked = result.rows[0]?.user_id;
  if (result.rowCount !== 1 || !revoked) throw new Error("Member cannot be revoked");
  return revoked;
}

export async function roleOf(db: Queryable, user: AccessUser): Promise<Access | null> {
  const result = await db.query<{ role: unknown }>(
    "SELECT role FROM backoffice_member WHERE user_id=$1 AND revoked_at IS NULL",
    [user.id],
  );
  const role = result.rows[0]?.role;
  return role === "owner" || role === "viewer" ? { user, role } : null;
}

export async function listMembers(db: Queryable): Promise<MemberRecord[]> {
  const result = await db.query<{
    id: string;
    email: string;
    role: string;
    revoked_at: Date | null;
  }>(
    'SELECT u.id,u.email,m.role,m.revoked_at FROM backoffice_member m JOIN "user" u ON u.id=m.user_id ORDER BY m.created_at',
  );
  return result.rows.map((row) => ({
    id: row.id,
    email: row.email,
    role: row.role === "owner" ? ("owner" as const) : ("viewer" as const),
    revokedAt: row.revoked_at,
  }));
}
