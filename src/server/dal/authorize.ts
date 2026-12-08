import "server-only";
import { redirect } from "next/navigation";
import type { Access } from "../../features/auth/domain/access.ts";
import { allows, type Permission } from "../../features/auth/domain/permissions.ts";
import { getSession, requireSession } from "./session.ts";

export type Decision =
  | { ok: true; access: Access }
  | { ok: false; reason: "unauthenticated" | "forbidden" | "unavailable" };

/**
 * The non-redirecting form of {@link authorize}, for route handlers that answer with a status code
 * instead of a redirect. Reads the live session once and never throws.
 */
export async function check(permission: Permission): Promise<Decision> {
  let access: Access | null;
  try {
    access = await getSession();
  } catch {
    return { ok: false, reason: "unavailable" };
  }
  if (!access) return { ok: false, reason: "unauthenticated" };
  return allows(access.role, permission)
    ? { ok: true, access }
    : { ok: false, reason: "forbidden" };
}

/**
 * Requires a live session whose role holds `permission`, and returns it. An anonymous request goes
 * to sign-in; a signed-in member without the permission goes home. Every Server Action and every
 * page-facing DAL loader starts here (guard G9 for actions), so authorization is enforced next to
 * the data and never only in a layout. Membership is global, so a permission carries no resource.
 */
export async function authorize(permission: Permission): Promise<Access> {
  const access = await requireSession();
  if (!allows(access.role, permission)) redirect("/");
  return access;
}
