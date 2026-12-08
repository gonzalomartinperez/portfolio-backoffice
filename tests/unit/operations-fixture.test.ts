import assert from "node:assert/strict";
import type { Server } from "node:http";
import { test } from "vitest";
import {
  operationsFixtureToken,
  startOperationsFixture,
} from "../../scripts/operations-fixture.ts";
import { parseProductReport } from "../../src/features/analytics/adapters/validate-report.ts";
import { defaultReportSelection } from "../../src/features/analytics/domain/report.ts";
import { feedbackPayload } from "../fixtures/feedback.ts";
import { operationalPayload } from "../fixtures/operations.ts";
import { productPayload } from "../fixtures/product-analytics.ts";

test("operational fixture authenticates every read and exposes immutable failure modes", async () => {
  for (const mode of ["available", "unavailable", "malformed"]) {
    const server = await startOperationsFixture({ port: 0, mode });
    try {
      const address = server.address();
      if (!address || typeof address === "string") throw new Error("Missing fixture port");
      const url = `http://127.0.0.1:${address.port}/internal/ops/v1/status`;
      assert.equal((await fetch(url)).status, 401);
      const response = await fetch(url, {
        headers: { Authorization: `Bearer ${operationsFixtureToken}` },
      });
      assert.equal(response.headers.get("cache-control"), "no-store");
      assert.equal(response.status, mode === "unavailable" ? 503 : 200);
      if (mode === "available") assert.match(await response.text(), /fixture-1/);
      if (mode === "malformed") assert.deepEqual(await response.json(), { status: "unsupported" });
      const detailed = `http://127.0.0.1:${address.port}/internal/ops/v2/product-analytics`;
      assert.equal((await fetch(detailed)).status, 401);
      const report = await fetch(detailed, {
        headers: { Authorization: `Bearer ${operationsFixtureToken}` },
      });
      assert.equal(report.status, mode === "unavailable" ? 503 : 200);
      if (mode === "available") {
        assert.equal(
          parseProductReport(await report.json(), defaultReportSelection).totals.views,
          4,
        );
        for (const query of [
          "?section=about&region_id=home-featured",
          "?offset=3",
          "?period=day&period=month",
          "?unknown=1",
        ])
          assert.equal(
            (
              await fetch(detailed + query, {
                headers: { Authorization: `Bearer ${operationsFixtureToken}` },
              })
            ).status,
            422,
          );
      }
      if (mode === "malformed") assert.deepEqual(await report.json(), { status: "unsupported" });
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    }
  }
  assert.throws(() => startOperationsFixture({ mode: "unknown" }));
});

test("operational fixture routes summary reads, rejects unknown paths and keeps malformed detailed output", async () => {
  const server = await startOperationsFixture({ port: 0 });
  const malformed = await startOperationsFixture({ port: 0, mode: "malformed" });
  try {
    const headers = { Authorization: `Bearer ${operationsFixtureToken}` };
    const base = (target: Server) => {
      const address = target.address();
      if (!address || typeof address === "string") throw new Error("Missing fixture port");
      return `http://127.0.0.1:${address.port}`;
    };
    assert.equal((await fetch(`${base(server)}/internal/ops/v1/unknown`)).status, 404);
    assert.equal(
      (await fetch(`${base(server)}/internal/ops/v1/status?x=1`, { headers })).status,
      404,
    );
    assert.deepEqual(
      await (await fetch(`${base(server)}/internal/ops/v1/feedback`, { headers })).json(),
      feedbackPayload,
    );
    assert.deepEqual(
      await (await fetch(`${base(server)}/internal/ops/v1/product-analytics`, { headers })).json(),
      productPayload,
    );
    assert.deepEqual(
      await (await fetch(`${base(server)}/internal/ops/v1/status`, { headers })).json(),
      operationalPayload,
    );
    assert.deepEqual(
      await (
        await fetch(`${base(malformed)}/internal/ops/v2/product-analytics`, { headers })
      ).json(),
      { status: "unsupported" },
    );
    assert.equal(
      (await fetch(`${base(malformed)}/internal/ops/v2/product-analytics?unknown=1`, { headers }))
        .status,
      422,
    );
  } finally {
    for (const target of [server, malformed]) {
      target.closeAllConnections();
      await new Promise<void>((resolve, reject) =>
        target.close((error) => (error ? reject(error) : resolve())),
      );
    }
  }
});
