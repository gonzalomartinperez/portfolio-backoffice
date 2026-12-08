// Structured JSON logger (one line per event, to stdout or stderr). Redaction is the contract:
// no email, token, cookie or secret value may reach a line, whatever a caller passes. Values are
// redacted by key name and by pattern, and an Error is reduced to its name because messages carry
// connection strings, SQL and identities. This module is the only log sink under src/ (guarded
// by tests/unit/log-redaction.test.ts) and has no framework imports, so every layer may use it.
// It needs Node's process.stdout, so it is for the Node runtime (the Next 16 proxy runs on Node).

import { environment } from "./env.ts";

export type LogLevel = "debug" | "info" | "warn" | "error";
export type LogFields = Record<string, unknown>;

const order: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };
const redacted = "[redacted]";

const sensitiveKey =
  /e-?mail|token|cookie|secret|passw(?:or)?d|passwd|authori[sz]ation|auth|credential|key|signature|session|csrf|bearer|connection|dsn|database-?_?url|jwt|otp|hash|phone|address|(?:^|[-_.])ip$/i;

// Applied to every string value, including the message, so a secret in free text is still removed.
// Quantifiers are bounded and the input is capped first, so no pattern can run quadratically.
const patterns: ReadonlyArray<readonly [RegExp, string]> = [
  // Any URL with userinfo: drop the whole authority, whatever characters the password holds.
  [/[A-Za-z][A-Za-z0-9+.-]{0,20}:\/\/[^\s/]{0,200}@\S{0,200}/g, redacted],
  [/[\p{L}\p{N}._%+-]{1,64}(?:@|%40)[\p{L}\p{N}-]{1,63}(?:\.[\p{L}\p{N}-]{1,63}){0,5}/gu, redacted],
  [/\b(?:Bearer|Basic|Digest|Token)\s{1,5}[A-Za-z0-9._~+/=-]{8,512}/gi, redacted],
  [/\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{0,}/g, redacted],
  // key = value, key: value and JSON "key":"value" for credential-like key names.
  [
    /[A-Za-z0-9_.-]{0,40}(?:cookie|authori[sz]ation|token|secret|pass(?:wd|word)?|api[_-]?key|key)["']?\s{0,3}[=:]\s{0,3}["']?[^\s"';,&]{1,200}/gi,
    redacted,
  ],
  [/\b[A-Za-z0-9_-]{1,40}=[A-Za-z0-9%._~+/-]{16,200}(?:;|$)/g, redacted],
  // IP addresses (personal data). IPv6 needs at least two groups and a colon pair or eight
  // groups; IPv4 takes any dotted quad, so a four-part version number such as 1.2.3.4 is also
  // redacted (accepted false positive: logs should not name four-part versions).
  [/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, redacted],
  [/(?<![\w:])(?:[0-9a-f]{1,4}:){7}[0-9a-f]{1,4}(?![\w:])/gi, redacted],
  [
    /(?<![\w:])(?:[0-9a-f]{1,4}:){0,6}[0-9a-f]{0,4}::(?:[0-9a-f]{1,4}:){0,6}[0-9a-f]{0,4}(?![\w:])/gi,
    redacted,
  ],
  // Opaque credentials: provider keys and any long unbroken token or hex string.
  [/\b[A-Za-z0-9_-]{24,}\b/g, redacted],
];

// The one identifier that must survive the opaque-token rule (a UUID is 36 characters).
const requestIdShape = /^[A-Za-z0-9-]{8,36}$/;
const maxDepth = 5;
const maxString = 500;
const scanLimit = 2048;
const maxItems = 50;

export function redactString(value: string): string {
  let out = value.length > scanLimit ? value.slice(0, scanLimit) : value;
  for (const [pattern, replacement] of patterns) out = out.replace(pattern, replacement);
  return out.length > maxString || value.length > scanLimit ? `${out.slice(0, maxString)}...` : out;
}

const isError = (value: object) =>
  value instanceof Error || Object.prototype.toString.call(value) === "[object Error]";

const notLeaf = Symbol("not-leaf");

function redactPrimitive(value: unknown): unknown {
  if (typeof value === "string") return redactString(value);
  if (value === null || typeof value === "number" || typeof value === "boolean") return value;
  if (value === undefined) return undefined;
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "function" || typeof value === "symbol") return "[unserializable]";
  return notLeaf;
}

function redactLeaf(value: unknown): unknown {
  const primitive = redactPrimitive(value);
  if (primitive !== notLeaf) return primitive;
  if (isError(value as object)) return { name: (value as Error).name };
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer)
    return `[binary ${value.byteLength} bytes]`;
  return notLeaf;
}

function redactArray(value: unknown[], depth: number, path: WeakSet<object>): unknown[] {
  const items = value.slice(0, maxItems).map((item) => redact(item, depth + 1, path));
  return value.length > maxItems ? [...items, `[${value.length - maxItems} more]`] : items;
}

function redactEntry(key: string, item: unknown, depth: number, path: WeakSet<object>): unknown {
  if (key === "request_id" && typeof item === "string" && requestIdShape.test(item)) return item;
  return sensitiveKey.test(key) ? redacted : redact(item, depth + 1, path);
}

function redactRecord(value: object, depth: number, path: WeakSet<object>) {
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value).slice(0, maxItems))
    out[key] = redactEntry(key, item, depth, path);
  return out;
}

export function redact(value: unknown, depth = 0, path = new WeakSet<object>()): unknown {
  const leaf = redactLeaf(value);
  if (leaf !== notLeaf) return leaf;
  const container = value as object;
  if (depth >= maxDepth || path.has(container)) return "[truncated]";
  path.add(container);
  try {
    return Array.isArray(container)
      ? redactArray(container, depth, path)
      : redactRecord(container, depth, path);
  } finally {
    path.delete(container);
  }
}

// Reserved keys cannot be overridden by caller fields.
const reserved = ["timestamp", "level", "msg"] as const;

export function formatLine(
  level: LogLevel,
  msg: string,
  fields: LogFields = {},
  now: Date = new Date(),
): string {
  const base = { timestamp: now.toISOString(), level, msg: redactString(msg) };
  try {
    const safe = redact(fields) as Record<string, unknown>;
    for (const key of reserved) delete safe[key];
    return JSON.stringify({ ...base, ...safe });
  } catch {
    // A throwing getter or Proxy must not break the caller (often an error handler).
    return JSON.stringify({ ...base, log_error: true });
  }
}

export function configuredLevel(raw = environment().logLevel): LogLevel {
  const value = raw?.toLowerCase();
  return value === "debug" || value === "warn" || value === "error" ? value : "info";
}

export interface Logger {
  debug(msg: string, fields?: LogFields): void;
  info(msg: string, fields?: LogFields): void;
  warn(msg: string, fields?: LogFields): void;
  error(msg: string, fields?: LogFields): void;
  /** A logger that adds fixed fields (for example `request_id`) to every line. */
  child(fields: LogFields): Logger;
}

function create(bound: LogFields): Logger {
  const write = (level: LogLevel, msg: string, fields?: LogFields) => {
    if (order[level] < order[configuredLevel()]) return;
    try {
      const line = `${formatLine(level, msg, { ...bound, ...fields })}\n`;
      (level === "warn" || level === "error" ? process.stderr : process.stdout).write(line);
    } catch {
      // Logging never throws into the caller.
    }
  };
  return {
    debug: (msg, fields) => write("debug", msg, fields),
    info: (msg, fields) => write("info", msg, fields),
    warn: (msg, fields) => write("warn", msg, fields),
    error: (msg, fields) => write("error", msg, fields),
    child: (fields) => create({ ...bound, ...fields }),
  };
}

export const log: Logger = create({});
