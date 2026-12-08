import assert from "node:assert/strict";
import { test } from "vitest";
import {
  verifyProjectDatabase,
  verifySessionFixture,
} from "../../scripts/check-project-fixture.ts";

const authority = { containerId: "a".repeat(64), fixtureId: "b".repeat(32) };
const connection = "postgresql://portfolio_iam_runtime:synthetic@127.0.0.1:59443/portfolio_iam";
const metadata = () => ({
  Id: authority.containerId,
  Config: {
    Image: "portfolio-assistant-postgres:synthetic-fixture",
    Labels: {
      "io.gmperez.portfolio-project-fixture": authority.fixtureId,
      "org.opencontainers.image.source":
        "https://github.com/gonzalomartinperez/portfolio-assistant-api",
    },
  },
  State: { Running: true },
  NetworkSettings: {
    Ports: { "5432/tcp": [{ HostIp: "127.0.0.1", HostPort: "59443" }] },
  },
});
test("project IAM fixture requires exact active owned loopback metadata", () => {
  verifyProjectDatabase(connection, authority, "portfolio_iam_runtime", metadata);
  for (const fault of ["identity", "owner", "source", "stopped", "public", "port", "extra"]) {
    const value = metadata();
    if (fault === "identity") value.Id = "c".repeat(64);
    if (fault === "owner")
      value.Config.Labels["io.gmperez.portfolio-project-fixture"] = "another-agent";
    if (fault === "source")
      value.Config.Labels["org.opencontainers.image.source"] = "https://untrusted.invalid";
    if (fault === "stopped") value.State.Running = false;
    if (fault === "public")
      value.NetworkSettings.Ports["5432/tcp"][0] = {
        HostIp: "0.0.0.0",
        HostPort: "59443",
      };
    if (fault === "port")
      value.NetworkSettings.Ports["5432/tcp"][0] = {
        HostIp: "127.0.0.1",
        HostPort: "1",
      };
    if (fault === "extra")
      value.NetworkSettings.Ports["5432/tcp"].push({
        HostIp: "::",
        HostPort: "59443",
      });
    assert.throws(() =>
      verifyProjectDatabase(connection, authority, "portfolio_iam_runtime", () => value),
    );
  }
});
test("missing authority and remote or elevated endpoints fail before inspection", () => {
  const forbidden = () => {
    throw new Error("unexpected inspection");
  };
  assert.throws(
    () =>
      verifyProjectDatabase(
        connection,
        { containerId: undefined, fixtureId: undefined },
        "portfolio_iam_runtime",
        forbidden,
      ),
    /identity is required/,
  );
  for (const value of [
    connection.replace("127.0.0.1", "remote.invalid"),
    connection.replace("portfolio_iam_runtime", "portfolio_bootstrap"),
    `${connection}?options=role%3Dportfolio_bootstrap`,
    `${connection}#ignored`,
  ]) {
    assert.throws(
      () => verifyProjectDatabase(value, authority, "portfolio_iam_runtime", forbidden),
      /endpoint or identity/,
    );
  }
});

test("signed fixture sessions require legacy isolation or verified project ownership", () => {
  const none = { containerId: undefined, fixtureId: undefined };
  verifySessionFixture(
    "http://localhost:3107",
    "postgres://fixture:synthetic@127.0.0.1:55443/backoffice_test",
    none,
  );
  verifySessionFixture("http://127.0.0.1:3317", connection, authority, metadata);
  for (const origin of [
    "https://shared.invalid",
    "invalid",
    "ftp://localhost",
    "http://localhost:3317/path",
    "http://fixture:synthetic@localhost:3317",
    "http://localhost:3317?target=shared",
  ])
    assert.throws(() => verifySessionFixture(origin, connection, authority, metadata));
  assert.throws(() => verifySessionFixture("http://127.0.0.1:3317", connection, none));
  assert.throws(() =>
    verifySessionFixture(
      "http://127.0.0.1:3317",
      connection,
      { ...authority, fixtureId: "c".repeat(32) },
      metadata,
    ),
  );
  assert.throws(() =>
    verifySessionFixture(
      "http://127.0.0.1:3317",
      connection.replace("portfolio_iam_runtime", "portfolio_iam_migrator"),
      authority,
      metadata,
    ),
  );
  assert.throws(() =>
    verifySessionFixture(
      "http://127.0.0.1:3317",
      connection.replace("127.0.0.1", "shared.invalid"),
      authority,
      metadata,
    ),
  );
});

test("project IAM fixture reports the first failing identity, endpoint and metadata check", () => {
  const run = (
    url: string,
    identity: { containerId?: string; fixtureId?: string },
    inspected: unknown,
    role: "portfolio_iam_runtime" | "portfolio_iam_migrator" = "portfolio_iam_runtime",
  ) =>
    verifyProjectDatabase(
      url,
      { containerId: identity.containerId, fixtureId: identity.fixtureId },
      role,
      () => inspected,
    );
  const rejects = (call: () => void, expected: RegExp) => assert.throws(call, expected);
  rejects(
    () => run(connection, { containerId: "short", fixtureId: "x" }, metadata()),
    /identity is required/,
  );
  rejects(() => run("not a url", authority, metadata()), /Invalid isolated IAM fixture connection/);
  rejects(
    () => run(connection, authority, metadata(), "portfolio_iam_migrator"),
    /endpoint or identity is invalid/,
  );
  rejects(() => run(`${connection}?x=1`, authority, metadata()), /endpoint or identity is invalid/);
  rejects(() => run(connection, authority, null), /Invalid IAM fixture metadata/);
  rejects(() => run(connection, authority, [metadata()]), /Invalid IAM fixture metadata/);
  rejects(
    () => run(connection, authority, { ...metadata(), State: null }),
    /Incomplete IAM fixture metadata/,
  );
  const noLabels = metadata();
  (noLabels.Config as { Labels: unknown }).Labels = "none";
  rejects(() => run(connection, authority, noLabels), /Missing IAM fixture ownership or ports/);
  const noPorts = metadata();
  (noPorts.NetworkSettings as { Ports: unknown }).Ports = null;
  rejects(() => run(connection, authority, noPorts), /Missing IAM fixture ownership or ports/);
  const image = metadata();
  image.Config.Image = "postgres:17";
  rejects(() => run(connection, authority, image), /does not match its owned loopback container/);
  const noBinding = metadata();
  (noBinding.NetworkSettings.Ports as Record<string, unknown>)["5432/tcp"] = [];
  rejects(
    () => run(connection, authority, noBinding),
    /does not match its owned loopback container/,
  );
});
