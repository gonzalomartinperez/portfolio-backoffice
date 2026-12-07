import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "vitest";
import {
  kitPathError,
  LOCK_FILE,
  lockErrors,
  main,
  parseLock,
  sha256,
  sync,
} from "../../scripts/check-kit.ts";

const commit = "c".repeat(40);
const tokens = '{"color":{"$type":"color","dark":{"accent":{"$value":"#4cd6ff"}}}}\n';

/** A temporary repository root and a design-kit checkout with one token file. */
function fixture() {
  const root = mkdtempSync(path.join(tmpdir(), "kit-"));
  const repo = path.join(root, "repo");
  const kit = path.join(root, "design-kit");
  mkdirSync(path.join(kit, "tokens"), { recursive: true });
  mkdirSync(repo);
  writeFileSync(path.join(kit, "tokens/pack.tokens.json"), tokens);
  writeFileSync(
    path.join(kit, "kit.manifest.json"),
    JSON.stringify({
      files: [{ source: "tokens/pack.tokens.json", path: "tokens/pack.tokens.json" }],
    }),
  );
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

test("without a lock the kit is reported as not adopted, and --require fails", () => {
  const { repo, cleanup } = fixture();
  try {
    assert.equal(
      quiet(() => main([], repo)),
      0,
    );
    assert.equal(
      quiet(() => main(["--require"], repo)),
      1,
    );
  } finally {
    cleanup();
  }
});

test("sync copies the manifest files and writes a lock that verifies, also against the kit", () => {
  const { repo, kit, cleanup } = fixture();
  try {
    assert.equal(
      quiet(() => main(["--sync", kit, "--commit", commit], repo)),
      0,
    );
    const lock = parseLock(JSON.parse(readFileSync(path.join(repo, LOCK_FILE), "utf8")));
    assert.equal(lock.kit.commit, commit);
    assert.equal(lock.files[0]?.sha256, sha256(tokens));
    assert.equal(readFileSync(path.join(repo, "tokens/pack.tokens.json"), "utf8"), tokens);
    assert.equal(
      quiet(() => main(["--require"], repo)),
      0,
    );
    assert.equal(
      quiet(() => main(["--source", kit], repo)),
      0,
    );
  } finally {
    cleanup();
  }
});

test("negative fixtures: a local edit, a deleted copy and a changed kit all fail", () => {
  const { repo, kit, cleanup } = fixture();
  try {
    quiet(() => main(["--sync", kit, "--commit", commit], repo));
    writeFileSync(path.join(kit, "tokens/pack.tokens.json"), `${tokens} \n`);
    assert.equal(
      quiet(() => main(["--source", kit], repo)),
      1,
      "kit changed upstream",
    );
    writeFileSync(path.join(repo, "tokens/pack.tokens.json"), tokens.replace("4cd6ff", "ffffff"));
    assert.equal(
      quiet(() => main([], repo)),
      1,
      "edited locally",
    );
    rmSync(path.join(repo, "tokens/pack.tokens.json"));
    assert.equal(
      quiet(() => main([], repo)),
      1,
      "deleted",
    );
  } finally {
    cleanup();
  }
});

test("negative fixtures: paths outside the kit roots or the repository are rejected", () => {
  for (const bad of [
    "/etc/passwd",
    "../x.json",
    "tokens/../../x",
    "src/app/page.tsx",
    "tokens/",
    "tokens\\a",
    "tokens//a.json",
    "./tokens/a.json",
  ])
    assert.ok(kitPathError(bad), bad);
  for (const good of [
    "tokens/pack.tokens.json",
    "src/design/theme.css",
    "src/shared/ui/button.tsx",
  ])
    assert.equal(kitPathError(good), null, good);
  const entry = { path: "../x", source: "a", sha256: sha256("") };
  const lock = parseLock({ kit: { repository: "r", path: "p", commit }, files: [entry] });
  assert.equal(lockErrors(lock, () => Buffer.from("")).length, 1);
  const { repo, kit, cleanup } = fixture();
  try {
    writeFileSync(
      path.join(kit, "kit.manifest.json"),
      JSON.stringify({ files: [{ source: "tokens/pack.tokens.json", path: "../escape.json" }] }),
    );
    assert.throws(() => sync(kit, commit, repo), /leave the repository/);
  } finally {
    cleanup();
  }
});

test("lock parsing rejects short commits, bad hashes, empty lists and duplicates", () => {
  const base = {
    kit: { repository: "r", path: "p", commit },
    files: [{ path: "tokens/a.json", source: "a", sha256: sha256("a") }],
  };
  assert.doesNotThrow(() => parseLock(base));
  assert.throws(
    () => parseLock({ ...base, kit: { ...base.kit, commit: "abc" } }),
    /full commit SHA/,
  );
  assert.throws(
    () => parseLock({ ...base, files: [{ ...base.files[0], sha256: "XYZ" }] }),
    /64 lowercase/,
  );
  assert.throws(() => parseLock({ ...base, files: [] }), /no files/);
  assert.throws(() => parseLock({ kit: base.kit }));
  const duplicated = parseLock({ ...base, files: [base.files[0], base.files[0]] });
  assert.ok(
    lockErrors(duplicated, () => Buffer.from("a")).some((error) => error.includes("twice")),
  );
});

test("the repository itself passes: no lock is committed until the kit exists", () => {
  assert.equal(
    quiet(() => main([])),
    0,
  );
  assert.equal(
    quiet(() => main(["--sync", "nowhere"])),
    2,
  );
});
