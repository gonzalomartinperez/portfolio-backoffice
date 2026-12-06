import type { PoolClient } from "pg";

/** Ends every session of a user; used when a member is revoked so access stops at once. */
export async function deleteSessionsOf(client: PoolClient, userId: string): Promise<void> {
  await client.query('DELETE FROM session WHERE "userId"=$1', [userId]);
}
