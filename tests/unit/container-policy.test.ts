import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "vitest";
import {
  configFromRunCommand,
  containerLimits,
  detachedRunCommands,
  dockerSizeBytes,
  main,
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
  assert.equal(detachedRunCommands(readFileSync(".github/workflows/ci.yml", "utf8")).length, 3);
});

test("workflow policy check rejects each weakened flag", () => {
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
});

test("detection survives other spellings of a detached run, and comments are not commands", () => {
  const base = longRun.replace("docker run -d", "docker run");
  for (const head of [
    "docker run --detach",
    "docker  run  -d",
    "docker container run -d",
    "docker run -itd",
    "sudo docker run -dt",
  ]) {
    const weak = base.replace("docker run", head).replace("--read-only ", "");
    assert.equal(detachedRunCommands(weak).length, 1, head);
    assert.equal(workflowPolicyErrors(weak, "ci.yml").length, 1, head);
  }
  assert.equal(detachedRunCommands(`# ${longRun.replaceAll("\\\n", "")}`).length, 0);
  assert.equal(detachedRunCommands("run: docker run --rm image\n").length, 0);
  assert.equal(detachedRunCommands("echo hi; docker run -d --name x image").length, 1);
});

test("a repeated scalar flag, a forbidden flag or a weaker option fails even beside a valid one", () => {
  for (const extra of [
    "--memory=8g",
    "--cpus=4",
    "--pids-limit=-1",
    "--privileged",
    "--cap-add SYS_ADMIN",
    "--cap-add=NET_ADMIN",
    "--security-opt seccomp=unconfined",
    "--user root",
    "--user=0:0",
    "--pid=host",
    "--device /dev/kmsg",
  ]) {
    const errors = workflowPolicyErrors(
      longRun.replace("--read-only", `${extra} --read-only`),
      "ci.yml",
    );
    assert.equal(errors.length, 1, extra);
  }
  assert.deepEqual(
    workflowPolicyErrors(
      longRun.replace("--read-only", "--user 65532:65532 --read-only"),
      "ci.yml",
    ),
    [],
  );
});

test("the CLI covers every workflow and fails when it recognises no detached container", () => {
  assert.equal(quietMain([]), 0);
  assert.equal(quietMain([".github/workflows/nightly.yml"]), 1);
});

const quietMain = (args: string[]) => {
  const log = console.log;
  const error = console.error;
  console.log = () => undefined;
  console.error = () => undefined;
  try {
    return main(args);
  } finally {
    console.log = log;
    console.error = error;
  }
};

test("run flag parsing converts memory units and CPU shares", () => {
  assert.equal(runMemoryBytes("512m"), 512 * 1024 ** 2);
  assert.equal(runMemoryBytes("1G"), 1024 ** 3);
  assert.throws(() => runMemoryBytes("lots"));
  assert.equal(configFromRunCommand(longRun).nanoCpus, containerLimits.nanoCpus);
});

test("hardening bypasses: comment continuations, aliases, host network, socket and swap", () => {
  const base = longRun.replace("docker run -d", "docker run -d");
  assert.equal(detachedRunCommands("# note \\\ndocker run -d img").length, 1);
  assert.equal(detachedRunCommands("docker run --detach=true img").length, 1);
  for (const [from, to] of [
    ["--memory=512m", "-m 8g --memory-swap 8g"],
    ["--read-only", "-u root --read-only"],
    ["--read-only", "--network host --read-only"],
    ["--read-only", "--net=host --read-only"],
    ["--read-only", "-v /var/run/docker.sock:/var/run/docker.sock --read-only"],
    ["--memory-swap=512m", "--memory-swap=-1"],
    ["--memory-swap=512m", ""],
  ] as const)
    assert.equal(workflowPolicyErrors(base.replace(from, to), "ci.yml").length, 1, to);
});
