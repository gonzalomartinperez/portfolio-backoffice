import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { test } from "vitest";
import {
  applyMigrations,
  checksum,
  MIGRATION_FILES,
  MIGRATION_LOCK_ID,
  type Migration,
  type Queryable,
  readMigrations,
  validateMigrations,
  withMigrationLock,
} from "../../src/server/db/migrate.ts";

const migration = (id: string, sql = `SELECT '${id}'`): Migration => ({ id, sql });

// An in-memory stand-in for one dedicated connection: it records every statement and keeps the
// ledger, so the sequencing, locking and rollback rules are checked without a database.
function fakeClient(options: { recorded?: Record<string, string>; failOn?: string } = {}) {
  const log: string[] = [];
  const ledger = new Map(Object.entries(options.recorded ?? {}));
  let pending: Array<[string, string]> = [];
  const client: Queryable = {
    async query(text: string, values?: unknown[]) {
      log.push(text.trim().split("\n")[0] ?? "");
      if (text.startsWith("SELECT id, checksum"))
        return {
          rows: [...ledger].map(([id, sum]) => ({ id, checksum: sum })) as never,
          rowCount: 0,
        };
      if (text.startsWith("INSERT INTO schema_migrations"))
        pending.push([String(values?.[0]), String(values?.[1])]);
      if (text === "COMMIT") {
        for (const [id, sum] of pending) ledger.set(id, sum);
        pending = [];
      }
      if (text === "ROLLBACK") pending = [];
      if (options.failOn && text === options.failOn) throw new Error("boom");
      return { rows: [], rowCount: 0 };
    },
  };
  return { client, log, ledger };
}

test("the migration list matches the files on disk and the reported schema version", async () => {
  const onDisk = readdirSync(new URL("../../migrations/", import.meta.url))
    .filter((name) => name.endsWith(".sql") && name !== "runtime-grants.sql")
    .sort();
  assert.deepEqual(
    MIGRATION_FILES.map((file) => file.pathname.split("/").pop()),
    onDisk,
  );
  const migrations = await readMigrations();
  assert.deepEqual(
    migrations.map((m) => m.id),
    onDisk.map((name) => name.replace(/\.sql$/, "")),
  );
  for (const m of migrations) assert.ok(m.sql.length > 0, m.id);
});

test("ids must be NNNN_name, unique and gap-free from 0001", () => {
  assert.deepEqual(
    validateMigrations([migration("0002_b"), migration("0001_a")]).map((m) => m.id),
    ["0001_a", "0002_b"],
  );
  for (const ids of [
    ["0002_b"],
    ["0001_a", "0003_c"],
    ["0001_a", "0001_a"],
    ["001-access"],
    ["0001_Bad"],
    ["0001"],
    ["0001_a", "0002"],
  ])
    assert.throws(() => validateMigrations(ids.map((id) => migration(id))), /gap-free/, ids.join());
});

test("a fresh database applies every migration in order inside the advisory lock", async () => {
  const { client, log, ledger } = fakeClient();
  const list = [migration("0001_a"), migration("0002_b")];
  const report = await applyMigrations(client, list);
  assert.deepEqual(report, { applied: ["0001_a", "0002_b"], skipped: [], unknown: [] });
  assert.equal(log[0], "SELECT pg_advisory_lock($1)");
  assert.equal(log.at(-1), "SELECT pg_advisory_unlock($1)");
  assert.deepEqual(log.slice(3, 9), [
    "BEGIN",
    "SELECT '0001_a'",
    "INSERT INTO schema_migrations (id, checksum) VALUES ($1, $2)",
    "COMMIT",
    "BEGIN",
    "SELECT '0002_b'",
  ]);
  assert.equal(ledger.get("0001_a"), checksum("SELECT '0001_a'"));
  assert.equal(MIGRATION_LOCK_ID, 183542029);
});

test("from N-1: only the missing migration runs, and a second run does nothing", async () => {
  const first = migration("0001_a");
  const { client, ledger } = fakeClient({ recorded: { "0001_a": checksum(first.sql) } });
  const list = [first, migration("0002_b")];
  assert.deepEqual(await applyMigrations(client, list), {
    applied: ["0002_b"],
    skipped: ["0001_a"],
    unknown: [],
  });
  assert.equal(ledger.size, 2);
  assert.deepEqual(await applyMigrations(client, list), {
    applied: [],
    skipped: ["0001_a", "0002_b"],
    unknown: [],
  });
});

test("an applied migration whose file changed is refused, and the lock is still released", async () => {
  const { client, log } = fakeClient({ recorded: { "0001_a": "0".repeat(64) } });
  await assert.rejects(applyMigrations(client, [migration("0001_a")]), /was modified: 0001_a/);
  assert.equal(log.at(-1), "SELECT pg_advisory_unlock($1)");
  assert.equal(log.includes("BEGIN"), false);
});

test("a failing migration rolls back, records nothing and releases the lock", async () => {
  const { client, log, ledger } = fakeClient({ failOn: "SELECT '0002_b'" });
  await assert.rejects(applyMigrations(client, [migration("0001_a"), migration("0002_b")]), /boom/);
  assert.deepEqual([...ledger.keys()], ["0001_a"]);
  assert.ok(log.includes("ROLLBACK"));
  assert.equal(log.at(-1), "SELECT pg_advisory_unlock($1)");
});

test("ids recorded by a newer release are reported and left alone", async () => {
  const first = migration("0001_a");
  const { client } = fakeClient({
    recorded: { "0001_a": checksum(first.sql), "0002_future": "x" },
  });
  assert.deepEqual(await applyMigrations(client, [first]), {
    applied: [],
    skipped: ["0001_a"],
    unknown: ["0002_future"],
  });
});

test("checksums ignore line endings and a byte-order mark", () => {
  assert.equal(checksum("A\nB\n"), checksum("A\r\nB\r\n"));
  assert.equal(checksum("A\n"), checksum("\uFEFFA\n"));
  assert.notEqual(checksum("A\n"), checksum("B\n"));
});

test("a failing unlock never replaces the error of the work or fails a finished run", async () => {
  const failing: Queryable = {
    async query(text: string) {
      if (text.includes("pg_advisory_unlock")) throw new Error("connection lost");
      return { rows: [], rowCount: 0 };
    },
  };
  assert.equal(await withMigrationLock(failing, async () => "done"), "done");
  await assert.rejects(
    withMigrationLock(failing, async () => {
      throw new Error("real cause");
    }),
    /real cause/,
  );
});

test("the lock is held while the work runs and released afterwards", async () => {
  const { client, log } = fakeClient();
  await withMigrationLock(client, async () => {
    log.push("work");
  });
  assert.deepEqual(log, ["SELECT pg_advisory_lock($1)", "work", "SELECT pg_advisory_unlock($1)"]);
});
