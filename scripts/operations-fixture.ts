import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { reportSelection } from "../src/features/analytics/presentation/selection.ts";
import { feedbackPayload } from "../tests/fixtures/feedback.ts";
import { operationalPayload } from "../tests/fixtures/operations.ts";
import { productPayload } from "../tests/fixtures/product-analytics.ts";
import { productReportPayload } from "../tests/fixtures/product-report.ts";

export const operationsFixtureToken = "public-loopback-operations-fixture";

const summaryPaths = [
  "/internal/ops/v1/status",
  "/internal/ops/v1/product-analytics",
  "/internal/ops/v1/feedback",
];
const detailedPath = "/internal/ops/v2/product-analytics";
const detailedKeys = ["period", "offset", "section", "region_id", "viewport", "locale"];

function respondJson(outgoing: ServerResponse, body: unknown): void {
  outgoing.setHeader("Content-Type", "application/json");
  outgoing.end(JSON.stringify(body));
}

function respondDetailed(url: URL, outgoing: ServerResponse, mode: string): void {
  if (
    [...url.searchParams.keys()].some(
      (key) => !detailedKeys.includes(key) || url.searchParams.getAll(key).length !== 1,
    )
  ) {
    outgoing.writeHead(422).end();
    return;
  }
  const selection = reportSelection({
    ...Object.fromEntries(url.searchParams),
    region: url.searchParams.get("region_id") ?? undefined,
    eventLocale: url.searchParams.get("locale") ?? undefined,
  });
  if (!selection) {
    outgoing.writeHead(422).end();
    return;
  }
  respondJson(
    outgoing,
    mode === "malformed" ? { status: "unsupported" } : productReportPayload(selection),
  );
}

function summaryPayload(requestUrl: string | undefined): unknown {
  if (requestUrl === "/internal/ops/v1/feedback") return feedbackPayload;
  if (requestUrl === "/internal/ops/v1/product-analytics") return productPayload;
  return operationalPayload;
}

function handleRequest(incoming: IncomingMessage, outgoing: ServerResponse, mode: string): void {
  outgoing.setHeader("Cache-Control", "no-store");
  const url = new URL(incoming.url ?? "/", "http://fixture.invalid");
  const detailed = url.pathname === detailedPath;
  if (!detailed && !summaryPaths.includes(incoming.url ?? "")) {
    outgoing.writeHead(404).end();
  } else if (incoming.headers.authorization !== `Bearer ${operationsFixtureToken}`) {
    outgoing.writeHead(401).end();
  } else if (mode === "unavailable") {
    outgoing.writeHead(503).end();
  } else if (detailed) {
    respondDetailed(url, outgoing, mode);
  } else {
    respondJson(
      outgoing,
      mode === "malformed" ? { status: "unsupported" } : summaryPayload(incoming.url),
    );
  }
}

export function startOperationsFixture({
  port = 8117,
  host = "127.0.0.1",
  mode = "available",
}: {
  port?: number;
  host?: "127.0.0.1" | "0.0.0.0";
  mode?: string;
} = {}): Promise<Server> {
  if (!["available", "unavailable", "malformed"].includes(mode))
    throw new Error("Unknown operational fixture mode");
  const server = createServer((incoming, outgoing) => handleRequest(incoming, outgoing, mode));
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => resolve(server));
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  if (args.some((value) => value !== "--container-fixture") || args.length > 1)
    throw new Error("Only the explicit private-container fixture flag is supported");
  const server = await startOperationsFixture({
    host: args.length === 1 ? "0.0.0.0" : "127.0.0.1",
    mode: process.env.OPERATIONS_FIXTURE_MODE ?? "available",
  });
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    server.closeAllConnections();
    server.close();
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}
