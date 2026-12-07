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

function* specsOf(suite: unknown): Generator<unknown> {
  yield* list(field(suite, "specs") ?? []);
  for (const child of list(field(suite, "suites") ?? [])) yield* specsOf(child);
}

function counts(test: unknown, kind: "listed" | "executed"): boolean {
  if (supportProjects.has(text(field(test, "projectName")))) return false;
  if (kind === "listed") return field(test, "expectedStatus") !== "skipped";
  const results = list(field(test, "results") ?? []);
  if (results.some((result) => field(result, "status") !== "skipped")) return true;
  // A test that started and then skipped itself (test.skip(condition) inside the body) did run
  // far enough to be recorded and annotated; a test that never ran has no result at all.
  const annotations = list(field(test, "annotations") ?? []);
  return results.length > 0 && annotations.some((item) => field(item, "type") === "skip");
}

/**
 * `listed` reads a `--list` report and drops tests declared skipped; `executed` reads a merged
 * run report and keeps tests with at least one result that is not `skipped`, or whose only results are `skipped`
 * with a `skip` annotation (a runtime self-skip such as a Chromium-only check), so a test that
 * never ran is reported as missing.
 */
export function testIds(report: unknown, kind: "listed" | "executed" = "listed"): Set<string> {
  const ids = new Set<string>();
  for (const spec of specsOf(record(report))) {
    const where = `${text(field(spec, "file"))}:${String(field(spec, "line"))}`;
    const title = text(field(spec, "title"));
    for (const test of list(field(spec, "tests") ?? []))
      if (counts(test, kind)) ids.add(`${text(field(test, "projectName"))} | ${where} | ${title}`);
  }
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

const usage =
  "usage: check-browser-shards.ts executed <expected.json> <executed.json>\n" +
  "       check-browser-shards.ts partition <full.json> <shard.json>...";

export function main(argv: string[]): number {
  const [mode, expectedPath, ...rest] = argv;
  if (mode === "executed" && expectedPath !== undefined && rest.length === 1) {
    const expected = read(expectedPath);
    return report("executed", compare(expected, read(rest[0] ?? "", "executed")), expected.size);
  }
  if (mode === "partition" && expectedPath !== undefined && rest.length >= 1) {
    const full = read(expectedPath);
    return report(
      "partition",
      partition(
        full,
        rest.map((path) => read(path)),
      ),
      full.size,
    );
  }
  console.error(usage);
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
