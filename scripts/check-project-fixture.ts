import { execFileSync } from "node:child_process";

export type Authority = {
  containerId: string | undefined;
  fixtureId: string | undefined;
};
const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function inspectContainer(identity: string): unknown {
  try {
    return JSON.parse(
      execFileSync("docker", ["container", "inspect", "--format", "{{json .}}", identity], {
        encoding: "utf8",
        timeout: 10000,
        stdio: "pipe",
      }),
    );
  } catch {
    throw new Error("Cannot verify the isolated IAM fixture container");
  }
}

function requireIdentity(authority: Authority): string {
  if (
    !authority.containerId ||
    !authority.fixtureId ||
    !/^[a-f0-9]{64}$/.test(authority.containerId) ||
    !/^[a-f0-9]{32}$/.test(authority.fixtureId)
  )
    throw new Error("Explicit isolated IAM fixture identity is required");
  return authority.containerId;
}

function requireEndpoint(connection: string, role: string): URL {
  let url: URL;
  try {
    url = new URL(connection);
  } catch {
    throw new Error("Invalid isolated IAM fixture connection");
  }
  if (
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    url.hostname !== "127.0.0.1" ||
    url.pathname !== "/portfolio_iam" ||
    url.username !== role ||
    url.search ||
    url.hash
  )
    throw new Error("Isolated IAM fixture endpoint or identity is invalid");
  return url;
}

function requireMetadataSections(metadata: unknown) {
  if (!record(metadata)) throw new Error("Invalid IAM fixture metadata");
  const { Config: config, State: state, NetworkSettings: network } = metadata;
  if (!record(config) || !record(state) || !record(network))
    throw new Error("Incomplete IAM fixture metadata");
  const labels = config.Labels;
  const ports = network.Ports;
  if (!record(labels) || !record(ports)) throw new Error("Missing IAM fixture ownership or ports");
  return { metadata, config, state, labels, ports };
}

function ownsLoopbackBinding(bindings: unknown, port: string): boolean {
  const binding = Array.isArray(bindings) && bindings.length === 1 ? bindings[0] : null;
  return record(binding) && binding.HostIp === "127.0.0.1" && binding.HostPort === port;
}

export function verifyProjectDatabase(
  connection: string,
  authority: Authority,
  role: "portfolio_iam_runtime" | "portfolio_iam_migrator",
  inspect: (identity: string) => unknown = inspectContainer,
): void {
  const containerId = requireIdentity(authority);
  const url = requireEndpoint(connection, role);
  const { metadata, config, state, labels, ports } = requireMetadataSections(inspect(containerId));
  if (
    metadata.Id !== authority.containerId ||
    state.Running !== true ||
    typeof config.Image !== "string" ||
    !config.Image.startsWith("portfolio-assistant-postgres:") ||
    labels["io.gmperez.portfolio-project-fixture"] !== authority.fixtureId ||
    labels["org.opencontainers.image.source"] !==
      "https://github.com/gonzalomartinperez/portfolio-assistant-api" ||
    !ownsLoopbackBinding(ports["5432/tcp"], url.port)
  )
    throw new Error("IAM fixture does not match its owned loopback container");
}

export function verifySessionFixture(
  origin: string,
  connection: string,
  authority: Authority,
  inspect?: (identity: string) => unknown,
): void {
  let target: URL;
  let database: URL;
  try {
    target = new URL(origin);
    database = new URL(connection);
  } catch {
    throw new Error("Fixture sessions require valid loopback origin/database");
  }
  if (
    !["http:", "https:"].includes(target.protocol) ||
    !["localhost", "127.0.0.1", "[::1]"].includes(target.hostname) ||
    target.pathname !== "/" ||
    target.search ||
    target.hash ||
    target.username ||
    target.password
  )
    throw new Error("Fixture sessions require loopback origin/database");
  if (authority.containerId || authority.fixtureId) {
    verifyProjectDatabase(connection, authority, "portfolio_iam_runtime", inspect);
  } else if (
    !["postgres:", "postgresql:"].includes(database.protocol) ||
    !["localhost", "127.0.0.1", "[::1]"].includes(database.hostname) ||
    !/(test|fixture)/.test(database.pathname) ||
    database.search ||
    database.hash
  )
    throw new Error("Fixture sessions require loopback origin/database and a test/fixture name");
}
