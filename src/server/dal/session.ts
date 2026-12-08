import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import type { Access } from "../../features/auth/domain/access.ts";
import { getAuthRuntime } from "../auth/session.ts";

/**
 * Resolves the live session to a verified member, or `null` for no session, an unverified email
 * or a revoked member. It always asks the backend with the cookie cache disabled, so a cookie
 * alone never grants access. Throws when the database is unavailable. Memoized per request, so
 * a page and the loaders it calls share one membership lookup.
 */
export const getSession = cache(async (): Promise<Access | null> => {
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
});

/**
 * Like {@link getSession} for pages and actions: anonymous requests are redirected to sign-in and
 * an unavailable database to the sign-in error state.
 */
export async function requireSession(): Promise<Access> {
  let access: Access | null;
  try {
    access = await getSession();
  } catch {
    redirect("/sign-in?error=unavailable");
  }
  if (!access) redirect("/sign-in");
  return access;
}
