import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

// The forward-only migration runner behind `scripts/auth-migrate.ts`. Files live in `migrations/`
// as `NNNN_name.sql` and are listed here with literal URLs so the runtime trace (nft) copies each
// one into the image; `tests/unit/migrate.test.ts` fails when this list and the directory differ.
// This module must stay free of "server-only" and Next imports: it runs as a plain Node script.
export const MIGRATION_FILES: readonly URL[] = [
  new URL("../../../migrations/0001_access.sql", import.meta.url),
  new URL("../../../migrations/0002_audit.sql", import.meta.url),
];

// Held for the whole run so two deploys, or a deploy and a manual run, never interleave.
export const MIGRATION_LOCK_ID = 183542029;

export interface Migration {
  id: string;
  sql: string;
}

export interface Queryable {
  query<Row = Record<string, unknown>>(
    text: string,
    values?: unknown[],
  ): Promise<{ rows: Row[]; rowCount: number | null }>;
}

export interface MigrationReport {
  applied: string[];
  skipped: string[];
  // Recorded by a newer release and unknown to this one (expand/contract keeps this safe).
  unknown: string[];
}

const ID = /^(\d{4})_[a-z][a-z0-9_]*$/;

// Line endings and a byte-order mark are normalized first, so a checkout with autocrlf or an editor
// that adds a BOM does not look like an edited migration.
export const checksum = (sql: string): string =>
  createHash("sha256")
    .update(sql.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n"))
    .digest("hex");

export async function readMigrations(
  files: readonly URL[] = MIGRATION_FILES,
  read: (file: URL) => Promise<string> = (file) => readFile(file, "utf8"),
): Promise<Migration[]> {
  const migrations = await Promise.all(
    files.map(async (file) => ({
      id: (file.pathname.split("/").pop() ?? "").replace(/\.sql$/, ""),
      sql: await read(file),
    })),
  );
  return validateMigrations(migrations);
}

/** Ids are `NNNN_name`, unique, strictly increasing and gap-free from 0001. */
export function validateMigrations(migrations: readonly Migration[]): Migration[] {
  const sorted = [...migrations].sort((a, b) => a.id.localeCompare(b.id));
  sorted.forEach((migration, index) => {
    const match = ID.exec(migration.id);
    if (!match || Number(match[1]) !== index + 1)
      throw new Error(`Migration ids must be gap-free NNNN_name from 0001: ${migration.id}`);
  });
  return sorted;
}

const LEDGER = `CREATE TABLE IF NOT EXISTS schema_migrations (
  id text PRIMARY KEY,
  checksum text NOT NULL,
  applied_at timestamptz NOT NULL DEFAULT now()
)`;

/**
 * Runs `work` while holding the migration advisory lock on `client` (one dedicated, direct
 * connection: a transaction-mode pooler would break a session lock). The lock is re-entrant per
 * session, so `applyMigrations` may be called inside. A failed unlock never replaces the error of
 * `work` and never turns a finished run into a failure: the server frees the lock with the session.
 */
export async function withMigrationLock<T>(client: Queryable, work: () => Promise<T>): Promise<T> {
  await client.query("SELECT pg_advisory_lock($1)", [MIGRATION_LOCK_ID]);
  try {
    return await work();
  } finally {
    await client.query("SELECT pg_advisory_unlock($1)", [MIGRATION_LOCK_ID]).catch(() => undefined);
  }
}

async function applyOne(client: Queryable, migration: Migration, sum: string): Promise<void> {
  await client.query("BEGIN");
  try {
    await client.query(migration.sql);
    await client.query("INSERT INTO schema_migrations (id, checksum) VALUES ($1, $2)", [
      migration.id,
      sum,
    ]);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}

async function readLedger(client: Queryable): Promise<Map<string, string>> {
  await client.query(LEDGER);
  const recorded = await client.query<{ id: string; checksum: string }>(
    "SELECT id, checksum FROM schema_migrations ORDER BY id",
  );
  return new Map(recorded.rows.map((row) => [row.id, row.checksum]));
}

async function applyPending(
  client: Queryable,
  ordered: readonly Migration[],
): Promise<MigrationReport> {
  const known = await readLedger(client);
  const report: MigrationReport = {
    applied: [],
    skipped: [],
    unknown: [...known.keys()].filter((id) => !ordered.some((m) => m.id === id)),
  };
  for (const migration of ordered) {
    const sum = checksum(migration.sql);
    const previous = known.get(migration.id);
    if (previous !== undefined && previous !== sum)
      throw new Error(`Applied migration was modified: ${migration.id}`);
    if (previous === undefined) await applyOne(client, migration, sum);
    (previous === undefined ? report.applied : report.skipped).push(migration.id);
  }
  return report;
}

/**
 * Applies the pending migrations in order, each in its own transaction together with its ledger
 * row. `client` must be one dedicated connection: the advisory lock is per session. An applied
 * migration whose file changed since is an error, never re-run. A database created by the
 * pre-ledger runner is handled because every migration is idempotent: the first run records them.
 */
export async function applyMigrations(
  client: Queryable,
  migrations: readonly Migration[],
): Promise<MigrationReport> {
  const ordered = validateMigrations(migrations);
  return withMigrationLock(client, () => applyPending(client, ordered));
}
