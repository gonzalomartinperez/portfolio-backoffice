import type { PoolClient } from "pg";
import { consumeInvitation } from "./invitation-store.ts";
import { hasActiveMembership, lockVerifiedIdentity, upsertMember } from "./membership-store.ts";

export type Admission =
  | { kind: "refused" }
  | { kind: "existing" }
  | { kind: "admitted"; email: string };

async function mayJoin(
  client: PoolClient,
  isOwner: boolean,
  token: string | null,
  email: string,
): Promise<boolean> {
  if (isOwner) return true;
  return token ? consumeInvitation(client, token, email) : false;
}

/**
 * The admission decision inside the caller's transaction: only a provider-verified identity, and
 * only the configured owner or the holder of a valid single-use invitation, becomes a member. An
 * existing active member is left untouched. The caller rolls back on `refused` and writes the
 * audit row on `admitted`.
 */
export async function admitIdentity(
  client: PoolClient,
  ownerEmail: string,
  userId: string,
  token: string | null,
): Promise<Admission> {
  const identity = await lockVerifiedIdentity(client, userId);
  if (!identity) return { kind: "refused" };
  if (await hasActiveMembership(client, userId)) return { kind: "existing" };
  const isOwner = identity.email.toLowerCase() === ownerEmail;
  if (!(await mayJoin(client, isOwner, token, identity.email))) return { kind: "refused" };
  await upsertMember(client, userId, isOwner ? "owner" : "viewer");
  return { kind: "admitted", email: identity.email };
}
