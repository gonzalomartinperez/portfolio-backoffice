import assert from "node:assert/strict";
import { test } from "vitest";
import { serviceEndpoint } from "../../src/shared/http/service-endpoint.ts";

test("a bare http(s) origin gets the requested path", () => {
  assert.equal(
    serviceEndpoint("https://api.example", "/internal/ops/v1/status")?.href,
    "https://api.example/internal/ops/v1/status",
  );
  assert.equal(serviceEndpoint("http://localhost:8080/", "/x")?.href, "http://localhost:8080/x");
});
test("origins with credentials, a path, a query, a fragment or another scheme are refused", () => {
  for (const origin of [
    "https://user@api.example",
    "https://user:pass@api.example",
    "https://api.example/base",
    "https://api.example/?q=1",
    "https://api.example/#top",
    "ftp://api.example",
    "javascript:alert(1)",
    "not a url",
    "",
  ]) {
    assert.equal(serviceEndpoint(origin, "/x"), null, origin);
  }
});
