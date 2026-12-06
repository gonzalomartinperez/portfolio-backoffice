import assert from "node:assert/strict";
import { createServer, request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, test } from "vitest";
import { startTestProxy } from "../../scripts/test-proxy.ts";

const servers: Server[] = [];
afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve) => {
          server.closeAllConnections();
          server.close(() => resolve());
        }),
    ),
  );
});

function listen(server: Server): Promise<number> {
  servers.push(server);
  return new Promise((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve((server.address() as AddressInfo).port)),
  );
}

// A client path of http://evil/x is sent as-is, producing an absolute-form request line.
function send(port: number, path: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port, method: "GET", path }, (res) => {
      let body = "";
      res.on("data", (chunk) => {
        body += chunk;
      });
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body }));
    });
    req.on("error", reject);
    req.end();
  });
}

async function setup(): Promise<{ proxyPort: number; hits: string[] }> {
  const hits: string[] = [];
  const web = createServer((req, res) => {
    hits.push(req.url ?? "");
    res.end("web");
  });
  const webPort = await listen(web);
  const proxy = await startTestProxy(0, `http://127.0.0.1:${webPort}`);
  servers.push(proxy);
  return { proxyPort: (proxy.address() as AddressInfo).port, hits };
}

test("origin-form paths are forwarded to the fixed web origin", async () => {
  const { proxyPort, hits } = await setup();
  const result = await send(proxyPort, "/a/b?c=1");
  assert.deepEqual(result, { status: 200, body: "web" });
  assert.deepEqual(hits, ["/a/b?c=1"]);
});

test("absolute-form and protocol-relative request URLs get 400 and are never forwarded", async () => {
  const { proxyPort, hits } = await setup();
  for (const path of ["http://evil/x", "//evil/x", "evil/x"]) {
    const result = await send(proxyPort, path);
    assert.equal(result.status, 400, path);
  }
  assert.deepEqual(hits, []);
});
