import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "vitest";
import { compare, main, partition, testIds } from "../../scripts/check-browser-shards.ts";

const spec = (project: string, title: string, line = 1) => ({
  file: "a.spec.ts",
  line,
  title,
  tests: [{ projectName: project }],
});
const report = (...specs: ReturnType<typeof spec>[]) => ({
  suites: [{ specs: [], suites: [{ specs }] }],
});

test("testIds reads nested suites and ignores support projects", () => {
  const ids = testIds(
    report(spec("setup", "login"), spec("chromium-owner", "a"), spec("iphone-15", "a")),
  );
  assert.deepEqual([...ids].sort(), [
    "chromium-owner | a.spec.ts:1 | a",
    "iphone-15 | a.spec.ts:1 | a",
  ]);
});

test("testIds distinguishes line numbers and rejects malformed reports", () => {
  assert.equal(testIds(report(spec("p", "t", 1), spec("p", "t", 2))).size, 2);
  assert.throws(() => testIds([]));
  assert.throws(() => testIds({ suites: [{ specs: [{ tests: [{}] }] }] }));
});

test("compare reports missing and unexpected tests", () => {
  assert.deepEqual(compare(new Set(["a", "b"]), new Set(["b", "c"])), {
    missing: ["a"],
    unexpected: ["c"],
  });
  assert.deepEqual(compare(new Set(["a"]), new Set(["a"])), { missing: [], unexpected: [] });
});

test("partition requires disjoint shards that cover the full list", () => {
  const full = new Set(["a", "b", "c"]);
  assert.deepEqual(partition(full, [new Set(["a"]), new Set(["b", "c"])]), {
    missing: [],
    unexpected: [],
  });
  assert.deepEqual(partition(full, [new Set(["a"]), new Set(["b"])]).missing, ["c"]);
  assert.deepEqual(partition(full, [new Set(["a", "b"]), new Set(["b", "c"])]).unexpected, [
    "duplicated: b",
  ]);
});

const withResults = (
  project: string,
  title: string,
  statuses: string[],
  expectedStatus = "passed",
  annotations: { type: string }[] = [],
) => ({
  file: "a.spec.ts",
  line: 1,
  title,
  tests: [
    {
      projectName: project,
      expectedStatus,
      annotations,
      results: statuses.map((status) => ({ status })),
    },
  ],
});

test("executed ids need a result that is not skipped; listed ids drop declared skips", () => {
  const run = report(
    withResults("p", "ran", ["passed"]),
    withResults("p", "never", []),
    withResults("p", "skipped", ["skipped"]),
    withResults("p", "retried", ["failed", "passed"]),
  );
  assert.deepEqual([...testIds(run, "executed")].sort(), [
    "p | a.spec.ts:1 | ran",
    "p | a.spec.ts:1 | retried",
  ]);
  const selfSkipped = report(
    withResults("p", "chromium only", ["skipped"], "passed", [{ type: "skip" }]),
    withResults("p", "annotated but never ran", [], "passed", [{ type: "skip" }]),
  );
  assert.deepEqual([...testIds(selfSkipped, "executed")], ["p | a.spec.ts:1 | chromium only"]);
  const listed = report(withResults("p", "a", [], "passed"), withResults("p", "b", [], "skipped"));
  assert.deepEqual([...testIds(listed)], ["p | a.spec.ts:1 | a"]);
});

test("main exits 0 on a match, 1 on a difference or an empty suite, 2 on bad usage", () => {
  const dir = mkdtempSync(join(tmpdir(), "shards-"));
  const write = (name: string, value: unknown) => {
    const path = join(dir, name);
    writeFileSync(path, JSON.stringify(value));
    return path;
  };
  const listed = write("listed.json", report(withResults("p", "a", []), withResults("p", "b", [])));
  const ranAll = write(
    "all.json",
    report(withResults("p", "a", ["passed"]), withResults("p", "b", ["passed"])),
  );
  const ranOne = write("one.json", report(withResults("p", "a", ["passed"])));
  const empty = write("empty.json", { suites: [] });
  assert.equal(main(["executed", listed, ranAll]), 0);
  assert.equal(main(["executed", listed, ranOne]), 1);
  assert.equal(main(["executed", empty, empty]), 1);
  assert.equal(main(["partition", listed, ranAll]), 0);
  assert.equal(main(["partition", listed, ranOne]), 1);
  assert.equal(main(["partition", listed, ranAll, ranAll]), 1);
  assert.equal(main(["nonsense"]), 2);
});
