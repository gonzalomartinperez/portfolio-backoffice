import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "vitest";
import { staleArtifacts } from "../../scripts/scorecard/evidence.ts";
import {
  type Gh,
  main,
  produce,
  runOn,
  sources,
  splitBudgets,
} from "../../scripts/scorecard/provenance.ts";

const commit = "a".repeat(40);
const repo = "owner/repo";
const summary = {
  runs: 5,
  routes: { "/": { scriptBytes: 100, lcp: 2000, performance: 90 }, "/access": { scriptBytes: 50 } },
};

/** A fake `gh`: runs per workflow file, and the artifact file each download writes. */
function fakeGh(runs: Record<string, { id: number; head_sha: string } | undefined>): Gh {
  return (args) => {
    if (args[0] === "api") {
      const workflow = /workflows\/([\w.]+)\/runs/.exec(args[1] ?? "")?.[1] ?? "";
      assert.match(args[1] ?? "", new RegExp(`head_sha=${commit}&status=success`));
      const run = runs[workflow];
      return JSON.stringify({ workflow_runs: run ? [run] : [] });
    }
    assert.equal(args[1], "download");
    const target = args[args.indexOf("--dir") + 1] ?? "";
    const name = args[args.indexOf("--name") + 1];
    const source = sources.find((item) => item.artifact === name);
    assert.ok(source, String(name));
    writeFileSync(
      path.join(target, source.file),
      JSON.stringify(source.key === "budgets" ? summary : { files: {} }),
    );
    return "";
  };
}
const scratch = () => mkdtempSync(path.join(tmpdir(), "provenance-"));

test("runOn returns the run GitHub records for the commit, or null", () => {
  const gh = fakeGh({ "ci.yml": { id: 7, head_sha: commit } });
  assert.deepEqual(runOn(gh, repo, "ci.yml", commit), { id: 7, headSha: commit });
  assert.equal(runOn(gh, repo, "mutation.yml", commit), null);
});

test("budget summaries split into a bundle and a Lighthouse artifact", () => {
  const { bundle, lighthouse } = splitBudgets(summary);
  assert.deepEqual(bundle, {
    routes: { "/": { scriptBytes: 100 }, "/access": { scriptBytes: 50 } },
  });
  assert.deepEqual(lighthouse, { routes: { "/": { lcp: 2000, performance: 90 } } });
});

test("every artifact found is tied to the head_sha of its run; missing ones leave no trace", () => {
  const dir = scratch();
  try {
    const provenance = produce(
      fakeGh({ "ci.yml": { id: 7, head_sha: commit } }),
      repo,
      commit,
      dir,
    );
    assert.deepEqual(provenance, { bundle: commit, lighthouse: commit });
    assert.ok(existsSync(path.join(dir, "bundle.json")));
    assert.ok(existsSync(path.join(dir, "lighthouse.json")));
    assert.ok(!existsSync(path.join(dir, "mutation.json")));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a run whose recorded head_sha differs is recorded as is, so the scorecard blocks it", () => {
  const dir = scratch();
  try {
    const other = "b".repeat(40);
    const provenance = produce(
      fakeGh({ "mutation.yml": { id: 3, head_sha: other } }),
      repo,
      commit,
      dir,
    );
    assert.deepEqual(provenance, { mutation: other });
    assert.deepEqual(staleArtifacts(["mutation"], commit, provenance), ["mutation"]);
    assert.deepEqual(staleArtifacts(["mutation"], commit, { mutation: commit }), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("main writes provenance.json and rejects bad arguments", () => {
  const dir = scratch();
  try {
    const gh = fakeGh({ "mutation.yml": { id: 3, head_sha: commit } });
    assert.equal(main(["--repo", repo, "--commit", commit, "--dir", dir], gh), 0);
    assert.deepEqual(JSON.parse(readFileSync(path.join(dir, "provenance.json"), "utf8")), {
      mutation: commit,
    });
    for (const args of [
      ["--repo", "nope", "--commit", commit, "--dir", dir],
      ["--repo", repo, "--commit", "abc123", "--dir", dir],
      ["--repo", repo, "--commit", commit],
    ])
      assert.equal(main(args, gh), 2, args.join(" "));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
