import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "vitest";
import {
  budgetsFrom,
  collect,
  main,
  percentile,
  regressions,
  summarize,
  timing,
} from "../../scripts/ci-duration.ts";

const job = (name: string, created: string, started: string, completed: string) => ({
  name,
  created_at: created,
  started_at: started,
  completed_at: completed,
});
const run = { id: 7, run_started_at: "2026-12-06T10:00:00Z" };

test("percentile uses the nearest rank", () => {
  assert.equal(percentile([5], 95), 5);
  assert.equal(percentile([1, 2, 3, 4], 50), 2);
  assert.equal(percentile([4, 1, 3, 2], 95), 4);
  assert.equal(
    percentile(
      Array.from({ length: 20 }, (_, i) => i + 1),
      95,
    ),
    19,
  );
  assert.throws(() => percentile([], 50));
});

test("timing measures to the last job and classifies by the browser job", () => {
  const code = timing(run, [
    job("Static checks", "2026-12-06T10:00:00Z", "2026-12-06T10:01:00Z", "2026-12-06T10:03:00Z"),
    job(
      "Browser tests (2)",
      "2026-12-06T10:03:00Z",
      "2026-12-06T10:06:00Z",
      "2026-12-06T10:09:30Z",
    ),
  ]);
  assert.deepEqual(code, { id: 7, runClass: "code", wallMinutes: 9.5, maxQueueMinutes: 3 });
  const docs = timing(run, [
    job("Static checks", "2026-12-06T10:00:00Z", "2026-12-06T10:00:30Z", "2026-12-06T10:02:00Z"),
  ]);
  assert.equal(docs.runClass, "docs");
  assert.throws(() => timing(run, []));
});

test("summarize compares p50 and p95 with the profile budgets", () => {
  const budgets = { code: { p50: 6, p95: 12 }, docs: { p50: 2, p95: 4 } };
  const entry = (wallMinutes: number) => ({
    id: 1,
    runClass: "code" as const,
    wallMinutes,
    maxQueueMinutes: 1,
  });
  const over = summarize([entry(5), entry(7), entry(13)], budgets);
  assert.deepEqual(over.code, {
    runs: 3,
    p50Minutes: 7,
    p95Minutes: 13,
    queueP50Minutes: 1,
    budgetP50Minutes: 6,
    budgetP95Minutes: 12,
    withinBudget: false,
  });
  assert.equal(summarize([entry(4), entry(5), entry(6)], budgets).code?.withinBudget, true);
  assert.equal(summarize([], budgets).code, undefined);
});

test("budgets come from the committed profile map and the baseline file is valid", () => {
  const map = JSON.parse(readFileSync(".github/ci-profile.json", "utf8"));
  assert.deepEqual(budgetsFrom(map).code, { p50: 6, p95: 12 });
  assert.throws(() => budgetsFrom({ profiles: {} }));
  const baseline = JSON.parse(readFileSync("quality/ratchets/ci-duration.json", "utf8"));
  assert.equal(baseline.mode, "report");
  assert.ok(Number.isFinite(baseline.slackMinutes));
});

test("regressions flag a rise beyond the slack over the baseline only", () => {
  const reading = (p50Minutes: number, p95Minutes: number) => ({
    code: {
      runs: 5,
      p50Minutes,
      p95Minutes,
      queueP50Minutes: 0,
      budgetP50Minutes: 6,
      budgetP95Minutes: 12,
      withinBudget: false,
    },
  });
  const baseline = { baseline: { code: { p50Minutes: 8, p95Minutes: 13 } } };
  assert.deepEqual(regressions(reading(9.9, 14.9), baseline, 2), []);
  assert.equal(regressions(reading(10.5, 13), baseline, 2).length, 1);
  assert.equal(regressions(reading(8, 20), baseline, 2).length, 1);
  assert.deepEqual(regressions(reading(99, 99), { baseline: {} }, 2), []);
});

test("collect reads runs and jobs through REST paths only", () => {
  const paths: string[] = [];
  const timings = collect("o/r", 2, (path) => {
    paths.push(path);
    if (path.includes("/workflows/ci.yml/runs")) return { workflow_runs: [run, { ...run, id: 8 }] };
    return {
      jobs: [
        job(
          "Browser tests (1)",
          "2026-12-06T10:00:00Z",
          "2026-12-06T10:00:00Z",
          "2026-12-06T10:05:00Z",
        ),
      ],
    };
  });
  assert.deepEqual(
    timings.map((t) => t.wallMinutes),
    [5, 5],
  );
  assert.match(paths[0] ?? "", /event=pull_request&status=success&per_page=2$/);
  assert.equal(paths[1], "repos/o/r/actions/runs/7/jobs?per_page=100");
  assert.ok(paths.every((path) => path.startsWith("repos/")));
});

test("a skipped browser job does not make a docs-only run a code run", () => {
  const skipped = {
    ...job("Browser tests (1)", "", "", ""),
    conclusion: "skipped",
    started_at: null,
    completed_at: null,
  };
  const docs = timing(run, [
    {
      ...job(
        "Static checks",
        "2026-12-06T10:00:00Z",
        "2026-12-06T10:00:10Z",
        "2026-12-06T10:02:00Z",
      ),
      conclusion: "success",
    },
    skipped,
  ]);
  assert.equal(docs.runClass, "docs");
  assert.equal(docs.wallMinutes, 2);
});

function fixture(baseline: unknown) {
  const dir = mkdtempSync(join(tmpdir(), "ci-duration-"));
  cpSync(".github/ci-profile.json", join(dir, "profile.json"));
  const path = join(dir, "ratchet.json");
  writeFileSync(path, JSON.stringify({ mode: "report", slackMinutes: 1, baseline }));
  const minutesToRun = (wall: number) =>
    job(
      "Browser tests (1)",
      "2026-12-06T10:00:00Z",
      "2026-12-06T10:00:00Z",
      `2026-12-06T10:${String(wall).padStart(2, "0")}:00Z`,
    );
  const fetch = (wall: number) => (apiPath: string) =>
    apiPath.includes("/workflows/")
      ? { workflow_runs: [run] }
      : { jobs: [{ ...minutesToRun(wall), conclusion: "success" }] };
  return { path, fetch };
}

test("main prints, enforces and writes the baseline without ever raising it", () => {
  const baseline = { code: { p50Minutes: 8, p95Minutes: 8 } };
  const { path, fetch } = fixture(baseline);
  assert.equal(main(["--runs", "1"], fetch(8), path), 0);
  assert.equal(main(["--runs", "1", "--enforce"], fetch(8), path), 0);
  assert.equal(main(["--runs", "1"], fetch(20), path), 0, "report mode does not fail");
  assert.equal(main(["--runs", "1", "--enforce"], fetch(20), path), 1);
  main(["--runs", "1", "--write"], fetch(20), path);
  assert.equal(JSON.parse(readFileSync(path, "utf8")).baseline.code.p50Minutes, 8);
  main(["--runs", "1", "--write"], fetch(5), path);
  assert.equal(JSON.parse(readFileSync(path, "utf8")).baseline.code.p50Minutes, 5);
});

test("main rejects empty results, bad options and a bad slack", () => {
  const { path, fetch } = fixture({});
  assert.throws(() => main(["--runs", "1"], () => ({ workflow_runs: [] }), path), /No successful/);
  assert.throws(() => main(["--runs"], fetch(5), path), /needs a value/);
  assert.throws(() => main(["--repo", "--write"], fetch(5), path), /needs a value/);
  assert.throws(() => main(["--repo", "../x"], fetch(5), path), /owner\/name/);
  assert.throws(() => main(["--runs", "0"], fetch(5), path), /1-100/);
  writeFileSync(path, JSON.stringify({ slackMinutes: "soon", baseline: {} }));
  assert.throws(() => main(["--runs", "1"], fetch(5), path), /slackMinutes/);
});

test("--out writes the readings as JSON, even when the baseline file is missing", () => {
  const { path, fetch } = fixture({ code: { p50Minutes: 8, p95Minutes: 8 } });
  const out = join(mkdtempSync(join(tmpdir(), "cid-")), "ci-duration.json");
  assert.equal(main(["--runs", "1", "--out", out], fetch(8), path), 0);
  const written = JSON.parse(readFileSync(out, "utf8"));
  assert.equal(written.readings.code.p50Minutes, 8);
  assert.equal(written.runs, 1);
  const lost = join(mkdtempSync(join(tmpdir(), "cid-")), "ci-duration.json");
  assert.throws(() => main(["--runs", "1", "--out", lost], fetch(8), `${path}.missing`));
  assert.equal(JSON.parse(readFileSync(lost, "utf8")).readings.code.p50Minutes, 8);
});
