import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import type { Access } from "../../features/auth/domain/access.ts";
import { authLocale } from "../../features/auth/domain/locale.ts";
import { documentTheme, themeCookie, themePreference } from "../../shared/ui/theme.ts";
import { readAuthConfiguration } from "./config.ts";
import { createAuthRuntime } from "./runtime.ts";

let runtime: ReturnType<typeof createAuthRuntime> | undefined;
export function getAuthRuntime() {
  runtime ??= createAuthRuntime(readAuthConfiguration(process.env));
  return runtime;
}
export async function getAccess(): Promise<Access | null> {
  const { auth, store } = getAuthRuntime();
  const session = await auth.api.getSession({
    headers: await headers(),
    query: { disableCookieCache: true },
  });
  if (!session?.user.emailVerified) return null;
  return store.access({
    id: session.user.id,
    name: session.user.name,
    email: session.user.email,
  });
}
export async function requireAccess(): Promise<Access> {
  let access: Access | null;
  try {
    access = await getAccess();
  } catch {
    redirect("/sign-in?error=unavailable");
  }
  if (!access) redirect("/sign-in");
  return access;
}
export async function requireOwner(): Promise<Access> {
  const access = await requireAccess();
  if (access.role !== "owner") redirect("/");
  return access;
}

export async function readiness(): Promise<boolean> {
  try {
    const { auth, pool } = getAuthRuntime();
    const context = await auth.$context;
    await context.checkSchema?.();
    const result = await pool.query('SELECT id FROM "user" LIMIT 0');
    await pool.query("SELECT user_id,role,revoked_at FROM backoffice_member LIMIT 0");
    await pool.query("SELECT id,token FROM session LIMIT 0");
    await pool.query('SELECT id,"userId","providerId" FROM account LIMIT 0');
    await pool.query('SELECT id,identifier,value,"expiresAt" FROM verification LIMIT 0');
    await pool.query('SELECT key,count,"lastRequest" FROM "rateLimit" LIMIT 0');
    await pool.query(
      "SELECT id,token_hash,expires_at,consumed_at,revoked_at FROM backoffice_invitation LIMIT 0",
    );
    await pool.query(
      "SELECT id,actor_id,action,subject_id,request_id,actor_hash FROM backoffice_access_audit LIMIT 0",
    );
    return result.rowCount === 0;
  } catch {
    return false;
  }
}

// The document locale: a supported `?locale=` (forwarded by src/proxy.ts) wins over the cookie.
export async function getDocumentLocale() {
  const forwarded = (await headers()).get("x-backoffice-locale");
  return forwarded === "en" || forwarded === "es" ? forwarded : getAuthLocale();
}

export async function getThemePreference() {
  return themePreference((await cookies()).get(themeCookie)?.value);
}

export async function getDocumentTheme() {
  return documentTheme(await getThemePreference());
}

export async function getAuthLocale() {
  return authLocale((await cookies()).get("backoffice-locale")?.value);
}
