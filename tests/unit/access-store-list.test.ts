import assert from "node:assert/strict";
import type { Pool, PoolClient } from "pg";
import { test } from "vitest";
import type { AuditTrail } from "../../src/features/audit/application/audit-trail.ts";
import { createAccessStore } from "../../src/features/auth/adapters/store.ts";

// list() maps database rows to the domain records the use case and the page consume.
test("list maps snake_case rows to camelCase domain records and types the role", async () => {
  const revoked = new Date("2026-12-01T00:00:00Z");
  const expires = new Date("2026-12-09T00:00:00Z");
  const pool = {
    async query(sql: string) {
      return sql.includes("backoffice_member")
        ? {
            rows: [
              { id: "u1", email: "owner@example.test", role: "owner", revoked_at: null },
              { id: "u2", email: "viewer@example.test", role: "viewer", revoked_at: revoked },
            ],
          }
        : {
            rows: [
              {
                id: "i1",
                email: "new@example.test",
                expires_at: expires,
                consumed_at: null,
                revoked_at: null,
              },
            ],
          };
    },
  } as unknown as Pool;
  const store = createAccessStore(pool, "owner@example.test", {} as AuditTrail<PoolClient>);
  assert.deepEqual(await store.list(), {
    members: [
      { id: "u1", email: "owner@example.test", role: "owner", revokedAt: null },
      { id: "u2", email: "viewer@example.test", role: "viewer", revokedAt: revoked },
    ],
    invitations: [
      {
        id: "i1",
        email: "new@example.test",
        expiresAt: expires,
        consumedAt: null,
        revokedAt: null,
      },
    ],
  });
});
