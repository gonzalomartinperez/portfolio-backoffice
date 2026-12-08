import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { errorMessage, field, list, record } from "../json.ts";

/**
 * Produces the `--provenance` input of scripts/scorecard/run.ts (PBO-M4-15 rule: a mutation, bundle,
 * Lighthouse or axe artifact counts only if it comes from the evaluated commit). For each artifact
 * the scorecard needs, it asks the GitHub REST API for the latest successful run of the producing
 * workflow on exactly this commit (push, schedule, manual or merge-queue event, never a pull
 * request), downloads the artifact of that run and records the `head_sha` the API reports for it.
 * A producer with no run on the commit
 * leaves no file and no entry, so the scorecard shows a named gap instead of an old reading.
 * axe has no producer artifact yet (the accessibility specs run inside the browser job and upload
 * nothing), so it stays a gap.
 */
export type Source = {
  key: "mutation" | "budgets";
  workflow: string;
  artifact: string;
  file: string;
};
export const sources: readonly Source[] = [
  {
    key: "mutation",
    workflow: "mutation.yml",
    artifact: "mutation-report",
    file: "mutation.json",
  },
  { key: "budgets", workflow: "ci.yml", artifact: "budget-summary", file: "summary.json" },
];

export type Gh = (args: string[]) => string;
const ghCli: Gh = (args) =>
  execFileSync("gh", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });

/**
 * Events whose head_sha is the tree the job built: a push, a scheduled run (default branch head), a
 * manual run and a merge-queue run. A pull_request run reports the PR head while Actions builds the
 * merge ref, so it can never vouch for a commit.
 */
const TRUSTED_EVENTS = new Set(["push", "schedule", "workflow_dispatch", "merge_group"]);

/** Latest successful run of the workflow on exactly this commit, from a trusted event. */
export function runOn(
  gh: Gh,
  repo: string,
  workflow: string,
  commit: string,
): { id: number; headSha: string } | null {
  const page = JSON.parse(
    gh([
      "api",
      `repos/${repo}/actions/workflows/${workflow}/runs?head_sha=${commit}&status=success&per_page=20`,
    ]),
  );
  for (const run of list(field(page, "workflow_runs") ?? [])) {
    const headSha = field(run, "head_sha");
    const event = field(run, "event");
    if (
      headSha === commit &&
      field(run, "conclusion") === "success" &&
      typeof event === "string" &&
      TRUSTED_EVENTS.has(event)
    )
      return { id: Number(field(run, "id")), headSha };
  }
  return null;
}

/** The budget summary holds both readings; the scorecard wants them as separate artifacts. */
export function splitBudgets(summary: unknown): { bundle: unknown; lighthouse: unknown } {
  const bundle: Record<string, Record<string, unknown>> = {};
  const lighthouse: Record<string, Record<string, unknown>> = {};
  for (const [route, metrics] of Object.entries(record(field(summary, "routes")))) {
    for (const [metric, value] of Object.entries(record(metrics))) {
      const target = metric === "scriptBytes" ? bundle : lighthouse;
      target[route] = { ...target[route], [metric]: value };
    }
  }
  return { bundle: { routes: bundle }, lighthouse: { routes: lighthouse } };
}

/** Downloads one source into the directory; returns the entries it adds to the provenance. */
function collect(
  gh: Gh,
  repo: string,
  run: { id: number; headSha: string },
  source: Source,
  directory: string,
): Record<string, string> {
  const target = path.join(directory, `download-${source.key}`);
  rmSync(target, { recursive: true, force: true });
  mkdirSync(target, { recursive: true });
  gh([
    "run",
    "download",
    String(run.id),
    "--repo",
    repo,
    "--name",
    source.artifact,
    "--dir",
    target,
  ]);
  const data: unknown = JSON.parse(readFileSync(path.join(target, source.file), "utf8"));
  const write = (name: string, value: unknown) =>
    writeFileSync(path.join(directory, `${name}.json`), `${JSON.stringify(value, null, 2)}\n`);
  if (source.key === "mutation") {
    write("mutation", data);
    return { mutation: run.headSha };
  }
  const split = splitBudgets(data);
  write("bundle", split.bundle);
  write("lighthouse", split.lighthouse);
  return { bundle: run.headSha, lighthouse: run.headSha };
}

/**
 * Artifacts of the commit and their provenance. A producer without a usable run (no run, an
 * artifact that was not uploaded or has expired, a malformed file) is a named gap, never an error
 * and never an entry: the scorecard job must still report everything else.
 */
export function produce(
  gh: Gh,
  repo: string,
  commit: string,
  directory: string,
): Record<string, string> {
  const provenance: Record<string, string> = {};
  for (const source of sources)
    Object.assign(provenance, produceOne(gh, repo, commit, directory, source));
  return provenance;
}

function produceOne(
  gh: Gh,
  repo: string,
  commit: string,
  directory: string,
  source: Source,
): Record<string, string> {
  try {
    const run = runOn(gh, repo, source.workflow, commit);
    if (!run) {
      console.log(`${source.key}: no successful ${source.workflow} run on ${commit}; left a gap`);
      return {};
    }
    const entries = collect(gh, repo, run, source, directory);
    console.log(`${source.key}: run ${run.id} on ${run.headSha}`);
    return entries;
  } catch {
    // Remove anything half written so no file exists without its provenance entry.
    for (const name of source.key === "mutation" ? ["mutation"] : ["bundle", "lighthouse"])
      rmSync(path.join(directory, `${name}.json`), { force: true });
    console.log(`${source.key}: artifact unavailable or unreadable; left a gap`);
    return {};
  }
}

export function main(args: string[], gh: Gh = ghCli): number {
  const option = (name: string) => {
    const at = args.indexOf(name);
    const value = at < 0 ? undefined : args[at + 1];
    if (!value || value.startsWith("--")) throw new Error(`${name} needs a value`);
    return value;
  };
  try {
    const repo = option("--repo");
    const commit = option("--commit");
    const directory = option("--dir");
    if (!/^[\w-][\w.-]*\/[\w-][\w.-]*$/.test(repo)) throw new Error("--repo must be owner/name");
    if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error("--commit must be a full commit SHA");
    mkdirSync(directory, { recursive: true });
    const provenance = produce(gh, repo, commit, directory);
    writeFileSync(
      path.join(directory, "provenance.json"),
      `${JSON.stringify(provenance, null, 2)}\n`,
    );
    return 0;
  } catch (error) {
    console.error(errorMessage(error));
    return 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href)
  process.exitCode = main(process.argv.slice(2));
