import { createServer, request, type Server } from "node:http";
// Test-only reverse proxy. Production routing belongs to vps-ops and its Coolify configuration.
export function startTestProxy(port: number, webOrigin: string) {
  const base = new URL(webOrigin);
  const server = createServer((incoming, outgoing) => {
    // Only origin-form request targets are proxied. An absolute-form URL (http://evil/x) or a
    // protocol-relative one (//evil/x) would otherwise override the fixed upstream origin.
    const target = incoming.url ?? "/";
    if (!target.startsWith("/") || target.startsWith("//") || target.includes("\\")) {
      outgoing.writeHead(400);
      outgoing.end();
      return;
    }
    const upstream = request(
      {
        protocol: base.protocol,
        hostname: base.hostname.replace(/^\[|\]$/g, ""),
        port: base.port,
        path: target,
        method: incoming.method,
        headers: incoming.headers,
      },
      (response) => {
        outgoing.writeHead(response.statusCode ?? 502, response.headers);
        response.pipe(outgoing);
      },
    );
    upstream.on("error", () => {
      if (!outgoing.headersSent) outgoing.writeHead(502);
      outgoing.end();
    });
    outgoing.on("close", () => upstream.destroy());
    incoming.pipe(upstream);
  });
  return new Promise<Server>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve(server));
  });
}
if (process.argv[1]?.endsWith("test-proxy.ts")) {
  const server = await startTestProxy(3107, "http://127.0.0.1:3108");
  const stop = () => {
    server.closeAllConnections();
    server.close();
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}
