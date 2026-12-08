import assert from "node:assert/strict";
import { test } from "vitest";
import { listAccess } from "../../src/features/auth/application/list-access.ts";
import {
  type Access,
  type InvitationRecord,
  invitationStatus,
} from "../../src/features/auth/domain/access.ts";

const now = new Date("2026-12-06T12:00:00Z");
const owner: Access = {
  user: { id: "o", name: "Owner", email: "owner@example.test" },
  role: "owner",
};
const invitation = (overrides: Partial<InvitationRecord> = {}): InvitationRecord => ({
  id: "i1",
  email: "new@example.test",
  expiresAt: new Date("2026-12-07T12:00:00Z"),
  consumedAt: null,
  revokedAt: null,
  ...overrides,
});

test("invitation status keeps the order used, revoked, expired, pending", () => {
  const past = new Date("2026-12-01T00:00:00Z");
  const expired = new Date("2026-12-05T00:00:00Z");
  assert.equal(invitationStatus(invitation(), now), "pending");
  assert.equal(invitationStatus(invitation({ expiresAt: expired }), now), "expired");
  assert.equal(invitationStatus(invitation({ revokedAt: past }), now), "revoked");
  assert.equal(invitationStatus(invitation({ consumedAt: past }), now), "used");
  assert.equal(
    invitationStatus(invitation({ consumedAt: past, revokedAt: past, expiresAt: expired }), now),
    "used",
  );
  assert.equal(
    invitationStatus(invitation({ revokedAt: past, expiresAt: expired }), now),
    "revoked",
  );
  // The expiry instant itself is still pending: only a strictly earlier expiry is expired.
  assert.equal(invitationStatus(invitation({ expiresAt: now }), now), "pending");
});

test("listAccess refuses a viewer without touching the port", async () => {
  let reads = 0;
  const port = {
    async list() {
      reads += 1;
      return { members: [], invitations: [] };
    },
  };
  assert.deepEqual(await listAccess({ ...owner, role: "viewer" }, port, now), {
    kind: "forbidden",
  });
  assert.equal(reads, 0);
});

test("listAccess annotates invitations and reports storage failure as unavailable", async () => {
  const members = [
    { id: "o", email: "owner@example.test", role: "owner" as const, revokedAt: null },
  ];
  const listing = await listAccess(
    owner,
    { list: async () => ({ members, invitations: [invitation()] }) },
    now,
  );
  assert.deepEqual(listing, {
    kind: "available",
    members,
    invitations: [{ ...invitation(), status: "pending" }],
  });
  assert.deepEqual(
    await listAccess(
      owner,
      {
        list: async () => {
          throw new Error("down");
        },
      },
      now,
    ),
    { kind: "unavailable" },
  );
});
