import assert from "node:assert/strict";
import { test } from "vitest";
import {
  evaluateDiff,
  isCriticalPath,
  isGated,
  isReportedOnly,
  parseChangedLines,
  parseLcov,
  ungatedNotices,
} from "../../scripts/diff-coverage.ts";

const lcov = [
  "TN:",
  "SF:/repo/src/features/auth/domain/access.ts",
  "DA:1,1",
  "DA:2,0",
  "DA:3,4",
  "end_of_record",
  "SF:/repo/src/shared/format/number.ts",
  "DA:10,1",
  "DA:11,0",
  "end_of_record",
  "",
].join("\n");

const diff = [
  "diff --git a/src/features/auth/domain/access.ts b/src/features/auth/domain/access.ts",
  "--- a/src/features/auth/domain/access.ts",
  "+++ b/src/features/auth/domain/access.ts",
  "@@ -1,0 +1,3 @@",
  "+a",
  "+b",
  "+c",
  "diff --git a/src/shared/format/number.ts b/src/shared/format/number.ts",
  "--- a/src/shared/format/number.ts",
  "+++ b/src/shared/format/number.ts",
  "@@ -9 +10 @@",
  "+x",
  "@@ -20,2 +20,0 @@",
  "diff --git a/src/old.ts b/src/old.ts",
  "--- a/src/old.ts",
  "+++ /dev/null",
  "@@ -1,2 +0,0 @@",
  "",
].join("\n");

test("lcov paths become repository-relative and keep per-line hits", () => {
  const files = parseLcov(lcov, "/repo");
  assert.deepEqual(
    [...files.keys()],
    ["src/features/auth/domain/access.ts", "src/shared/format/number.ts"],
  );
  assert.equal(files.get("src/features/auth/domain/access.ts")?.get(2), 0);
  assert.equal(files.get("src/shared/format/number.ts")?.get(10), 1);
});

test("zero-context hunks yield added lines; deletions and removed files yield none", () => {
  const changed = parseChangedLines(diff);
  assert.deepEqual([...(changed.get("src/features/auth/domain/access.ts") ?? [])], [1, 2, 3]);
  assert.deepEqual([...(changed.get("src/shared/format/number.ts") ?? [])], [10]);
  assert.equal(changed.has("src/old.ts"), false);
  assert.throws(() => parseChangedLines("+++ b/src/a.ts\n@@ nonsense @@\n"), /Unreadable hunk/);
});

test("critical code needs 90 % and the rest 80 % of changed executable lines", () => {
  const result = evaluateDiff(parseLcov(lcov, "/repo"), parseChangedLines(diff));
  assert.deepEqual(
    result.results.map(({ group, covered, total }) => [group, covered, total]),
    [
      ["critical", 2, 3],
      ["rest", 1, 1],
    ],
  );
  assert.deepEqual(result.uncovered, ["src/features/auth/domain/access.ts:2"]);
  assert.equal(result.errors.length, 1);
  assert.match(result.errors[0] ?? "", /^critical diff coverage 66\.7 % \(2\/3\) is below 90 %$/);
});

test("a change without executable lines passes and a gated file missing from lcov fails", () => {
  assert.deepEqual(evaluateDiff(new Map(), new Map()).errors, []);
  const missing = evaluateDiff(new Map(), new Map([["src/server/env.ts", new Set([1])]]));
  assert.deepEqual(missing.errors, [
    "src/server/env.ts changed but is missing from the coverage report",
  ]);
});

test("routes and tsx presentation stay outside the gate until components are measured", () => {
  assert.equal(isGated("src/features/operations/adapters/http.ts"), true);
  assert.equal(isGated("src/app/api/ready/route.ts"), false);
  assert.equal(isGated("src/features/auth/presentation/sign-in.tsx"), false);
  assert.equal(isGated("scripts/check-docs.ts"), false);
  assert.equal(isCriticalPath("src/server/auth/session.ts"), true);
  assert.equal(isCriticalPath("src/server/dal/members.ts"), true);
  assert.equal(isCriticalPath("src/features/operations/adapters/http.ts"), false);
});

test("lcov ignores stray records, keeps foreign paths and accepts a root with a trailing slash", () => {
  const files = parseLcov(
    [
      "DA:1,1",
      "SF:/repo/src/a.ts",
      "DA:2,3",
      "end_of_record",
      "DA:3,1",
      "SF:/other/b.ts",
      "DA:4,0",
    ].join("\n"),
    "/repo/",
  );
  assert.deepEqual([...files.keys()], ["src/a.ts", "/other/b.ts"]);
  assert.deepEqual([...(files.get("src/a.ts") ?? [])], [[2, 3]]);
  assert.deepEqual([...(files.get("/other/b.ts") ?? [])], [[4, 0]]);
});

test("a zero-count hunk adds nothing and hunks before any file header are ignored", () => {
  const changed = parseChangedLines(
    [
      "@@ -1 +1 @@",
      "+++ b/src/a.ts",
      "@@ -3,2 +3,0 @@",
      "@@ -5 +7,2 @@",
      "+++ /dev/null",
      "@@ -1 +1 @@",
    ].join("\n"),
  );
  assert.deepEqual([...(changed.get("src/a.ts") ?? [])], [7, 8]);
  assert.equal(changed.size, 1);
});

test("changed tsx and route lines that no unit test runs are reported but never gated", () => {
  const coverage = parseLcov(
    [
      "SF:/repo/src/app/page.tsx",
      "DA:1,0",
      "DA:2,2",
      "DA:3,0",
      "end_of_record",
      "SF:/repo/src/features/x/view.tsx",
      "DA:5,1",
      "end_of_record",
      "SF:/repo/src/shared/a.ts",
      "DA:1,0",
      "end_of_record",
    ].join("\n"),
    "/repo",
  );
  const changed = new Map([
    ["src/app/page.tsx", new Set([3, 1, 2, 9])],
    ["src/features/x/view.tsx", new Set([5])],
    ["src/features/x/unmeasured.tsx", new Set([1])],
    ["src/shared/a.ts", new Set([1])],
    ["scripts/check-docs.ts", new Set([1])],
  ]);
  assert.deepEqual(ungatedNotices(coverage, changed), [
    "src/app/page.tsx: 2 changed line(s) not run by unit or integration tests (1, 3)",
  ]);
  // Only the gated .ts file counts: the unrun tsx lines add no diff-coverage error.
  assert.deepEqual(evaluateDiff(coverage, changed).errors, [
    "rest diff coverage 0.0 % (0/1) is below 80 %",
  ]);
  assert.equal(isReportedOnly("src/app/api/ready/route.ts"), true);
  assert.equal(isReportedOnly("src/shared/a.ts"), false);
  assert.equal(isReportedOnly("scripts/check-docs.ts"), false);
});

test("the notice collapses consecutive lines into ranges", () => {
  const rows = [1, 2, 3, 5, 7, 8].map((line) => `DA:${line},0`);
  const coverage = parseLcov(
    ["SF:/repo/src/app/p.tsx", ...rows, "end_of_record"].join("\n"),
    "/repo",
  );
  const changed = new Map([["src/app/p.tsx", new Set([8, 7, 5, 3, 2, 1])]]);
  assert.deepEqual(ungatedNotices(coverage, changed), [
    "src/app/p.tsx: 6 changed line(s) not run by unit or integration tests (1-3, 5, 7-8)",
  ]);
});
