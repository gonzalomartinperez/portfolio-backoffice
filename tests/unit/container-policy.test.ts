import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "vitest";
import {
  configFromRunCommand,
  containerLimits,
  detachedRunCommands,
  dockerSizeBytes,
  measurementOrigin,
  runMemoryBytes,
  verifyContainerConfiguration,
  workflowPolicyErrors,
} from "../../scripts/container-policy.ts";

const profile = {
  readOnly: true,
  memory: containerLimits.memoryBytes,
  nanoCpus: containerLimits.nanoCpus,
  pids: containerLimits.pids,
  capDrop: ["ALL"],
  securityOpt: ["no-new-privileges"],
  logDriver: "local",
  logOptions: { "max-size": "10m", "max-file": "3" },
};

test("container acceptance rejects unbounded memory, PIDs, logs and weakened isolation", () => {
  verifyContainerConfiguration(profile);
  for (const changed of [
    { readOnly: false },
    { memory: 0 },
    { nanoCpus: 0 },
    { pids: -1 },
    { capDrop: [] },
    { securityOpt: [] },
    { logDriver: "json-file" },
    { logOptions: {} },
  ]) {
    assert.throws(() => verifyContainerConfiguration({ ...profile, ...changed }));
  }
});

test("measurements cannot contact a public origin or a credentialed URL", () => {
  assert.equal(measurementOrigin("http://127.0.0.1:3118"), "http://127.0.0.1:3118");
  for (const origin of [
    "https://assistant.gonzalomartinperez.com",
    "http://localhost",
    "http://user:password@localhost:3118",
    "http://localhost:3118/private",
    "http://localhost:3118/?key=fixture",
  ]) {
    assert.throws(() => measurementOrigin(origin));
  }
});

test("image disk usage is distinguished from content size and parsed without unit guessing", () => {
  assert.equal(dockerSizeBytes("955MB"), 955_000_000);
  assert.equal(dockerSizeBytes("512MiB"), 536_870_912);
  assert.equal(dockerSizeBytes("1.5GB"), 1_500_000_000);
  for (const value of ["", "unknown", "-1MB", "12", "infiniteGB"])
    assert.throws(() => dockerSizeBytes(value));
});

const longRun = `docker run -d --name assistant-browser --network "$NET" \\
  --read-only --tmpfs /tmp:size=32m \\
  --memory=512m --memory-swap=512m --cpus=0.75 --pids-limit=128 \\
  --stop-timeout=20 --log-driver=local --log-opt max-size=10m --log-opt max-file=3 \\
  --cap-drop ALL --security-opt no-new-privileges \\
  portfolio-backoffice:rc`;

test("workflow policy check accepts the tested profile and ignores one-shot runs", () => {
  const workflow = `docker run --rm --memory=64m image\n${longRun}\n`;
  assert.deepEqual(workflowPolicyErrors(workflow, "ci.yml"), []);
  assert.equal(detachedRunCommands(workflow).length, 1);
  assert.deepEqual(
    workflowPolicyErrors(readFileSync(".github/workflows/ci.yml", "utf8"), "ci"),
    [],
  );
});

test("workflow policy check rejects each weakened flag and a missing container", () => {
  for (const [from, to] of [
    ["--read-only ", ""],
    ["--memory=512m", "--memory=1g"],
    ["--cpus=0.75", "--cpus=2"],
    ["--pids-limit=128", "--pids-limit=0"],
    ["--cap-drop ALL", ""],
    ["--security-opt no-new-privileges", ""],
    ["--log-driver=local", "--log-driver=json-file"],
    ["--log-opt max-size=10m", "--log-opt max-size=1g"],
    ["--stop-timeout=20", "--stop-timeout=5"],
  ] as const) {
    assert.equal(workflowPolicyErrors(longRun.replace(from, to), "ci.yml").length, 1, from);
  }
  assert.equal(workflowPolicyErrors("echo nothing", "ci.yml").length, 1);
});

test("run flag parsing converts memory units and CPU shares", () => {
  assert.equal(runMemoryBytes("512m"), 512 * 1024 ** 2);
  assert.equal(runMemoryBytes("1G"), 1024 ** 3);
  assert.throws(() => runMemoryBytes("lots"));
  assert.equal(configFromRunCommand(longRun).nanoCpus, containerLimits.nanoCpus);
});
