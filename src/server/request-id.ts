import "server-only";
import { headers } from "next/headers";
import { type Logger, log } from "./log.ts";

// The proxy sets `x-request-id` on the forwarded request (and on the response); server code reads
// it back here. Outside a request scope (scripts, tests) there is no id and the logger omits it.
export async function currentRequestId(): Promise<string | undefined> {
  try {
    return (await headers()).get("x-request-id") ?? undefined;
  } catch {
    return undefined;
  }
}

export async function requestLogger(): Promise<Logger> {
  const id = await currentRequestId();
  return id ? log.child({ request_id: id }) : log;
}
