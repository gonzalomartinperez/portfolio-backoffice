import { readFileSync } from "node:fs";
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

/** Shell commands (backslash continuations joined) that start a detached container. */
export function detachedRunCommands(workflow: string): string[] {
  const joined = workflow.replace(/\\\r?\n\s*/g, " ");
  return joined.split("\n").filter((line) => /\bdocker run\b.*\s-d\s/.test(line));
}

/** Memory size as written to `docker run` (`512m`, `1g`, plain bytes) in bytes. */
export function runMemoryBytes(value: string): number {
  const match = /^(\d+)([bkmg]?)$/i.exec(value);
  if (!match) throw new Error(`Unexpected --memory value: ${value}`);
  const factor = { "": 1, b: 1, k: 1024, m: 1024 ** 2, g: 1024 ** 3 }[
    (match[2] ?? "").toLowerCase()
  ];
  return Number(match[1]) * (factor ?? 1);
}

/** Builds the inspected-config shape of verifyContainerConfiguration from `docker run` flags. */
export function configFromRunCommand(command: string): Record<string, unknown> {
  const tokens = command.trim().split(/\s+/);
  const values = (flag: string) =>
    tokens.flatMap((token, index) => {
      if (token === flag) return [tokens[index + 1] ?? ""];
      return token.startsWith(`${flag}=`) ? [token.slice(flag.length + 1)] : [];
    });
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

/** One message per detached `docker run` in the workflow that departs from the tested profile. */
export function workflowPolicyErrors(workflow: string, label: string): string[] {
  const commands = detachedRunCommands(workflow);
  if (commands.length === 0) return [`${label}: no detached docker run found to check`];
  return commands.flatMap((command, index) => {
    const name = `${label} container ${index + 1}`;
    try {
      const config = configFromRunCommand(command);
      verifyContainerConfiguration(config);
      if (config.stopSeconds !== containerLimits.stopSeconds)
        return [`${name}: --stop-timeout must be ${containerLimits.stopSeconds}`];
      return [];
    } catch (error) {
      return [`${name}: ${errorMessage(error)}`];
    }
  });
}

export function main(args: string[]): number {
  const files = args.length > 0 ? args : [".github/workflows/ci.yml"];
  const errors = files.flatMap((file) =>
    workflowPolicyErrors(readFileSync(path.resolve(file), "utf8"), file),
  );
  for (const error of errors) console.error(error);
  if (errors.length === 0)
    console.log(`Container policy: ${files.length} workflow file(s) match the tested profile.`);
  return errors.length > 0 ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href)
  process.exitCode = main(process.argv.slice(2));
