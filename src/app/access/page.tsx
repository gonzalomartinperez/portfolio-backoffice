import { LinkAccount } from "../../features/auth/entry.tsx";
import { type AuthLocale, authCopy, authLocale } from "../../features/auth/presentation/copy.ts";
import { InviteForm } from "../../features/auth/presentation/invite-form.tsx";
import { RevokeControl } from "../../features/auth/presentation/revoke-control.tsx";
import { getAuthLocale } from "../../server/auth/session.ts";
import { type AccessListing, listAccess } from "../../server/dal/access.ts";
import { authorize } from "../../server/dal/authorize.ts";
import { languageTag } from "../../shared/ui/intl.ts";
import { link, list, page, row, stack } from "../../shared/ui/layout.ts";
export const dynamic = "force-dynamic";
export const metadata = {
  title: "Access — Assistant backoffice",
  robots: { index: false, follow: false },
};
export default async function AccessPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const locale = params.locale ? authLocale(params.locale) : await getAuthLocale();
  const copy = authCopy[locale];
  await authorize("access:read");
  const data = await listAccess();
  if (data.kind === "unavailable")
    return (
      <main id="main" tabIndex={-1} lang={languageTag(locale)} className={page()}>
        <h1>{copy.access}</h1>
        <p role="status">{copy.unavailable}</p>
        <a className={link()} href={`/?locale=${locale}`}>
          {copy.back}
        </a>
      </main>
    );
  return (
    <main id="main" tabIndex={-1} lang={languageTag(locale)} className={page(stack())}>
      <a className={link()} href={`/?locale=${locale}`}>
        {copy.back}
      </a>
      <h1>{copy.access}</h1>
      <InviteForm locale={locale} />
      <LinkAccount locale={locale} />
      <section aria-labelledby="members-title">
        <h2 id="members-title" tabIndex={-1}>
          {copy.members}
        </h2>
        <ul className={list()}>
          {data.members.map((member) => (
            <li className={row()} key={member.id}>
              <span>
                {member.email} · {member.role === "owner" ? copy.owner : copy.viewer}
                {member.revoked_at ? ` · ${copy.revoked}` : ""}
              </span>
              {!member.revoked_at && member.role === "viewer" && (
                <RevokeControl
                  id={member.id}
                  kind="member"
                  subject={member.email}
                  locale={locale}
                />
              )}
            </li>
          ))}
        </ul>
      </section>
      <section aria-labelledby="invitations-title">
        <h2 id="invitations-title" tabIndex={-1}>
          {copy.invitations}
        </h2>
        {data.invitations.length === 0 ? (
          <p>{copy.noInvitations}</p>
        ) : (
          <ul className={list()}>
            {data.invitations.map((invite) => (
              <InvitationRow key={invite.id} invite={invite} copy={copy} locale={locale} />
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}

type AuthCopy = (typeof authCopy)[AuthLocale];
type AccessData = Extract<AccessListing, { kind: "available" }>;

function invitationStatus(invite: AccessData["invitations"][number], copy: AuthCopy): string {
  if (invite.consumed_at) return copy.used;
  if (invite.revoked_at) return copy.revoked;
  return invite.expires_at.getTime() < Date.now() ? copy.expired : copy.pending;
}

function InvitationRow({
  invite,
  copy,
  locale,
}: {
  invite: AccessData["invitations"][number];
  copy: AuthCopy;
  locale: AuthLocale;
}) {
  const revocable =
    !invite.consumed_at && !invite.revoked_at && invite.expires_at.getTime() >= Date.now();
  return (
    <li className={row()}>
      <span>
        {invite.email} · {invitationStatus(invite, copy)}
      </span>
      {revocable && (
        <RevokeControl id={invite.id} kind="invitation" subject={invite.email} locale={locale} />
      )}
    </li>
  );
}
