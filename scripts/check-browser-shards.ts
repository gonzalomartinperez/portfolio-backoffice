// Proves that a sharded Playwright run executed exactly the tests it was assigned and that the
// shards together cover the unsharded suite (PBO-M5 CI duration). Inputs are Playwright JSON
// reports: `playwright test --list --reporter=json` (expected) and `playwright merge-reports
// --reporter=json` over the shard's blob report (executed). Only test identities are read.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { errorMessage, field, list, record, text } from "./json.ts";

// Dependency projects run in every shard by design (Playwright includes them), so they are not
// part of the partition.
const supportProjects = new Set(["setup", "cleanup"]);

/**
 * `listed` reads a `--list` report and drops tests declared skipped; `executed` reads a merged
 * run report and keeps only tests with at least one result that is not `skipped`, so a test that
 * never ran (or was skipped at runtime) is reported as missing.
 */
export function testIds(report: unknown, kind: "listed" | "executed" = "listed"): Set<string> {
  const ids = new Set<string>();
  const visit = (suite: unknown): void => {
    for (const spec of list(field(suite, "specs") ?? [])) {
      for (const test of list(field(spec, "tests") ?? [])) {
        const project = text(field(test, "projectName"));
        if (supportProjects.has(project)) continue;
        if (kind === "listed" && field(test, "expectedStatus") === "skipped") continue;
        if (
          kind === "executed" &&
          !list(field(test, "results") ?? []).some(
            (result) => field(result, "status") !== "skipped",
          )
        )
          continue;
        const where = `${text(field(spec, "file"))}:${String(field(spec, "line"))}`;
        ids.add(`${project} | ${where} | ${text(field(spec, "title"))}`);
      }
    }
    for (const child of list(field(suite, "suites") ?? [])) visit(child);
  };
  for (const suite of list(field(record(report), "suites") ?? [])) visit(suite);
  return ids;
}

export interface Difference {
  missing: string[];
  unexpected: string[];
}

export function compare(expected: Set<string>, actual: Set<string>): Difference {
  return {
    missing: [...expected].filter((id) => !actual.has(id)).sort(),
    unexpected: [...actual].filter((id) => !expected.has(id)).sort(),
  };
}

// Shards must be disjoint and their union must equal the unsharded list.
export function partition(full: Set<string>, shards: Set<string>[]): Difference {
  const union = new Set<string>();
  const duplicated = new Set<string>();
  for (const shard of shards)
    for (const id of shard) {
      if (union.has(id)) duplicated.add(id);
      union.add(id);
    }
  const difference = compare(full, union);
  return {
    missing: difference.missing,
    unexpected: [...difference.unexpected, ...[...duplicated].map((id) => `duplicated: ${id}`)],
  };
}

const read = (path: string, kind: "listed" | "executed" = "listed"): Set<string> =>
  testIds(JSON.parse(readFileSync(path, "utf8")), kind);

function report(label: string, difference: Difference, total: number): number {
  // An empty suite means a filter or parsing mistake, never success.
  if (total === 0) {
    console.error(`${label}: no tests listed`);
    return 1;
  }
  const problems = [...difference.missing.map((id) => `missing: ${id}`), ...difference.unexpected];
  for (const problem of problems.slice(0, 20)) console.error(problem);
  if (problems.length > 0) {
    console.error(`${label}: ${problems.length} difference(s) over ${total} tests`);
    return 1;
  }
  console.log(`${label}: ${total} tests, no difference`);
  return 0;
}

export function main(argv: string[]): number {
  const [mode, ...paths] = argv;
  if (mode === "executed" && paths.length === 2) {
    const [expected, executed] = paths.map((path) => read(path ?? ""));
    return report(
      "executed",
      compare(expected ?? new Set(), executed ?? new Set()),
      expected?.size ?? 0,
    );
  }
  if (mode === "partition" && paths.length >= 2) {
    const [full, ...shards] = paths.map((path) => read(path));
    return report("partition", partition(full ?? new Set(), shards), full?.size ?? 0);
  }
  console.error(
    "usage: check-browser-shards.ts executed <expected.json> <executed.json>\n" +
      "       check-browser-shards.ts partition <full.json> <shard.json>...",
  );
  return 2;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error(errorMessage(error));
    process.exitCode = 1;
  }
}
