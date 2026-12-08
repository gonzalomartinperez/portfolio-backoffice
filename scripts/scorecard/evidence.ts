import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { field } from "../json.ts";

/**
 * Automatic readings for the axes that had no measurement (D1, D5, D7, D8) and the
 * same-commit rule for evidence artifacts. Every probe reports a failure count (0 passes)
 * or null with a reason, which the scorecard records as a named gap, never as a pass.
 */
type Axis = "D1" | "D5" | "D7" | "D8";
export type Probe = {
  axis: Axis;
  id: string;
  failures: number | null;
  reason?: string;
  source: string;
};

type Spec =
  | { axis: Axis; id: string; kind: "script"; script: string }
  | { axis: Axis; id: string; kind: "present"; file: string }
  | { axis: Axis; id: string; kind: "lines"; file: string; min: number; max: number };

const specs: readonly Spec[] = [
  {
    axis: "D1",
    id: "architecture-boundaries",
    kind: "script",
    script: "scripts/check-boundaries.ts",
  },
  { axis: "D5", id: "container-policy", kind: "script", script: "scripts/container-policy.ts" },
  { axis: "D5", id: "public-files-scan", kind: "script", script: "scripts/check-public-files.ts" },
  { axis: "D5", id: "threat-model", kind: "present", file: "docs/reference/threat-model.md" },
  {
    axis: "D5",
    id: "security-controls",
    kind: "present",
    file: "docs/reference/security-controls.md",
  },
  { axis: "D7", id: "slo-document", kind: "present", file: "docs/reference/slo.md" },
  { axis: "D7", id: "structured-logger", kind: "present", file: "src/server/log.ts" },
  { axis: "D8", id: "docs-check", kind: "script", script: "scripts/check-docs.ts" },
  { axis: "D8", id: "skills-check", kind: "script", script: "scripts/check-skills.ts" },
  { axis: "D8", id: "readme-length", kind: "lines", file: "README.md", min: 80, max: 180 },
];

function runScript(root: string, script: string): Probe["failures"] {
  const result = spawnSync(process.execPath, [path.join(root, script)], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    timeout: 300_000,
  });
  // A timeout, signal or unfinished run is unknown, never a pass; other spawn errors throw.
  if (result.error) {
    if (field(result.error, "code") === "ETIMEDOUT") return null;
    throw result.error;
  }
  if (result.signal || result.status === null) return null;
  return result.status === 0 ? 0 : 1;
}

function lineCount(root: string, file: string): number | null {
  const target = path.join(root, file);
  return existsSync(target) ? readFileSync(target, "utf8").split("\n").length - 1 : null;
}

function measure(root: string, spec: Spec): Pick<Probe, "failures" | "reason"> {
  if (spec.kind === "script") {
    const failures = runScript(root, spec.script);
    return failures === null ? { failures, reason: `${spec.script} did not finish` } : { failures };
  }
  if (spec.kind === "present") {
    return existsSync(path.join(root, spec.file))
      ? { failures: 0 }
      : { failures: null, reason: `${spec.file} is missing` };
  }
  const lines = lineCount(root, spec.file);
  if (lines === null) return { failures: null, reason: `${spec.file} is missing` };
  return { failures: lines >= spec.min && lines <= spec.max ? 0 : 1 };
}

export function measureEvidence(root: string, selected: readonly Spec[] = specs): Probe[] {
  return selected.map((spec) => {
    const source = spec.kind === "script" ? spec.script : spec.file;
    return { axis: spec.axis, id: spec.id, source, ...measure(root, spec) };
  });
}

/** Artifacts that must carry a provenance entry; coverage and flaky are produced in the same job. */
const sameCommitRequired = ["mutation", "bundle", "lighthouse", "a11y"] as const;

/** Names of artifacts whose recorded commit is missing or differs from the evaluated commit. */
export function staleArtifacts(
  present: readonly string[],
  commit: string | undefined,
  provenance: Record<string, string> | undefined,
): string[] {
  return present.filter((key) => {
    const recorded = provenance?.[key];
    if (recorded === undefined) return (sameCommitRequired as readonly string[]).includes(key);
    return commit === undefined || recorded !== commit;
  });
}
