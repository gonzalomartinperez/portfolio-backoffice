import assert from "node:assert/strict";
import type { Pool, PoolClient } from "pg";
import { test } from "vitest";
import type { AuditTrail } from "../../src/features/audit/application/audit-trail.ts";
import { createAccessStore } from "../../src/features/auth/adapters/store.ts";

type Reply = { rows?: unknown[]; rowCount?: number } | Error;

/** Scripted client: replies are matched by a leading SQL fragment, every statement is logged. */
function harness(replies: Record<string, Reply>) {
  const log: string[] = [];
  let released = 0;
  const audited: unknown[] = [];
  const client = {
    async query(sql: string) {
      log.push(sql.split(/[ (]/)[0] === "UPDATE" ? sql.slice(0, 30) : sql.slice(0, 22));
      const key = Object.keys(replies).find((fragment) => sql.includes(fragment));
      const reply = key ? replies[key] : { rows: [], rowCount: 0 };
      if (reply instanceof Error) throw reply;
      return { rows: reply?.rows ?? [], rowCount: reply?.rowCount ?? reply?.rows?.length ?? 0 };
    },
    release() {
      released += 1;
    },
  };
  const pool = { connect: async () => client } as unknown as Pool;
  const audit = {
    requestId: () => "req",
    record: async (_client: unknown, event: unknown) => {
      audited.push(event);
    },
    tryRecord: async (event: unknown) => {
      audited.push(event);
    },
    emailOf: async () => "x@example.com",
  } as unknown as AuditTrail<PoolClient>;
  return {
    store: createAccessStore(pool, "owner@example.com", audit),
    log,
    audited,
    released: () => released,
  };
}
const lastStatements = (log: string[]) =>
  log.filter((sql) => ["BEGIN", "COMMIT", "ROLLBACK"].includes(sql));
const user = (email: string, emailVerified = true) => ({
  'SELECT email, "emailVerified"': { rows: [{ email, emailVerified }] },
});

test("an unverified identity is rolled back and denied", async () => {
  const h = harness(user("a@example.com", false));
  assert.equal(await h.store.admit("u1", null, "r"), false);
  assert.deepEqual(lastStatements(h.log), ["BEGIN", "ROLLBACK"]);
  assert.equal(h.released(), 1);
  assert.equal((h.audited[0] as { action: string }).action, "denial");
});
test("an unknown user row is denied", async () => {
  const h = harness({ 'SELECT email, "emailVerified"': { rows: [] } });
  assert.equal(await h.store.admit("u1", null, "r"), false);
  assert.deepEqual(lastStatements(h.log), ["BEGIN", "ROLLBACK"]);
});
test("an active member is admitted without writing or auditing", async () => {
  const h = harness({
    ...user("a@example.com"),
    "SELECT role, revoked_at": { rows: [{ role: "viewer", revoked_at: null }] },
  });
  assert.equal(await h.store.admit("u1", null, "r"), true);
  assert.deepEqual(lastStatements(h.log), ["BEGIN", "COMMIT"]);
  assert.equal(h.audited.length, 0);
  assert.equal(h.released(), 1);
});
test("a non-owner without a token is denied", async () => {
  const h = harness(user("a@example.com"));
  assert.equal(await h.store.admit("u1", null, "r"), false);
  assert.deepEqual(lastStatements(h.log), ["BEGIN", "ROLLBACK"]);
});
test("a non-owner with an unusable invitation is denied", async () => {
  const h = harness({
    ...user("a@example.com"),
    "UPDATE backoffice_invitation": { rows: [], rowCount: 0 },
  });
  assert.equal(await h.store.admit("u1", "token", "r"), false);
  assert.deepEqual(lastStatements(h.log), ["BEGIN", "ROLLBACK"]);
});
test("a non-owner with a valid invitation is admitted and audited", async () => {
  const h = harness({
    ...user("a@example.com"),
    "UPDATE backoffice_invitation": { rows: [{ id: "i" }], rowCount: 1 },
  });
  assert.equal(await h.store.admit("u1", "token", "r"), true);
  assert.deepEqual(lastStatements(h.log), ["BEGIN", "COMMIT"]);
  assert.ok(h.log.some((sql) => sql.startsWith("INSERT INTO backoffice")));
  assert.deepEqual(h.audited, [
    {
      action: "admission",
      subjectId: "u1",
      actorId: "u1",
      identity: { email: "a@example.com" },
      requestId: "r",
    },
  ]);
});
test("the owner is admitted without an invitation, whatever the email case", async () => {
  const h = harness(user("Owner@Example.com"));
  assert.equal(await h.store.admit("u1", null, "r"), true);
  assert.equal(
    h.log.some((sql) => sql.startsWith("UPDATE backoffice_invitation")),
    false,
  );
  assert.deepEqual(lastStatements(h.log), ["BEGIN", "COMMIT"]);
});
test("a database failure rolls back, releases and rethrows", async () => {
  const boom = new Error("boom");
  const h = harness({ ...user("Owner@Example.com"), "INSERT INTO backoffice_member": boom });
  await assert.rejects(h.store.admit("u1", null, "r"), boom);
  assert.deepEqual(lastStatements(h.log), ["BEGIN", "ROLLBACK"]);
  assert.equal(h.released(), 1);
});
