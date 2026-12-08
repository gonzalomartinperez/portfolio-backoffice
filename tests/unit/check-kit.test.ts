import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "vitest";
import {
  ADOPTION_FILE,
  kitPathError,
  LOCK_FILE,
  lockErrors,
  main,
  parseLock,
  readAdopted,
  sha256,
  sync,
} from "../../scripts/check-kit.ts";

const commit = "c".repeat(40);
const tokens = '{"color":{"$type":"color","dark":{"accent":{"$value":"#4cd6ff"}}}}\n';
const entry = (source: string, target: string) => ({ source, path: target });

/** A temporary repository root and a design-kit checkout with one token file. */
function fixture(files = [entry("tokens/pack.tokens.json", "tokens/pack.tokens.json")]) {
  const root = mkdtempSync(path.join(tmpdir(), "kit-"));
  const repo = path.join(root, "repo");
  const kit = path.join(root, "design-kit");
  mkdirSync(path.join(kit, "tokens"), { recursive: true });
  mkdirSync(repo);
  writeFileSync(path.join(kit, "tokens/pack.tokens.json"), tokens);
  writeFileSync(path.join(kit, "kit.manifest.json"), JSON.stringify({ version: 1, files }));
  return { root, repo, kit, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}
const quiet = <T>(run: () => T): T => {
  const log = console.log;
  const error = console.error;
  console.log = () => undefined;
  console.error = () => undefined;
  try {
    return run();
  } finally {
    console.log = log;
    console.error = error;
  }
};
const run = (args: string[], cwd: string) => quiet(() => main(args, cwd));
const syncInto = (repo: string, kit: string, extra: string[] = []) =>
  run(["--sync", kit, "--commit", commit, ...extra], repo);

test("while not adopted and without a lock the kit is reported as not adopted", () => {
  const { repo, cleanup } = fixture();
  try {
    assert.equal(readAdopted(repo), false);
    assert.equal(run([], repo), 0);
    assert.equal(run(["--require"], repo), 1);
    assert.equal(run(["--source", repo], repo), 2, "--source needs a lock");
  } finally {
    cleanup();
  }
});

test("sync copies the manifest files, writes the lock and adopts; the result verifies", () => {
  const { repo, kit, cleanup } = fixture();
  try {
    assert.equal(syncInto(repo, kit), 0);
    const lock = parseLock(JSON.parse(readFileSync(path.join(repo, LOCK_FILE), "utf8")));
    assert.equal(lock.kit.commit, commit);
    assert.equal(lock.files[0]?.sha256, sha256(tokens));
    assert.equal(readFileSync(path.join(repo, "tokens/pack.tokens.json"), "utf8"), tokens);
    assert.equal(readAdopted(repo), true);
    assert.equal(run(["--require"], repo), 0);
    assert.equal(run(["--source", kit], repo), 0);
  } finally {
    cleanup();
  }
});

test("deleting the lock of an adopted kit fails, and a lock while not adopted fails", () => {
  const { repo, kit, cleanup } = fixture();
  try {
    syncInto(repo, kit);
    const lock = readFileSync(path.join(repo, LOCK_FILE), "utf8");
    rmSync(path.join(repo, LOCK_FILE));
    assert.equal(run([], repo), 1, "adopted without a lock");
    writeFileSync(path.join(repo, LOCK_FILE), lock);
    writeFileSync(path.join(repo, ADOPTION_FILE), JSON.stringify({ adopted: false }));
    assert.equal(run([], repo), 1, "lock without adoption");
    writeFileSync(path.join(repo, ADOPTION_FILE), JSON.stringify({ adopted: "yes" }));
    assert.equal(run([], repo), 2, "adopted must be a boolean");
  } finally {
    cleanup();
  }
});

test("negative fixtures: a local edit, a deleted copy and a changed kit all fail", () => {
  const { repo, kit, cleanup } = fixture();
  try {
    syncInto(repo, kit);
    writeFileSync(path.join(kit, "tokens/pack.tokens.json"), `${tokens} \n`);
    assert.equal(run(["--source", kit], repo), 1, "kit changed upstream");
    writeFileSync(path.join(repo, "tokens/pack.tokens.json"), tokens.replace("4cd6ff", "ffffff"));
    assert.equal(run([], repo), 1, "edited locally");
    rmSync(path.join(repo, "tokens/pack.tokens.json"));
    assert.equal(run([], repo), 1, "deleted");
  } finally {
    cleanup();
  }
});

test("negative fixtures: paths outside the kit roots, absolute, escaping or generated fail", () => {
  for (const bad of [
    "/etc/passwd",
    "../x.json",
    "tokens/../../x",
    "src/app/page.tsx",
    "src/shared/ui/button.tsx",
    "src/design/theme.css",
    "tokens/",
    "tokens\\a",
    "tokens//a.json",
    "./tokens/a.json",
  ])
    assert.ok(kitPathError(bad), bad);
  for (const good of [
    "tokens/pack.tokens.json",
    "src/design/tailwind-theme.css",
    "tokens/a..b.json",
  ])
    assert.equal(kitPathError(good), null, good);
  const lock = parseLock({
    kit: { repository: "r", path: "p", commit },
    files: [{ path: "../x", source: "a", sha256: sha256("") }],
  });
  assert.equal(lockErrors(lock, () => Buffer.from("")).length, 1);
});

test("sync validates everything before writing, and rejects escaping manifest entries", () => {
  for (const [source, target, message] of [
    ["tokens/pack.tokens.json", "../escape.json", /leave the repository/],
    ["../outside.json", "tokens/a.json", /inside the kit/],
    ["tokens\\x.json", "tokens/a.json", /inside the kit/],
    ["tokens/missing.json", "tokens/a.json", /missing in the kit/],
    ["tokens/pack.tokens.json", "src/design/theme.css", /generated/],
  ] as const) {
    const { repo, kit, cleanup } = fixture([
      entry("tokens/pack.tokens.json", "tokens/first.json"),
      entry(source, target),
    ]);
    try {
      assert.throws(() => sync(kit, commit, repo), message, target);
      assert.ok(!existsSync(path.join(repo, "tokens/first.json")), "nothing written on failure");
      assert.ok(!existsSync(path.join(repo, LOCK_FILE)));
    } finally {
      cleanup();
    }
  }
  const { repo, kit, cleanup } = fixture([
    entry("tokens/pack.tokens.json", "tokens/a.json"),
    entry("tokens/pack.tokens.json", "tokens/a.json"),
  ]);
  try {
    assert.throws(() => sync(kit, commit, repo), /listed twice/);
    writeFileSync(path.join(kit, "kit.manifest.json"), JSON.stringify({ files: [] }));
    assert.throws(() => sync(kit, commit, repo), /version must be 1/);
  } finally {
    cleanup();
  }
});

test("symlinks are never followed: kit sources, repository targets and verification", () => {
  const secret = fixture();
  try {
    writeFileSync(path.join(secret.root, "secret.txt"), "secret");
    symlinkSync("../../secret.txt", path.join(secret.kit, "tokens/link.json"));
    writeFileSync(
      path.join(secret.kit, "kit.manifest.json"),
      JSON.stringify({ version: 1, files: [entry("tokens/link.json", "tokens/a.json")] }),
    );
    assert.equal(syncInto(secret.repo, secret.kit), 2, "symlinked source");
    assert.ok(!existsSync(path.join(secret.repo, "tokens/a.json")));
    mkdirSync(path.join(secret.root, "outside"));
    symlinkSync("../outside", path.join(secret.repo, "tokens"));
    writeFileSync(
      path.join(secret.kit, "kit.manifest.json"),
      JSON.stringify({ version: 1, files: [entry("tokens/pack.tokens.json", "tokens/pwn.json")] }),
    );
    assert.equal(syncInto(secret.repo, secret.kit), 2, "symlinked target directory");
    assert.ok(!existsSync(path.join(secret.root, "outside/pwn.json")));
  } finally {
    secret.cleanup();
  }
  const { repo, kit, cleanup } = fixture();
  try {
    syncInto(repo, kit);
    rmSync(path.join(repo, "tokens/pack.tokens.json"));
    writeFileSync(path.join(repo, "real.json"), tokens);
    symlinkSync("../real.json", path.join(repo, "tokens/pack.tokens.json"));
    assert.equal(run([], repo), 2, "a symlink cannot satisfy a hash");
  } finally {
    cleanup();
  }
});

test("sync refuses to overwrite a file the lock does not own, and prunes dropped copies", () => {
  const { repo, kit, cleanup } = fixture();
  try {
    mkdirSync(path.join(repo, "tokens"));
    writeFileSync(path.join(repo, "tokens/pack.tokens.json"), "local, repo-owned");
    assert.equal(syncInto(repo, kit), 2);
    assert.equal(
      readFileSync(path.join(repo, "tokens/pack.tokens.json"), "utf8"),
      "local, repo-owned",
    );
    assert.equal(syncInto(repo, kit, ["--force"]), 0);
    assert.equal(readFileSync(path.join(repo, "tokens/pack.tokens.json"), "utf8"), tokens);
    writeFileSync(path.join(kit, "tokens/other.tokens.json"), "{}\n");
    writeFileSync(
      path.join(kit, "kit.manifest.json"),
      JSON.stringify({
        version: 1,
        files: [entry("tokens/other.tokens.json", "tokens/other.tokens.json")],
      }),
    );
    assert.equal(syncInto(repo, kit), 0);
    assert.ok(!existsSync(path.join(repo, "tokens/pack.tokens.json")), "dropped copy is pruned");
    assert.equal(run([], repo), 0);
  } finally {
    cleanup();
  }
});

test("the commit must be the HEAD of a git checkout of the kit", () => {
  const { repo, kit, cleanup } = fixture();
  try {
    const git = (...args: string[]) =>
      execFileSync(
        "git",
        ["-C", kit, "-c", "user.name=t", "-c", "user.email=t@example.test", ...args],
        {
          encoding: "utf8",
        },
      ).trim();
    git("init", "-q");
    git("add", ".");
    git("commit", "-q", "-m", "kit");
    const head = git("rev-parse", "HEAD");
    assert.equal(syncInto(repo, kit), 2, "a commit that is not HEAD");
    assert.equal(run(["--sync", kit, "--commit", head], repo), 0);
    assert.equal(
      parseLock(JSON.parse(readFileSync(path.join(repo, LOCK_FILE), "utf8"))).kit.commit,
      head,
    );
  } finally {
    cleanup();
  }
});

test("lock parsing rejects short commits, bad hashes, empty lists and duplicates", () => {
  const file = { path: "tokens/a.json", source: "a", sha256: sha256("a") };
  const base = { kit: { repository: "r", path: "p", commit }, files: [file] };
  assert.doesNotThrow(() => parseLock(base));
  assert.throws(
    () => parseLock({ ...base, kit: { ...base.kit, commit: "abc" } }),
    /full commit SHA/,
  );
  assert.throws(() => parseLock({ ...base, files: [{ ...file, sha256: "XYZ" }] }), /64 lowercase/);
  assert.throws(() => parseLock({ ...base, files: [] }), /no files/);
  assert.throws(() => parseLock({ kit: base.kit }));
  const duplicated = parseLock({ ...base, files: [file, file] });
  assert.ok(
    lockErrors(duplicated, () => Buffer.from("a")).some((error) => error.includes("twice")),
  );
});

test("the repository itself is not adopted and passes; sync without a commit is an error", () => {
  assert.equal(readAdopted(process.cwd()), false);
  assert.equal(existsSync(LOCK_FILE), false);
  assert.equal(
    quiet(() => main([])),
    0,
  );
  assert.equal(
    quiet(() => main(["--sync", "nowhere"])),
    2,
  );
});
