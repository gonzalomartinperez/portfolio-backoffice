import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { errorMessage, field, list, text } from "./json.ts";

// Kit distribution and its guard (ADR 0012, PBO-D6): the design kit travels by copy, never by a
// cross-repository runtime import. `kit.lock.json` records which upstream commit the copies came
// from and the SHA-256 of every copied file; this script verifies it.
//
//   node scripts/check-kit.ts                      verify the local copies against the lock
//   node scripts/check-kit.ts --source <dir>       also compare the lock with a design-kit checkout
//   node scripts/check-kit.ts --require            fail when no lock exists (default: report only)
//   node scripts/check-kit.ts --sync <dir> --commit <sha>
//                                                  copy the files of <dir>/kit.manifest.json and
//                                                  write the lock
//
// The upstream `engineering-standards/design-kit` does not exist yet, so no lock is committed (a
// synthetic one would claim a sync that never happened) and verification reports "not adopted".
// kit.manifest.json is this repository's proposal for the upstream contract:
// { "files": [{ "source": "<path in the kit>", "path": "<path in this repository>" }] }.

export const LOCK_FILE = "kit.lock.json";
export const MANIFEST_FILE = "kit.manifest.json";
/** Directories the kit may write into; anything else is outside the kit's contract. */
export const KIT_ROOTS = ["tokens/", "src/design/", "src/shared/ui/"] as const;

export type KitFile = { path: string; source: string; sha256: string };
export type KitLock = {
  kit: { repository: string; path: string; commit: string };
  files: KitFile[];
};

export const sha256 = (data: Buffer | string) => createHash("sha256").update(data).digest("hex");

/** A repository-relative, normalized path inside one of the kit roots. */
export function kitPathError(file: string): string | null {
  if (path.posix.normalize(file) !== file || path.isAbsolute(file) || file.includes("\\"))
    return `${file}: must be a normalized relative path`;
  if (file.split("/").includes("..")) return `${file}: must not leave the repository`;
  if (!KIT_ROOTS.some((root) => file.startsWith(root) && file.length > root.length))
    return `${file}: must be under ${KIT_ROOTS.join(", ")}`;
  return null;
}

/** Validates the shape of a lock file; every violation is an error, nothing is coerced. */
export function parseLock(data: unknown): KitLock {
  const kit = field(data, "kit");
  const commit = text(field(kit, "commit"));
  if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error("kit.commit must be a full commit SHA");
  const files = list(field(data, "files")).map((entry) => {
    const hash = text(field(entry, "sha256"));
    if (!/^[0-9a-f]{64}$/.test(hash)) throw new Error("sha256 must be 64 lowercase hex digits");
    return { path: text(field(entry, "path")), source: text(field(entry, "source")), sha256: hash };
  });
  if (files.length === 0) throw new Error("kit.lock.json lists no files");
  return {
    kit: {
      repository: text(field(kit, "repository")),
      path: text(field(kit, "path")),
      commit,
    },
    files,
  };
}

/**
 * Drift of the local copies (and optionally of an upstream checkout) from the lock.
 * `local` and `upstream` return a file's bytes, or null when it does not exist.
 */
export function lockErrors(
  lock: KitLock,
  local: (file: string) => Buffer | null,
  upstream?: (source: string) => Buffer | null,
): string[] {
  const errors: string[] = [];
  const seen = new Set<string>();
  for (const entry of lock.files) {
    const bad = kitPathError(entry.path);
    if (bad) errors.push(bad);
    if (seen.has(entry.path)) errors.push(`${entry.path}: listed twice`);
    seen.add(entry.path);
    if (bad) continue;
    const copy = local(entry.path);
    if (copy === null) errors.push(`${entry.path}: listed in the lock but missing`);
    else if (sha256(copy) !== entry.sha256)
      errors.push(`${entry.path}: differs from the lock (edited locally or the lock is stale)`);
    if (!upstream) continue;
    const source = upstream(entry.source);
    if (source === null) errors.push(`${entry.source}: missing in the kit checkout`);
    else if (sha256(source) !== entry.sha256)
      errors.push(`${entry.source}: kit changed since the lock; run --sync`);
  }
  return errors;
}

const readOrNull = (root: string) => (file: string) => {
  const target = path.join(root, file);
  return existsSync(target) ? readFileSync(target) : null;
};

/** Copies the manifest's files into `cwd` and returns the lock that describes them. */
export function sync(kitDirectory: string, commit: string, cwd: string): KitLock {
  const manifest: unknown = JSON.parse(
    readFileSync(path.join(kitDirectory, MANIFEST_FILE), "utf8"),
  );
  const files = list(field(manifest, "files")).map((entry) => {
    const source = text(field(entry, "source"));
    const target = text(field(entry, "path"));
    const bad = kitPathError(target);
    if (bad) throw new Error(bad);
    if (path.posix.normalize(source) !== source || source.startsWith("/") || source.includes(".."))
      throw new Error(`${source}: must be a normalized path inside the kit`);
    const data = readFileSync(path.join(kitDirectory, source));
    mkdirSync(path.dirname(path.join(cwd, target)), { recursive: true });
    writeFileSync(path.join(cwd, target), data);
    return { path: target, source, sha256: sha256(data) };
  });
  const lock = {
    kit: { repository: "gonzalomartinperez/engineering-standards", path: "design-kit", commit },
    files: files.sort((a, b) => a.path.localeCompare(b.path)),
  };
  parseLock(lock);
  writeFileSync(path.join(cwd, LOCK_FILE), `${JSON.stringify(lock, null, 2)}\n`);
  return lock;
}

function option(args: string[], name: string): string | undefined {
  const at = args.indexOf(name);
  if (at < 0) return undefined;
  const value = args[at + 1];
  if (!value || value.startsWith("--")) throw new Error(`${name} needs a value`);
  return value;
}

export function main(args: string[], cwd = process.cwd()): number {
  try {
    const syncFrom = option(args, "--sync");
    if (syncFrom) {
      const commit = option(args, "--commit") ?? "";
      if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error("--sync needs --commit <full SHA>");
      const lock = sync(path.resolve(cwd, syncFrom), commit, cwd);
      console.log(`Kit synced: ${lock.files.length} files from ${commit}.`);
      return 0;
    }
    const lockPath = path.join(cwd, LOCK_FILE);
    if (!existsSync(lockPath)) {
      const message = `No ${LOCK_FILE}: the design kit is not adopted (ADR 0012).`;
      if (args.includes("--require")) {
        console.error(message);
        return 1;
      }
      console.log(message);
      return 0;
    }
    const lock = parseLock(JSON.parse(readFileSync(lockPath, "utf8")));
    const source = option(args, "--source");
    const errors = lockErrors(
      lock,
      readOrNull(cwd),
      source ? readOrNull(path.resolve(cwd, source)) : undefined,
    );
    for (const error of errors) console.error(error);
    if (errors.length === 0)
      console.log(`Kit: ${lock.files.length} files match the lock at ${lock.kit.commit}.`);
    return errors.length > 0 ? 1 : 0;
  } catch (error) {
    console.error(errorMessage(error));
    return 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href)
  process.exitCode = main(process.argv.slice(2));
