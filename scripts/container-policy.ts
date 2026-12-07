import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { errorMessage, field, list, record } from "./json.ts";

export const containerLimits = {
  imageBytes: 512 * 1024 * 1024,
  memoryBytes: 512 * 1024 * 1024,
  nanoCpus: 750_000_000,
  pids: 128,
  stopSeconds: 20,
} as const;

export function verifyContainerConfiguration(value: unknown): void {
  const config = record(value);
  if (
    field(config, "readOnly") !== true ||
    field(config, "memory") !== containerLimits.memoryBytes ||
    field(config, "nanoCpus") !== containerLimits.nanoCpus ||
    field(config, "pids") !== containerLimits.pids ||
    !list(field(config, "capDrop")).includes("ALL") ||
    !list(field(config, "securityOpt")).includes("no-new-privileges") ||
    field(config, "logDriver") !== "local" ||
    field(record(field(config, "logOptions")), "max-size") !== "10m" ||
    field(record(field(config, "logOptions")), "max-file") !== "3"
  )
    throw new Error("Container does not match the tested hardening/resource profile.");
}

export function measurementOrigin(value: string): string {
  const url = new URL(value);
  if (
    url.protocol !== "http:" ||
    !["127.0.0.1", "localhost"].includes(url.hostname) ||
    !url.port ||
    Number(url.port) < 1024 ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  )
    throw new Error("Container measurements require an isolated loopback origin.");
  return url.origin;
}

export function dockerSizeBytes(value: string): number {
  const match = /^(\d+(?:\.\d+)?)\s*(B|kB|MB|GB|KiB|MiB|GiB)$/.exec(value);
  if (!match) throw new Error("Unexpected Docker image size.");
  const factors: Record<string, number> = {
    B: 1,
    kB: 1000,
    MB: 1_000_000,
    GB: 1_000_000_000,
    KiB: 1024,
    MiB: 1024 ** 2,
    GiB: 1024 ** 3,
  };
  const factor = factors[match[2] ?? ""];
  if (factor === undefined) throw new Error("Unexpected Docker image size unit.");
  return Math.round(Number(match[1]) * factor);
}

const RUN_START = /\bdocker\s+(?:container\s+)?run\b/;

/**
 * Logical shell lines: comment lines are dropped first (a backslash inside a comment does not
 * continue it), then backslash continuations are joined.
 */
function logicalLines(workflow: string): string[] {
  const lines: string[] = [];
  let pending = "";
  for (const line of workflow.split(/\r?\n/)) {
    if (pending === "" && line.trimStart().startsWith("#")) continue;
    const continued = /\\\s*$/.test(line);
    pending += `${continued ? line.replace(/\\\s*$/, "") : line} `;
    if (continued) continue;
    lines.push(pending.trim());
    pending = "";
  }
  return pending === "" ? lines : [...lines, pending.trim()];
}

/** `docker run` commands (continuations joined, comment lines dropped), from `docker` onward. */
export function runCommands(workflow: string): string[] {
  return logicalLines(workflow).flatMap((line) => {
    const at = line.search(RUN_START);
    return at < 0 ? [] : [line.slice(at)];
  });
}

const isDetached = (command: string) =>
  command
    .trim()
    .split(/\s+/)
    .some((token) => /^--detach(?:=true)?$/.test(token) || /^-[a-zA-Z]*d[a-zA-Z]*$/.test(token));

/** Commands that start a detached container (`-d`, `-itd`, `--detach`). */
export const detachedRunCommands = (workflow: string): string[] =>
  runCommands(workflow).filter(isDetached);

/** Memory size as written to `docker run` (`512m`, `1g`, plain bytes) in bytes. */
export function runMemoryBytes(value: string): number {
  const match = /^(\d+)([bkmg]?)$/i.exec(value);
  if (!match) throw new Error(`Unexpected --memory value: ${value}`);
  const factor = { "": 1, b: 1, k: 1024, m: 1024 ** 2, g: 1024 ** 3 }[
    (match[2] ?? "").toLowerCase()
  ];
  return Number(match[1]) * (factor ?? 1);
}

/** Scalar flags: Docker keeps the last one, so a second occurrence could undo the first. */
const SCALAR_FLAGS = [
  "--memory",
  "--memory-swap",
  "--cpus",
  "--pids-limit",
  "--log-driver",
  "--stop-timeout",
  "--user",
] as const;
/** Flags that weaken isolation whatever their value. */
const FORBIDDEN_FLAGS = ["--privileged", "--cap-add", "--pid", "--ipc", "--userns", "--device"];
const SHORT_FLAGS: Record<string, string> = { "-u": "--user", "-m": "--memory" };

type FlagValues = (flag: string) => string[];

function flagValues(tokens: string[]): FlagValues {
  return (flag) =>
    tokens.flatMap((token, index) => {
      if (token === flag) return [tokens[index + 1] ?? ""];
      return token.startsWith(`${flag}=`) ? [token.slice(flag.length + 1)] : [];
    });
}

/** Throws for repeated scalar flags and isolation-weakening flags. */
function rejectFlags(tokens: string[], values: FlagValues) {
  for (const flag of SCALAR_FLAGS)
    if (values(flag).length > 1) throw new Error(`${flag} is given more than once`);
  for (const flag of FORBIDDEN_FLAGS)
    if (tokens.some((token) => token === flag || token.startsWith(`${flag}=`)))
      throw new Error(`${flag} weakens the container isolation`);
}

/** Throws for a root user, the host network, the Docker socket and unbounded swap. */
function rejectValues(values: FlagValues) {
  const user = values("--user")[0]?.replaceAll('"', "");
  if (user !== undefined && /^(?:root|0)(?::|$)/.test(user))
    throw new Error("--user must not be root");
  if ([...values("--network"), ...values("--net")].includes("host"))
    throw new Error("--network host weakens the container isolation");
  const mounts = [...values("-v"), ...values("--volume"), ...values("--mount")];
  if (mounts.some((mount) => mount.includes("docker.sock")))
    throw new Error("the Docker socket must not be mounted");
  const memory = values("--memory")[0];
  if (memory !== undefined && values("--memory-swap")[0] !== memory)
    throw new Error("--memory-swap must equal --memory (no swap)");
}

/** Builds the inspected-config shape of verifyContainerConfiguration from `docker run` flags. */
export function configFromRunCommand(command: string): Record<string, unknown> {
  const tokens = command
    .trim()
    .split(/\s+/)
    .map((token) => SHORT_FLAGS[token] ?? token);
  const values = flagValues(tokens);
  rejectFlags(tokens, values);
  rejectValues(values);
  const memory = values("--memory")[0];
  const cpus = values("--cpus")[0];
  const logOptions = Object.fromEntries(
    values("--log-opt").map((pair) => {
      const [key = "", ...rest] = pair.split("=");
      return [key, rest.join("=")];
    }),
  );
  return {
    readOnly: tokens.includes("--read-only"),
    memory: memory === undefined ? 0 : runMemoryBytes(memory),
    nanoCpus: cpus === undefined ? 0 : Math.round(Number(cpus) * 1e9),
    pids: Number(values("--pids-limit")[0] ?? 0),
    capDrop: values("--cap-drop"),
    securityOpt: values("--security-opt"),
    logDriver: values("--log-driver")[0] ?? "",
    logOptions,
    stopSeconds: Number(values("--stop-timeout")[0] ?? 0),
  };
}

/** The tested profile only allows `no-new-privileges` as a security option. */
function onlyNoNewPrivileges(config: Record<string, unknown>) {
  const options = list(config.securityOpt);
  if (options.some((option) => option !== "no-new-privileges"))
    throw new Error("only --security-opt no-new-privileges is part of the tested profile");
}

/** One message per detached `docker run` in the workflow that departs from the tested profile. */
export function workflowPolicyErrors(workflow: string, label: string): string[] {
  return detachedRunCommands(workflow).flatMap((command, index) => {
    const name = `${label} container ${index + 1}`;
    try {
      const config = configFromRunCommand(command);
      verifyContainerConfiguration(config);
      onlyNoNewPrivileges(config);
      if (config.stopSeconds !== containerLimits.stopSeconds)
        return [`${name}: --stop-timeout must be ${containerLimits.stopSeconds}`];
      return [];
    } catch (error) {
      return [`${name}: ${errorMessage(error)}`];
    }
  });
}

/** Default scope: every workflow, because a new detached container may appear in any of them. */
function defaultFiles(): string[] {
  const directory = ".github/workflows";
  return readdirSync(directory)
    .filter((name) => /\.ya?ml$/.test(name))
    .sort()
    .map((name) => `${directory}/${name}`);
}

export function main(args: string[]): number {
  const files = args.length > 0 ? args : defaultFiles();
  const sources = files.map((file) => ({
    file,
    workflow: readFileSync(path.resolve(file), "utf8"),
  }));
  const errors = sources.flatMap(({ file, workflow }) => workflowPolicyErrors(workflow, file));
  const checked = sources.reduce(
    (sum, { workflow }) => sum + detachedRunCommands(workflow).length,
    0,
  );
  // A parser that stops recognising the commands must not turn into a pass.
  if (checked === 0)
    errors.push("No detached docker run found to check (parser or workflow changed?)");
  for (const error of errors) console.error(error);
  if (errors.length === 0)
    console.log(`Container policy: ${checked} detached container(s) match the tested profile.`);
  return errors.length > 0 ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href)
  process.exitCode = main(process.argv.slice(2));
