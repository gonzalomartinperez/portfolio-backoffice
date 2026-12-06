import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "vitest";
import {
  missingTestReferences,
  securityControlsDocument,
} from "../../scripts/docs-test-references.ts";

const present = new Set(["tests/unit/real.test.ts"]);

test("existing test paths pass and each missing path is reported once", () => {
  const source = [
    "| a | `tests/unit/real.test.ts` | and tests/unit/real.test.ts. |",
    "| b | `tests/unit/gone.test.ts`, tests/browser/gone.spec.ts and tests/unit/gone.test.ts |",
    "prose that mentions attests/ or unit tests is ignored",
  ].join("\n");
  assert.deepEqual(
    missingTestReferences(source, (file) => present.has(file)),
    ["tests/unit/gone.test.ts", "tests/browser/gone.spec.ts"],
  );
  assert.deepEqual(
    missingTestReferences("no references", () => false),
    [],
  );
});

test("the docs check fails on a negative fixture and passes once the test exists", () => {
  const root = mkdtempSync(path.join(tmpdir(), "docs-check-"));
  try {
    execFileSync("git", ["init", "-q"], { cwd: root });
    mkdirSync(path.join(root, "docs/reference"), { recursive: true });
    mkdirSync(path.join(root, "tests/unit"), { recursive: true });
    writeFileSync(
      path.join(root, securityControlsDocument),
      "| V1 | control | met | `tests/unit/missing.test.ts` |\n",
    );
    const script = fileURLToPath(new URL("../../scripts/check-docs.ts", import.meta.url));
    const run = () => spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" });
    const failed = run();
    assert.equal(failed.status, 1);
    assert.match(failed.stderr, /Missing test referenced by .*tests\/unit\/missing\.test\.ts/);
    writeFileSync(path.join(root, "tests/unit/missing.test.ts"), "");
    assert.equal(run().status, 0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
