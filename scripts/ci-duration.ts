// CI duration evidence (PBO-M5): reads recent successful pull-request runs of ci.yml through the
// GitHub REST API (never GraphQL), computes wall-clock p50/p95 per run class and compares them
// with the budgets of .github/ci-profile.json. The committed baseline is
// quality/ratchets/ci-duration.json (mode "report": it reports, and fails only with --enforce).
//
// Usage: node scripts/ci-duration.ts [--runs 30] [--repo owner/name] [--write] [--enforce] [--out file]
// --out writes the readings as JSON (the scorecard D4 input, `--ci-duration`).
// Needs `gh` authenticated (GH_TOKEN in CI); only run and job timestamps are read.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { errorMessage, field, list, record, text } from "./json.ts";

export type RunClass = "code" | "docs";
export interface RunTiming {
  id: number;
  runClass: RunClass;
  wallMinutes: number;
  maxQueueMinutes: number;
}
export interface ClassReading {
  runs: number;
  p50Minutes: number;
  p95Minutes: number;
  queueP50Minutes: number;
  budgetP50Minutes: number;
  budgetP95Minutes: number;
  withinBudget: boolean;
}

const minutes = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 60_000;
const round = (value: number) => Math.round(value * 10) / 10;

/** Nearest-rank percentile (the smallest value covering p percent of the sample). */
export function percentile(values: number[], p: number): number {
  if (values.length === 0) throw new Error("No samples");
  const sorted = [...values].sort((a, b) => a - b);
  return (
    sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))] ?? 0
  );
}

/**
 * Wall time runs from the run start to the last job completion. A run that executed the browser
 * job ran the full image pipeline (budget of the `code` profile); a static-only run is `docs`.
 */
export function timing(run: unknown, allJobs: unknown[]): RunTiming {
  // Skipped jobs (not selected by the profile) have no run time and must not classify the run.
  const jobs = allJobs.filter((job) => field(job, "conclusion") !== "skipped");
  const started = text(field(run, "run_started_at"));
  const finished = jobs.map((job) => text(field(job, "completed_at")));
  if (finished.length === 0) throw new Error("Run has no completed jobs");
  const last = finished.reduce((a, b) => (Date.parse(a) >= Date.parse(b) ? a : b));
  const queues = jobs.map((job) =>
    minutes(text(field(job, "created_at")), text(field(job, "started_at"))),
  );
  const names = jobs.map((job) => text(field(job, "name")));
  return {
    id: Number(field(run, "id")),
    runClass: names.some((name) => name.startsWith("Browser tests")) ? "code" : "docs",
    wallMinutes: minutes(started, last),
    maxQueueMinutes: Math.max(0, ...queues),
  };
}

export function summarize(
  timings: RunTiming[],
  budgets: Record<RunClass, { p50: number; p95: number }>,
): Partial<Record<RunClass, ClassReading>> {
  const readings: Partial<Record<RunClass, ClassReading>> = {};
  for (const runClass of ["code", "docs"] as const) {
    const own = timings.filter((entry) => entry.runClass === runClass);
    if (own.length === 0) continue;
    const p50 = round(
      percentile(
        own.map((entry) => entry.wallMinutes),
        50,
      ),
    );
    const p95 = round(
      percentile(
        own.map((entry) => entry.wallMinutes),
        95,
      ),
    );
    const budget = budgets[runClass];
    readings[runClass] = {
      runs: own.length,
      p50Minutes: p50,
      p95Minutes: p95,
      queueP50Minutes: round(
        percentile(
          own.map((entry) => entry.maxQueueMinutes),
          50,
        ),
      ),
      budgetP50Minutes: budget.p50,
      budgetP95Minutes: budget.p95,
      withinBudget: p50 <= budget.p50 && p95 <= budget.p95,
    };
  }
  return readings;
}

export function budgetsFrom(profileMap: unknown): Record<RunClass, { p50: number; p95: number }> {
  const read = (profile: string) => ({
    p50: Number(field(profileMap, "profiles", profile, "budgetP50Minutes")),
    p95: Number(field(profileMap, "profiles", profile, "budgetP95Minutes")),
  });
  const budgets = { code: read("code"), docs: read("docs") };
  for (const [name, value] of Object.entries(budgets))
    if (!Number.isFinite(value.p50) || !Number.isFinite(value.p95))
      throw new Error(`.github/ci-profile.json has no budgets for ${name}`);
  return budgets;
}

/** Regressions against the committed baseline: a class whose p50 or p95 rose by more than slack. */
export function regressions(
  readings: Partial<Record<RunClass, ClassReading>>,
  baseline: unknown,
  slackMinutes: number,
): string[] {
  const failures: string[] = [];
  for (const [runClass, reading] of Object.entries(readings)) {
    for (const key of ["p50Minutes", "p95Minutes"] as const) {
      const previous = field(baseline, "baseline", runClass, key);
      if (typeof previous === "number" && reading[key] > previous + slackMinutes)
        failures.push(
          `${runClass} ${key} ${reading[key]} exceeds baseline ${previous} + ${slackMinutes}`,
        );
    }
  }
  return failures;
}

export type Fetch = (path: string) => unknown;
const ghFetch: Fetch = (path) =>
  JSON.parse(execFileSync("gh", ["api", path], { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 }));

export function collect(repo: string, runs: number, fetch: Fetch): RunTiming[] {
  const page = fetch(
    `repos/${repo}/actions/workflows/ci.yml/runs?event=pull_request&status=success&per_page=${runs}`,
  );
  return list(field(page, "workflow_runs")).map((run) => {
    const jobs = fetch(`repos/${repo}/actions/runs/${String(field(run, "id"))}/jobs?per_page=100`);
    return timing(run, list(field(jobs, "jobs")));
  });
}

function option(argv: string[], name: string): string | undefined {
  const at = argv.indexOf(name);
  if (at < 0) return undefined;
  const value = argv[at + 1];
  if (value === undefined || value.startsWith("--")) throw new Error(`${name} needs a value`);
  return value;
}

function parseArgs(argv: string[]): { repo: string; runs: number } {
  const repo = option(argv, "--repo") ?? "gonzalomartinperez/portfolio-backoffice";
  if (!/^[\w-][\w.-]*\/[\w-][\w.-]*$/.test(repo)) throw new Error("--repo must be owner/name");
  const runs = Number(option(argv, "--runs") ?? 30);
  if (!Number.isInteger(runs) || runs < 1 || runs > 100) throw new Error("--runs must be 1-100");
  return { repo, runs };
}

function readingLine(runClass: string, r: ClassReading): string {
  return `${runClass}: ${r.runs} runs, p50 ${r.p50Minutes} min (budget ${r.budgetP50Minutes}), p95 ${r.p95Minutes} min (budget ${r.budgetP95Minutes}), queue p50 ${r.queueP50Minutes} min, ${r.withinBudget ? "within" : "over"} budget`;
}

/** Baseline values only fall: keep the lower of the committed and the new p50 and p95. */
export function lowered(
  baselineFile: Record<string, unknown>,
  readings: Partial<Record<RunClass, ClassReading>>,
): Record<string, unknown> {
  const merged: Record<string, unknown> = { ...record(baselineFile.baseline ?? {}) };
  for (const [runClass, reading] of Object.entries(readings)) {
    const previous = field(baselineFile, "baseline", runClass);
    const lower = (key: "p50Minutes" | "p95Minutes") => {
      const old = field(previous, key);
      return typeof old === "number" ? Math.min(old, reading[key]) : reading[key];
    };
    merged[runClass] = {
      ...reading,
      p50Minutes: lower("p50Minutes"),
      p95Minutes: lower("p95Minutes"),
    };
  }
  return merged;
}

export function main(
  argv: string[],
  fetch: Fetch = ghFetch,
  baselinePath = "quality/ratchets/ci-duration.json",
): number {
  const { repo, runs } = parseArgs(argv);
  const budgets = budgetsFrom(JSON.parse(readFileSync(".github/ci-profile.json", "utf8")));
  const readings = summarize(collect(repo, runs, fetch), budgets);
  if (Object.keys(readings).length === 0) throw new Error("No successful pull-request runs found");
  for (const [runClass, reading] of Object.entries(readings))
    console.log(readingLine(runClass, reading));
  const out = option(argv, "--out");
  if (out !== undefined)
    writeFileSync(
      out,
      `${JSON.stringify({ measuredAt: new Date().toISOString().slice(0, 10), repo, runs, readings }, null, 2)}\n`,
    );
  // Read after --out so a missing baseline never loses a finished measurement.
  const baselineFile = record(JSON.parse(readFileSync(baselinePath, "utf8")));
  if (argv.includes("--write")) {
    const next = {
      ...baselineFile,
      measuredAt: new Date().toISOString().slice(0, 10),
      baseline: lowered(baselineFile, readings),
    };
    writeFileSync(baselinePath, `${JSON.stringify(next, null, 2)}\n`);
    console.log(`Wrote ${baselinePath}`);
    return 0;
  }
  const slack = Number(field(baselineFile, "slackMinutes") ?? 0);
  if (!Number.isFinite(slack) || slack < 0)
    throw new Error("slackMinutes must be a non-negative number");
  const failures = regressions(readings, baselineFile, slack);
  for (const failure of failures) console.error(failure);
  return failures.length > 0 && argv.includes("--enforce") ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error(errorMessage(error));
    process.exitCode = 1;
  }
}
