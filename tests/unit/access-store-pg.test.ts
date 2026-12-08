import assert from "node:assert/strict";
import type { Pool, PoolClient } from "pg";
import { test } from "vitest";
import type { AuditTrail } from "../../src/features/audit/application/audit-trail.ts";
import type { AuditEvent } from "../../src/features/audit/domain/audit-event.ts";
import { createAccessStore } from "../../src/features/auth/adapters/store.ts";

type Reply = { rows: Record<string, unknown>[]; rowCount: number };
const none: Reply = { rows: [], rowCount: 0 };
const one = (row: Record<string, unknown>): Reply => ({ rows: [row], rowCount: 1 });

function harness(replies: Array<[RegExp, Reply]>, failAudit = false) {
  const statements: string[] = [];
  const params: unknown[][] = [];
  const events: AuditEvent[] = [];
  let released = 0;
  const run = async (sql: string, values: unknown[] = []) => {
    statements.push(sql);
    params.push(values);
    return replies.find(([pattern]) => pattern.test(sql))?.[1] ?? none;
  };
  const client = {
    query: run,
    release: () => {
      released += 1;
    },
  };
  const pool = { query: run, connect: async () => client } as unknown as Pool;
  const audit: AuditTrail<PoolClient> = {
    requestId: () => "req-fixed-0001",
    record: async (_tx, event) => {
      if (failAudit) throw new Error("audit down");
      events.push(event);
    },
    tryRecord: async (event) => {
      events.push(event);
    },
    emailOf: async () => "someone@example.test",
    hasFurtherAccount: async () => false,
  };
  const store = createAccessStore(pool, "owner@example.test", audit as AuditTrail<PoolClient>);
  return { store, statements, params, events, released: () => released };
}

const verbs = (statements: string[]) => statements.map((sql) => sql.split(/\s/)[0]);

test("admission of the owner commits one membership row and one audit event", async () => {
  const h = harness([[/FROM "user"/, one({ email: "Owner@Example.test", emailVerified: true })]]);
  assert.equal(await h.store.admit("u1", null, "req-a"), true);
  assert.deepEqual(verbs(h.statements), ["BEGIN", "SELECT", "SELECT", "INSERT", "COMMIT"]);
  assert.deepEqual(h.params[3], ["u1", "owner"]);
  assert.deepEqual(
    h.events.map((e) => e.action),
    ["admission"],
  );
  assert.equal(h.released(), 1);
});

test("an unverified identity is refused with a rollback and a denial row", async () => {
  const h = harness([[/FROM "user"/, one({ email: "x@example.test", emailVerified: false })]]);
  assert.equal(await h.store.admit("u1", null, "req-a"), false);
  assert.deepEqual(verbs(h.statements), ["BEGIN", "SELECT", "ROLLBACK"]);
  assert.deepEqual(
    h.events.map((e) => e.action),
    ["denial"],
  );
  assert.equal(h.released(), 1);
});

test("a viewer needs a token and the invitation is consumed before the member is written", async () => {
  const identity: [RegExp, Reply] = [
    /FROM "user"/,
    one({ email: "Viewer@Example.test", emailVerified: true }),
  ];
  const missing = harness([identity]);
  assert.equal(await missing.store.admit("u2", null, "req-a"), false);
  assert.ok(!missing.statements.some((sql) => sql.startsWith("INSERT")));

  const spent = harness([identity]);
  assert.equal(await spent.store.admit("u2", "token", "req-a"), false);
  assert.deepEqual(verbs(spent.statements), ["BEGIN", "SELECT", "SELECT", "UPDATE", "ROLLBACK"]);

  const valid = harness([identity, [/UPDATE backoffice_invitation/, one({ id: "i1" })]]);
  assert.equal(await valid.store.admit("u2", "token", "req-a"), true);
  assert.deepEqual(valid.params[3]?.[1], "viewer@example.test");
  assert.deepEqual(verbs(valid.statements), [
    "BEGIN",
    "SELECT",
    "SELECT",
    "UPDATE",
    "INSERT",
    "COMMIT",
  ]);
});

test("an active member is admitted without writing", async () => {
  const h = harness([
    [/FROM "user"/, one({ email: "v@example.test", emailVerified: true })],
    [/FROM backoffice_member WHERE user_id/, one({ role: "viewer", revoked_at: null })],
  ]);
  assert.equal(await h.store.admit("u2", null, "req-a"), true);
  assert.deepEqual(verbs(h.statements), ["BEGIN", "SELECT", "SELECT", "COMMIT"]);
  assert.deepEqual(h.events, []);
});

test("invite and revoke recheck the owner first and roll back on any failure", async () => {
  const denied = harness([]);
  await assert.rejects(denied.store.invite("u9", "a@example.test", "req-a"), /Access denied/);
  assert.deepEqual(verbs(denied.statements), ["BEGIN", "SELECT", "ROLLBACK"]);
  assert.equal(denied.released(), 1);

  const owner: [RegExp, Reply] = [/FOR UPDATE OF m/, one({ email: "owner@example.test" })];
  const invited = harness([owner]);
  const token = await invited.store.invite("u1", "New@Example.test", "req-a");
  assert.match(token, /^[a-f0-9]{64}$/);
  assert.equal(invited.params[2]?.[1], "new@example.test");
  assert.notEqual(invited.params[2]?.[2], token);
  assert.deepEqual(verbs(invited.statements), ["BEGIN", "SELECT", "INSERT", "COMMIT"]);

  const refused = harness([owner]);
  await assert.rejects(refused.store.revoke("u1", "u2", "member", "req-a"), /cannot be revoked/);
  assert.deepEqual(verbs(refused.statements), ["BEGIN", "SELECT", "UPDATE", "ROLLBACK"]);
});

test("revoking a member ends their sessions and audits the database id", async () => {
  const h = harness([
    [/FOR UPDATE OF m/, one({ email: "owner@example.test" })],
    [/UPDATE backoffice_member/, one({ user_id: "u2" })],
  ]);
  await h.store.revoke("u1", "u2", "member", "req-a");
  assert.deepEqual(verbs(h.statements), ["BEGIN", "SELECT", "UPDATE", "DELETE", "COMMIT"]);
  assert.deepEqual(
    h.events.map((e) => [e.action, e.subjectId]),
    [["revoke-member", "u2"]],
  );
});

test("an unknown invitation revokes silently without an audit row", async () => {
  const h = harness([[/FOR UPDATE OF m/, one({ email: "owner@example.test" })]]);
  await h.store.revoke("u1", "missing", "invitation", "req-a");
  assert.deepEqual(h.events, []);
  assert.deepEqual(verbs(h.statements), ["BEGIN", "SELECT", "UPDATE", "COMMIT"]);
});

test("registration and role lookups read without a transaction", async () => {
  const h = harness([[/FROM backoffice_invitation/, one({ id: "i1" })]]);
  assert.equal(await h.store.mayRegister("a@example.test", true, "t"), true);
  assert.equal(await h.store.mayRegister("a@example.test", false, "t"), false);
  assert.equal(await h.store.mayRegister("a@example.test", true, null), false);
  assert.equal(await h.store.mayRegister("owner@example.test", true, null), true);
  assert.deepEqual(
    h.events.map((e) => e.subjectId),
    ["registration", "registration"],
  );
  assert.equal(await h.store.access({ id: "u", name: "n", email: "e" }), null);
});

test("a failed audit write rolls back and rethrows on admit, invite and revoke", async () => {
  const owner: [RegExp, Reply] = [/FOR UPDATE OF m/, one({ email: "owner@example.test" })];
  const admit = harness(
    [[/FROM "user"/, one({ email: "owner@example.test", emailVerified: true })]],
    true,
  );
  await assert.rejects(admit.store.admit("u1", null, "req-a"), /audit down/);
  assert.equal(verbs(admit.statements).at(-1), "ROLLBACK");
  assert.equal(admit.released(), 1);

  const invite = harness([owner], true);
  await assert.rejects(invite.store.invite("u1", "a@example.test", "req-a"), /audit down/);
  assert.equal(verbs(invite.statements).at(-1), "ROLLBACK");
  assert.equal(invite.released(), 1);

  const revoke = harness([owner, [/UPDATE backoffice_member/, one({ user_id: "u2" })]], true);
  await assert.rejects(revoke.store.revoke("u1", "u2", "member", "req-a"), /audit down/);
  assert.equal(verbs(revoke.statements).at(-1), "ROLLBACK");
  assert.equal(revoke.released(), 1);
});

test("member revocation targets viewers only and deletes that user's sessions", async () => {
  const h = harness([
    [/FOR UPDATE OF m/, one({ email: "owner@example.test" })],
    [/UPDATE backoffice_member/, one({ user_id: "u2" })],
  ]);
  await h.store.revoke("u1", "u2", "member", "req-a");
  const update = h.statements.findIndex((sql) => sql.startsWith("UPDATE backoffice_member"));
  assert.match(h.statements[update] ?? "", /role='viewer'/);
  assert.deepEqual(h.params[update], ["u2"]);
  const del = h.statements.findIndex((sql) => sql.startsWith("DELETE FROM session"));
  assert.deepEqual(h.params[del], ["u2"]);
});

test("a revoked owner is re-admitted by the upsert that clears revoked_at", async () => {
  const h = harness([
    [/FROM "user"/, one({ email: "owner@example.test", emailVerified: true })],
    [/FROM backoffice_member WHERE user_id/, one({ role: "owner", revoked_at: new Date() })],
  ]);
  assert.equal(await h.store.admit("u1", null, "req-a"), true);
  const upsert = h.statements.findIndex((sql) => sql.includes("ON CONFLICT(user_id)"));
  assert.match(h.statements[upsert] ?? "", /revoked_at=NULL/);
  assert.deepEqual(h.params[upsert], ["u1", "owner"]);
});

test("a failed rollback does not hide the original error and discards the connection", async () => {
  let released: unknown;
  const client = {
    query: async (sql: string) => {
      if (sql === "ROLLBACK") throw new Error("rollback failed");
      if (sql.includes("FOR UPDATE OF m")) throw new Error("original");
      return none;
    },
    release: (value?: boolean) => {
      released = value;
    },
  };
  const pool = { query: async () => none, connect: async () => client } as unknown as Pool;
  const store = createAccessStore(pool, "owner@example.test", {
    requestId: () => "req-fixed-0001",
  } as unknown as AuditTrail<PoolClient>);
  await assert.rejects(store.invite("u1", "a@example.test", "req-a"), /original/);
  assert.equal(released, true);
});
