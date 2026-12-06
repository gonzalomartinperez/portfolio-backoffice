import { randomUUID } from "node:crypto";

const generated = new WeakMap<object, string>();

/**
 * Server-generated correlation id for one request. An inbound `x-request-id` is client
 * controlled and is deliberately ignored. The id is stable for the lifetime of the same
 * headers object, so every hook of one request shares it.
 */
export function requestIdFrom(headers: object | undefined): string {
  if (!headers) return randomUUID();
  const existing = generated.get(headers);
  if (existing) return existing;
  const created = randomUUID();
  generated.set(headers, created);
  return created;
}
