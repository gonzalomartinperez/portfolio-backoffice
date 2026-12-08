import assert from "node:assert/strict";
import { test } from "vitest";
import { invitationToken, readAuthConfiguration } from "../../src/server/auth/config.ts";

// Synthetic values built at runtime so no literal looks like a credential.
const sample = (length: number) =>
  Array.from({ length }, (_, index) => (index % 16).toString(16)).join("");
const env: NodeJS.ProcessEnv = {
  NODE_ENV: "test",
  BACKOFFICE_ORIGIN: "http://localhost:3001",
  BACKOFFICE_DATABASE_URL: "postgres://localhost/assistant_backoffice",
  BETTER_AUTH_SECRET: sample(32),
  BACKOFFICE_OWNER_EMAIL: "Owner@Example.com",
  GOOGLE_CLIENT_ID: "google-id",
  GOOGLE_CLIENT_SECRET: "google-secret",
  GITHUB_CLIENT_ID: "github-id",
  GITHUB_CLIENT_SECRET: "github-secret",
};
const fails = (over: Record<string, string | undefined>, message: string) =>
  assert.throws(
    () => readAuthConfiguration({ ...env, ...over }),
    (error) => error instanceof Error && error.message === message,
    message,
  );

test("a valid environment maps every field, trimming and lower-casing as documented", () => {
  assert.deepEqual(
    readAuthConfiguration({ ...env, BACKOFFICE_ORIGIN: "  https://backoffice.example/  " }),
    {
      origin: "https://backoffice.example",
      databaseUrl: "postgres://localhost/assistant_backoffice",
      secret: sample(32),
      ownerEmail: "owner@example.com",
      google: { clientId: "google-id", clientSecret: "google-secret" },
      github: { clientId: "github-id", clientSecret: "github-secret" },
    },
  );
});

test("every required variable is reported by name when missing or blank", () => {
  for (const name of Object.keys(env).filter((key) => key !== "NODE_ENV"))
    for (const value of [undefined, "", "   "])
      fails({ [name]: value }, `Missing authentication configuration: ${name}`);
});

test("origin accepts https anywhere and http only on loopback hosts", () => {
  for (const origin of [
    "https://backoffice.example",
    "http://localhost:3001",
    "http://127.0.0.1:3001",
    "http://[::1]:3001",
  ])
    assert.equal(readAuthConfiguration({ ...env, BACKOFFICE_ORIGIN: origin }).origin, origin);
  for (const origin of [
    "http://backoffice.example",
    "http://localhost.evil.example",
    "ftp://localhost",
    "https://example.com/path",
    "https://example.com/?x=1",
    "https://example.com/#x",
    "https://user@example.com",
    "https://:pass@example.com",
  ])
    fails({ BACKOFFICE_ORIGIN: origin }, "Invalid BACKOFFICE_ORIGIN");
  fails({ BACKOFFICE_ORIGIN: "not a url" }, "Invalid BACKOFFICE_ORIGIN");
});

test("database URL must parse and use a PostgreSQL scheme", () => {
  for (const url of ["postgres://db/x", "postgresql://db/x"])
    assert.equal(readAuthConfiguration({ ...env, BACKOFFICE_DATABASE_URL: url }).databaseUrl, url);
  fails({ BACKOFFICE_DATABASE_URL: "mysql://db/x" }, "Invalid BACKOFFICE_DATABASE_URL");
  fails({ BACKOFFICE_DATABASE_URL: "https://db/x" }, "Invalid BACKOFFICE_DATABASE_URL");
  fails({ BACKOFFICE_DATABASE_URL: "not a url" }, "Invalid BACKOFFICE_DATABASE_URL");
});

test("secret length and owner email are checked with their own messages", () => {
  fails(
    { BETTER_AUTH_SECRET: "x".repeat(31) },
    "BETTER_AUTH_SECRET must contain at least 32 characters",
  );
  assert.equal(
    readAuthConfiguration({ ...env, BETTER_AUTH_SECRET: "x".repeat(32) }).secret,
    "x".repeat(32),
  );
  fails({ BACKOFFICE_OWNER_EMAIL: "not-an-email" }, "Invalid BACKOFFICE_OWNER_EMAIL");
});

test("invitation tokens are exactly 64 lowercase hex characters from the right cookie", () => {
  const token = sample(64);
  const cookie = (value: string) => new Headers({ cookie: value });
  assert.equal(invitationToken(cookie(`backoffice-invitation=${token}`)), token);
  assert.equal(invitationToken(cookie(`a=b;   backoffice-invitation=${token}  ; c=d`)), token);
  for (const value of [
    `backoffice-invitation=${token}0`,
    `backoffice-invitation=${token.slice(1)}`,
    `backoffice-invitation=${"g".repeat(64)}`,
    `backoffice-invitation=${token.toUpperCase()}`,
    `backoffice-invitation=x${token}`,
    `backoffice-invitation=${token}x`,
    `backoffice-invitation=`,
    `other-invitation=${token}`,
    `xbackoffice-invitation=${token}`,
  ])
    assert.equal(invitationToken(cookie(value)), null, value);
  assert.equal(invitationToken(new Headers()), null);
});
