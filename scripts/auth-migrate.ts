import { readFile } from "node:fs/promises";
import { getMigrations } from "better-auth/db/migration";
import { readAuthConfiguration } from "../src/server/auth/config.ts";
import { createAuthRuntime } from "../src/server/auth/runtime.ts";
import { applyMigrations, readMigrations, withMigrationLock } from "../src/server/db/migrate.ts";

let runtime: ReturnType<typeof createAuthRuntime> | undefined;
try {
  const args = process.argv.slice(2);
  if (args.some((argument) => argument !== "--project-grants"))
    throw new Error("Unknown authentication migration option");
  runtime = createAuthRuntime(readAuthConfiguration(process.env));
  const { pool, options } = runtime;
  const client = await pool.connect();
  let failed = false;
  try {
    // One lock around Better Auth's schema, the ledgered IAM files and the grants, so two deploys
    // never interleave any of the three steps.
    const report = await withMigrationLock(client, async () => {
      await (await getMigrations(options)).runMigrations();
      const result = await applyMigrations(client, await readMigrations());
      if (args.includes("--project-grants")) {
        // Not part of the ledger: it resets the runtime grants and is meant to be re-applied.
        await client.query("BEGIN");
        try {
          await client.query(
            await readFile(new URL("../migrations/runtime-grants.sql", import.meta.url), "utf8"),
          );
          await client.query("COMMIT");
        } catch (error) {
          await client.query("ROLLBACK");
          throw error;
        }
      }
      return result;
    });
    // Counts only: ids and SQL never reach the logs.
    console.log(
      `Migrations: ${report.applied.length} applied, ${report.skipped.length} already applied, ${report.unknown.length} newer than this release.`,
    );
  } catch (error) {
    failed = true;
    throw error;
  } finally {
    // A connection that failed mid-run may still hold the lock: close it instead of pooling it.
    client.release(failed);
  }
  console.log("Authentication schema is ready.");
} catch {
  console.error("Authentication migration failed; inspect configuration and database access.");
  process.exitCode = 1;
} finally {
  await runtime?.pool.end();
}
