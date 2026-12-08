import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "vitest";
import { qualityBlockDrift } from "../../scripts/docs-quality-block.ts";

const coverage = { floors: { lines: 60, statements: 61, branches: 57, functions: 53 } };
const mutation = {
  measured: { overall: 88.81, mutants: 1501 },
  floors: { overall: 88, permission: 98 },
};
const readme = [
  "<!-- quality-block:start -->",
  "| Coverage floors | lines 60, statements 61, branches 57, functions 53 | x |",
  "| Mutation ratchet | floors overall 88, permission 98; recorded 88.81 % over 1,501 mutants | y |",
  "<!-- quality-block:end -->",
].join("\n");

test("a README that matches the ratchets has no drift", () => {
  assert.deepEqual(qualityBlockDrift(readme, coverage, mutation), []);
});

test("each drifted number is reported (negative fixture)", () => {
  const drifted = readme
    .replace("branches 57", "branches 48")
    .replace("overall 88,", "overall 72,");
  const problems = qualityBlockDrift(drifted, coverage, mutation);
  assert.equal(problems.length, 2);
  assert.match(problems[0] ?? "", /branches: quotes 48, ratchet has 57/);
  assert.match(problems[1] ?? "", /overall floor: quotes 72, ratchet has 88/);
});

test("a missing row or block is reported", () => {
  assert.equal(qualityBlockDrift("no block", coverage, mutation).length, 1);
  const noRow = readme.replace(/\| Mutation ratchet.*\n/, "");
  assert.equal(qualityBlockDrift(noRow, coverage, mutation).length, 4);
});

test("the real README matches the real ratchets", () => {
  const read = (file: string) => JSON.parse(readFileSync(file, "utf8"));
  assert.deepEqual(
    qualityBlockDrift(
      readFileSync("README.md", "utf8"),
      read("quality/ratchets/coverage.json"),
      read("quality/ratchets/mutation.json"),
    ),
    [],
  );
});
