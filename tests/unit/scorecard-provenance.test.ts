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
type FakeRun = { id: number; head_sha: string; event?: string; conclusion?: string };
function fakeGh(runs: Record<string, FakeRun | undefined>, failDownload = false): Gh {
  return (args) => {
    if (args[0] === "api") {
      const workflow = /workflows\/([\w.]+)\/runs/.exec(args[1] ?? "")?.[1] ?? "";
      assert.match(args[1] ?? "", new RegExp(`head_sha=${commit}&status=success`));
      const run = runs[workflow];
      return JSON.stringify({
        workflow_runs: run ? [{ event: "push", conclusion: "success", ...run }] : [],
      });
    }
    assert.equal(args[1], "download");
    if (failDownload) throw new Error("no artifacts found");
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

test("a run on another commit, from a pull request or not successful is never used", () => {
  const dir = scratch();
  try {
    const other = "b".repeat(40);
    for (const run of [
      { id: 3, head_sha: other },
      { id: 4, head_sha: commit, event: "pull_request" },
      { id: 5, head_sha: commit, conclusion: "failure" },
    ])
      assert.deepEqual(produce(fakeGh({ "mutation.yml": run }), repo, commit, dir), {}, run.event);
    assert.ok(!existsSync(path.join(dir, "mutation.json")));
    assert.deepEqual(staleArtifacts(["mutation"], commit, { mutation: other }), ["mutation"]);
    assert.deepEqual(staleArtifacts(["mutation"], commit, { mutation: commit }), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("scheduled and manual runs on the commit count", () => {
  for (const event of ["schedule", "workflow_dispatch", "merge_group"])
    assert.deepEqual(
      runOn(
        fakeGh({ "mutation.yml": { id: 1, head_sha: commit, event } }),
        repo,
        "mutation.yml",
        commit,
      ),
      { id: 1, headSha: commit },
      event,
    );
});

test("a missing or unreadable artifact is a gap, not an error, and leaves no files", () => {
  const dir = scratch();
  try {
    const runs = {
      "ci.yml": { id: 7, head_sha: commit },
      "mutation.yml": { id: 8, head_sha: commit },
    };
    assert.deepEqual(produce(fakeGh(runs, true), repo, commit, dir), {});
    assert.ok(!existsSync(path.join(dir, "bundle.json")));
    const broken: Gh = (args) => {
      if (args[0] === "api") return fakeGh(runs)(args);
      writeFileSync(path.join(args[args.indexOf("--dir") + 1] ?? "", "summary.json"), "{not json");
      return "";
    };
    assert.deepEqual(produce(broken, repo, commit, dir), {});
    assert.ok(!existsSync(path.join(dir, "lighthouse.json")));
    assert.equal(main(["--repo", repo, "--commit", commit, "--dir", dir], broken), 0);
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
