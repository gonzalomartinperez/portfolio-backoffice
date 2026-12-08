import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { load } from "js-yaml";
import { test } from "vitest";
import { field, list, record } from "../../scripts/json.ts";

const app = "infra/docker/app/Dockerfile";
function rules(file: string) {
  return readFileSync(file, "utf8")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"));
}

// Deliberately checks this catalog's limited grammar, not a general Docker ignore parser.
function admitted(file: string, policy: string[]) {
  let allowed = true;
  for (const rule of policy) {
    const include = rule.startsWith("!");
    const pattern = include ? rule.slice(1) : rule;
    assert.match(
      pattern,
      /^(?:\*{1,2}|\*\*\/(?:\.env\*|\*\.(?:pem|key|p12|pfx))|[\w./-]+(?:\*\*)?)$/,
    );
    const match =
      pattern === "*" || pattern === "**"
        ? true
        : pattern.startsWith("**/")
          ? pattern === "**/.env*"
            ? file.split("/").some((part) => part.startsWith(".env"))
            : file.endsWith(pattern.slice(4))
          : pattern.endsWith("/**")
            ? file.startsWith(pattern.slice(0, -2))
            : pattern.endsWith("/")
              ? file === pattern.slice(0, -1)
              : file === pattern;
    if (match) allowed = include;
  }
  return allowed;
}
function filesIn(path: string): string[] {
  return readdirSync(path, { withFileTypes: true }).flatMap((entry) => {
    const name = `${path}/${entry.name}`;
    return entry.isDirectory() ? filesIn(name) : [name];
  });
}

test("only canonical recipes exist and app COPY inputs remain in root context", () => {
  assert.equal(existsSync("Dockerfile"), false);
  assert.equal(existsSync("Dockerfile.postgres"), false);
  assert.ok(existsSync(app));
  assert.equal(existsSync("infra/docker/postgres/Dockerfile"), false);
  assert.equal(existsSync("infra/docker/postgres/Dockerfile.dockerignore"), false);
  const policy = rules(`${app}.dockerignore`);
  const recipe = readFileSync(app, "utf8");
  for (const line of recipe.split("\n")) {
    if (!line.startsWith("COPY ") || line.includes("--from=")) continue;
    const sources = line.split(/\s+/).slice(1, -1);
    for (const source of sources) {
      assert.ok(existsSync(source), `Missing root-context COPY input: ${source}`);
      const candidates = policy.includes(`!${source}/**`) ? filesIn(source) : [source];
      for (const file of candidates)
        assert.ok(admitted(file, policy), `Excluded COPY input: ${file}`);
    }
  }
});

test("the image build receives the PostCSS config that compiles Tailwind", () => {
  // Without .postcssrc.json Next builds src/app/style.css as plain CSS: every utility class
  // (buttons, motion, layout) is silently missing from the image the browser suite runs against.
  const recipe = readFileSync(app, "utf8");
  assert.match(recipe, /^COPY .*\.postcssrc\.json /m);
  assert.ok(admitted(".postcssrc.json", rules(`${app}.dockerignore`)));
});

test("each context fails closed for private, unrelated and secret-shaped inputs", () => {
  const appPolicy = rules(`${app}.dockerignore`);
  const fallback = rules(".dockerignore");
  assert.deepEqual(fallback, ["**"]);
  for (const file of [
    ".env.local",
    "src/.env.production",
    "public/private.key",
    "src/nested/private.pem",
    "public/identity.p12",
    "src/identity.pfx",
    ".git/config",
    ".artifacts/session.json",
    "tests/fixture.ts",
    "docs/notes.md",
    "node_modules/tool/index.js",
    "infra/docker/postgres/Dockerfile",
  ]) {
    assert.equal(admitted(file, appPolicy), false, file);
    assert.equal(admitted(file, fallback), false, file);
  }
  for (const file of [
    "package.json",
    "package-lock.json",
    "src/app/page.tsx",
    "scripts/auth-migrate.ts",
    "migrations/0001_access.sql",
    "migrations/0002_audit.sql",
  ]) {
    assert.ok(admitted(file, appPolicy), file);
  }
});

test("CI and dependency discovery select owned recipes and never build a sibling repository", () => {
  const workflow = record(load(readFileSync(".github/workflows/ci.yml", "utf8")));
  const steps = list(field(workflow, "jobs", "build", "steps"));
  const build = steps.find((step) => field(step, "with", "file") === app);
  assert.equal(field(build, "with", "context"), ".");
  assert.equal(field(build, "with", "file"), app);
  for (const job of Object.keys(record(workflow.jobs))) {
    for (const step of list(field(workflow, "jobs", job, "steps") ?? [])) {
      assert.equal(field(step, "with", "repository"), undefined, job);
      assert.doesNotMatch(JSON.stringify(step), /portfolio-assistant-api|api-compatibility/, job);
    }
  }
  const dependabot = record(load(readFileSync(".github/dependabot.yml", "utf8")));
  const directories = list(dependabot.updates)
    .filter((entry) => field(entry, "package-ecosystem") === "docker")
    .map((entry) => field(entry, "directory"));
  assert.deepEqual(directories, ["/infra/docker/app"]);
  const release = record(load(readFileSync(".github/workflows/release.yml", "utf8")));
  assert.equal(field(release, "jobs", "publish", "permissions", "packages"), undefined);
});

test("current documented builds use explicit recipes and root context", () => {
  for (const file of ["docs/tutorials/first-run.md", "docs/reference/deployment-contract.md"]) {
    const commands = [...readFileSync(file, "utf8").matchAll(/docker build(?:x build)?[^`\n]+/g)];
    assert.ok(commands.length > 0, file);
    for (const [command] of commands) {
      assert.ok(command.includes(`-f ${app}`), `${file}: ${command}`);
      assert.ok(command.trimEnd().endsWith(" ."), `${file}: root context required`);
    }
  }
});

test("the canonical Dockerfile pins bases by digest and stamps OCI labels", () => {
  const source = readFileSync(app, "utf8");
  assert.match(source, /^ARG NODE_IMAGE=node:\d+\.\d+\.\d+-trixie-slim@sha256:[a-f0-9]{64}$/m);
  assert.match(
    source,
    /^ARG RUNTIME_IMAGE=gcr\.io\/distroless\/nodejs\d+-debian13:nonroot@sha256:[a-f0-9]{64}$/m,
  );
  assert.match(source, /^FROM \$\{NODE_IMAGE\} AS build$/m);
  assert.match(source, /^FROM \$\{RUNTIME_IMAGE\} AS runtime$/m);
  assert.match(source, /npm ci --ignore-scripts/);
  for (const label of [
    "title",
    "description",
    "documentation",
    "source",
    "version",
    "revision",
    "created",
    "licenses",
  ])
    assert.match(source, new RegExp(`org\\.opencontainers\\.image\\.${label}=`), label);
  assert.match(source, /^USER 65532:65532$/m);
  assert.doesNotMatch(source, /\bARG\b[^\n]*(SECRET|TOKEN|PASSWORD|KEY)/i);
});
