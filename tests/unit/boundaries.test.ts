import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "vitest";
import {
  boundaryErrors as allBoundaryErrors,
  architectureSourceFile,
  moduleGraphErrors,
  PROCESS_ENV_ALLOWED,
  processEnvReads,
  treeErrors,
} from "../../scripts/check-boundaries.ts";

// The subpath-import rule (guards.ts) has its own test; these cases exercise the layer rules.
const boundaryErrors = (file: string, source: string) =>
  allBoundaryErrors(file, source).filter((error) => !error.startsWith("relative import climbs"));

test("unknown source placements fail closed even without imports", () => {
  for (const file of [
    "src/features/auth/infrastructure/store.ts",
    "src/features/auth/model.ts",
    "src/features/auth/domain.ts",
    "src/features/new-feature/infrastructure/value.mts",
    "src/features/auth/entry/helper.ts",
    "src/shared/infrastructure/store.cts",
    "src/unclassified.ts",
    "src/unknown/value.tsx",
  ]) {
    for (const source of ["", "export const value = 1", 'import { Pool } from "pg"']) {
      assert.ok(boundaryErrors(file, source).includes("unclassified source"), file);
      assert.ok(
        moduleGraphErrors({ [file]: source }).some((error) =>
          error.startsWith("unclassified source:"),
        ),
        file,
      );
    }
  }
});

test("source placement recognizes the owned layers and exact composition entries", () => {
  for (const file of [
    "src/features/auth/domain/value.ts",
    "src/features/auth/application/value.ts",
    "src/features/auth/adapters/value.ts",
    "src/features/auth/presentation/value.tsx",
    "src/features/auth/entry.tsx",
    "src/features/new-feature/domain/nested/value.mts",
    "src/app/api/ready/route.ts",
    "src/server/auth/config.ts",
    "src/shared/http/value.ts",
    "src/shared/ui/button.tsx",
    "src/shared/metric/metric.ts",
    "src/shared/accessibility/skip-link.tsx",
    "src/proxy.ts",
  ]) {
    assert.deepEqual(boundaryErrors(file, "export const value = 1"), [], file);
    assert.deepEqual(moduleGraphErrors({ [file]: "" }), [], file);
  }
});

test("source dependency boundaries and public environment allowlist", () => {
  const sources: Record<string, string> = {};
  for (const file of readdirSync("src", {
    recursive: true,
    encoding: "utf8",
  }).filter(architectureSourceFile)) {
    const name = `src/${file}`;
    sources[name] = readFileSync(name, "utf8");
    assert.deepEqual(boundaryErrors(name, readFileSync(name, "utf8")), [], name);
  }
  assert.deepEqual(moduleGraphErrors(sources), []);
});

test("source collection cannot hide ESM/CommonJS TypeScript dependency violations", () => {
  for (const extension of ["mts", "cts"]) {
    const candidates = {
      "src/features/auth/domain/value.ts": `import "./opaque.${extension}"`,
      [`src/features/auth/domain/opaque.${extension}`]: 'import "react"',
    };
    const sources = Object.fromEntries(
      Object.entries(candidates).filter(([file]) => architectureSourceFile(file)),
    );
    assert.equal(Object.keys(sources).length, 2);
    const violations = Object.entries(sources).flatMap(([file, source]) =>
      boundaryErrors(file, source),
    );
    assert.ok(violations.includes("domain dependency"));
    for (const specifier of [`.${extension}`, extension === "mts" ? ".mjs" : ".cjs"]) {
      assert.ok(
        moduleGraphErrors({
          "src/client.tsx": `"use client"; import "./opaque${specifier}"`,
          [`src/opaque.${extension}`]: 'import "server-only"',
        }).some((error) => error.startsWith("client reaches server")),
      );
    }
    assert.ok(
      moduleGraphErrors({
        "src/a.ts": 'import "./folder"',
        [`src/folder/index.${extension}`]: 'import "../a.ts"',
      }).some((error) => error.startsWith("import cycle")),
    );
  }
});
test("boundaries resolve traversal and inspect dynamic and type-only imports", () => {
  const domain = "src/features/operations/domain/example.ts";
  for (const source of [
    'import x from "./../adapters/api"',
    'const x=import("../adapters/api")',
    'type X=import("../adapters/api").X',
    'const x=require("react")',
    "const x=import(destination)",
    'import x = require("react")',
  ])
    assert.notEqual(boundaryErrors(domain, source).length, 0, source);
  assert.deepEqual(boundaryErrors(domain, 'import type {Message} from "./models"'), []);
  assert.notEqual(
    boundaryErrors(
      "src/features/operations/application/example.ts",
      'import x from "./../presentation/chat"',
    ).length,
    0,
  );
});

test("architecture detects relative/dynamic cycles and indirect client-to-server leaks", () => {
  for (const source of [
    'export * from "./b"',
    'const b = import("./b.ts")',
    'type B = import("./b.ts").B',
  ])
    assert.ok(
      moduleGraphErrors({
        "src/a.ts": source,
        "src/b.ts": 'import "./a.ts"',
      }).some((error) => error.startsWith("import cycle")),
    );
  assert.ok(
    moduleGraphErrors({
      "src/view.tsx": '"use client"; import "./helper"',
      "src/helper.ts": 'export * from "./private"',
      "src/private.ts": 'import "server-only";',
    }).some((error) => error.startsWith("client reaches server")),
  );
  assert.deepEqual(
    moduleGraphErrors({
      "src/app/view.tsx": '"use client"; import "../server/action"',
      "src/server/action.ts":
        '"use server"; import "./private"; export async function act(){return {ok:true}}',
      "src/server/private.ts": 'import "server-only";',
    }),
    [],
  );
});

test("all feature cores reject platform I/O and adapters cannot render presentation", () => {
  for (const feature of ["auth", "operations", "feedback", "analytics"])
    for (const source of [
      'fetch("/api")',
      "process.env.SECRET",
      'globalThis.fetch("/api")',
      'import "../store.ts"',
    ])
      assert.ok(
        boundaryErrors(`src/features/${feature}/application/example.ts`, source).length > 0,
      );
  assert.ok(
    boundaryErrors(
      "src/features/operations/adapters/example.ts",
      'import "../presentation/dashboard"',
    ).includes("adapter outer dependency"),
  );
});

test("the pure layers may use shared/metric and nothing else under shared/", () => {
  const metric = 'import type { Metric } from "../../../shared/metric/metric.ts"';
  for (const layer of ["domain", "application"])
    assert.deepEqual(boundaryErrors(`src/features/feedback/${layer}/x.ts`, metric), [], layer);
  const ui = 'import { numberFormat } from "../../../shared/ui/intl.ts"';
  assert.ok(boundaryErrors("src/features/feedback/domain/x.ts", ui).includes("domain dependency"));
  assert.ok(
    boundaryErrors("src/features/feedback/application/x.ts", ui).includes("application dependency"),
  );
  // A sibling feature stays out of reach, with or without the metric allowance.
  assert.ok(
    boundaryErrors(
      "src/features/feedback/domain/x.ts",
      'import "../../operations/domain/models.ts"',
    ).includes("domain dependency"),
  );
});

test("owned application, fixtures and tooling remain type-checked TypeScript", () => {
  for (const directory of ["src", "scripts", "tests"]) {
    const javascript = readdirSync(directory, {
      recursive: true,
      encoding: "utf8",
    }).filter((file) => /\.(?:cjs|mjs|js|jsx)$/.test(file));
    assert.deepEqual(
      javascript,
      [],
      `${directory}: authored JavaScript needs an explicit compatibility decision`,
    );
  }
});

test("platform guards distinguish model properties from browser globals", () => {
  for (const layer of ["domain", "application"]) {
    const file = `src/features/analytics/${layer}/example.ts`;
    assert.deepEqual(
      boundaryErrors(
        file,
        "interface Report { window: string } function period(report: Report) { return report.window; }",
      ),
      [],
    );
    for (const source of [
      "const current = window.location;",
      "const current = globalThis.window;",
      "interface Report { window: typeof window }",
      "const { location } = window;",
    ])
      assert.ok(boundaryErrors(file, source).length > 0, source);
  }
});

test("client boundaries reject authentication infrastructure imports", () => {
  for (const module of [
    "server/auth/session",
    "server/auth/config",
    "server/auth/runtime",
    "features/auth/adapters/store",
  ]) {
    assert.notEqual(
      boundaryErrors("src/components/example.tsx", `"use client"; import x from "../${module}"`)
        .length,
      0,
      module,
    );
  }
});

test("client directives remain effective after comments and inside transitive import-equals graphs", () => {
  assert.ok(
    boundaryErrors("src/components/example.tsx", '// Header\n"use client"; import "node:fs"')
      .length > 0,
  );
  assert.ok(
    moduleGraphErrors({
      "src/view.tsx": '// Header\n"use client"; import "./helper"',
      "src/helper.ts": 'import database = require("./private")',
      "src/private.ts": 'import { Pool } from "pg"',
    }).some((error) => error.startsWith("client reaches server")),
  );
});

test("client graph resolves emitted JavaScript specifiers and rejects computed loaders", () => {
  assert.ok(
    moduleGraphErrors({
      "src/view.tsx": '"use client"; import "./helper.js"',
      "src/helper.ts": 'import "server-only"',
    }).some((error) => error.startsWith("client reaches server")),
  );
  assert.ok(
    moduleGraphErrors({
      "src/view.tsx": '"use client"; import "./helper"',
      "src/helper.ts": "const module = import(destination)",
    }).some((error) => error.startsWith("client computed dependency")),
  );
});

const G1 = "process.env outside src/server/env.ts";

test("G1 rejects every spelling of a process.env read outside env.ts", () => {
  for (const source of [
    "export const x = process.env.A",
    'export const x = process["env"].A',
    "export const x = process.env",
    "export const { env } = process",
    "export const { env: variables } = process",
    "export const x = globalThis.process.env.A",
    'import { env } from "node:process"',
    'import { env as variables } from "process"',
    'import * as p from "node:process"; export const x = p.env',
    'import proc from "node:process"; export const x = proc.env',
    "const p = process; export const x = p.env",
    "export const x = global.process.env.A",
    'export const x = require("node:process").env',
    "export const x = { ...process }",
    "export const x = f(process)",
  ])
    for (const file of [
      "src/server/operations.ts",
      "src/app/page.tsx",
      "src/features/auth/adapters/store.ts",
    ])
      assert.ok(boundaryErrors(file, source).includes(G1), `${file}: ${source}`);
});

test("G1 allows env.ts, the documented proxy exception and unrelated process uses", () => {
  assert.deepEqual(boundaryErrors("src/server/env.ts", "export const x = process.env"), []);
  assert.deepEqual(boundaryErrors("src/proxy.ts", "export const x = process.env.A"), []);
  for (const source of [
    "export const x = process.cwd()",
    'import { cwd } from "node:process"',
    "export const x = { env: 1 }.env",
    "export const x = typeof process",
    "export const x = process.cwd() + process.platform",
  ])
    assert.ok(!boundaryErrors("src/server/operations.ts", source).includes(G1), source);
});

test("every G1 exception still matches a real read, so none can linger", () => {
  for (const file of PROCESS_ENV_ALLOWED)
    assert.ok(processEnvReads(file, readFileSync(file, "utf8")) > 0, file);
});

test("G2 rejects computed imports in app files", () => {
  assert.ok(
    boundaryErrors(
      "src/app/page.tsx",
      "const x = import(`../features/auth/adapters/" + "$" + "{name}`)",
    ).includes("computed dependency"),
  );
});

test("G2 keeps app routes and pages behind server, presentation, entry and shared", () => {
  const app = "src/app/(operations)/page.tsx";
  for (const source of [
    'import x from "../../features/auth/adapters/store.ts"',
    'import x from "@/features/operations/application/read"',
    'import x from "../../features/operations/domain/models"',
    'import { Pool } from "pg"',
    'import { betterAuth } from "better-auth"',
    'import x from "better-auth/api"',
    'const x = import("../../features/auth/adapters/store.ts")',
    'import x from "@better-auth/core"',
    'import x from "../../features/auth/adapters/../adapters/store.ts"',
    // Protected data goes through server/dal; the lower-level readers are off limits (G2).
    'import x from "../../server/operations"',
  ])
    assert.ok(
      boundaryErrors(app, source).some((error) => error.startsWith("app ")),
      source,
    );
  for (const source of [
    'import x from "../../features/operations/presentation/dashboard"',
    'import x from "../../features/auth/entry.tsx"',
    'import x from "@/features/operations/presentation/dashboard"',
    'import x from "../../server/dal/overview"',
    'import x from "../../shared/ui/button-link"',
    'import x from "./local"',
  ])
    assert.deepEqual(boundaryErrors(app, source), [], source);
  assert.deepEqual(
    boundaryErrors("src/features/auth/adapters/store.ts", 'import { Pool } from "pg"'),
    [],
  );
});

test("the CLI exits 0 on a clean tree and 1 with the violation when a layer is crossed", () => {
  assert.deepEqual(treeErrors(), []);
  const script = path.resolve("scripts/check-boundaries.ts");
  const root = mkdtempSync(path.join(tmpdir(), "boundaries-"));
  try {
    const layer = path.join(root, "src/features/auth/domain");
    mkdirSync(layer, { recursive: true });
    const run = () => spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" });
    assert.equal(run().status, 0);
    writeFileSync(path.join(layer, "value.ts"), 'import "react"\n');
    const result = run();
    assert.equal(result.status, 1);
    assert.match(result.stderr, /domain dependency/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
