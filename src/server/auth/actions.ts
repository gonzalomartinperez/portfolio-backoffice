"use server";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { inviteViewer, revokeViewerAccess } from "../../features/auth/application/manage-access.ts";
import { authLocale } from "../../features/auth/domain/locale.ts";
import { authorize } from "../dal/authorize.ts";
import { getAuthRuntime } from "./session.ts";
export interface InviteResult {
  link: string | null;
  error: "invalid-email" | "unavailable" | null;
}
export async function inviteUser(_previous: InviteResult, data: FormData): Promise<InviteResult> {
  const actor = await authorize("access:manage");
  const runtime = getAuthRuntime();
  const result = await inviteViewer(
    actor,
    data.get("email"),
    runtime.store,
    runtime.audit.requestId(await headers()),
  );
  if (result.status === "rejected") {
    return {
      link: null,
      error: result.reason === "invalid-email" ? "invalid-email" : "unavailable",
    };
  }
  revalidatePath("/access");
  return {
    link: `${runtime.options.baseURL}/access/invitation?token=${result.token}&locale=${authLocale(data.get("locale"))}`,
    error: null,
  };
}
export async function revokeAccess(data: FormData): Promise<void> {
  const actor = await authorize("access:manage");
  const runtime = getAuthRuntime();
  const result = await revokeViewerAccess(
    actor,
    data.get("id"),
    data.get("kind"),
    runtime.store,
    runtime.audit.requestId(await headers()),
  );
  if (result.status === "rejected") throw new Error("Access request could not be completed");
  revalidatePath("/access");
}
