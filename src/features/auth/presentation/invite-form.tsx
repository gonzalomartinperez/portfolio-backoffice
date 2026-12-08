"use client";
import { useActionState, useState } from "react";
import { inviteUser } from "../../../server/auth/actions.ts";
import { Button } from "../../../shared/ui/button.tsx";
import { Field } from "../../../shared/ui/field.tsx";
import { errorText, notice, stack } from "../../../shared/ui/layout.ts";
import { type AuthLocale, authCopy } from "./copy.ts";
export function InviteForm({ locale = "en" }: { locale?: AuthLocale }) {
  const copy = authCopy[locale];
  const [state, action, pending] = useActionState(inviteUser, {
    link: null,
    error: null,
  });
  const [copiedLink, setCopiedLink] = useState<string | null>(null);
  return (
    <form className="grid max-w-152 gap-3" action={action}>
      <input type="hidden" name="locale" value={locale} />
      <Field
        id="invite-email"
        label={copy.guestEmail}
        name="email"
        type="email"
        required
        maxLength={254}
        autoComplete="email"
      />
      <Button variant="default" disabled={pending} type="submit">
        {pending ? copy.inviting : copy.invite}
      </Button>
      {state.error && (
        <p className={errorText()} role="alert">
          {state.error === "invalid-email" ? copy.invalidEmail : copy.inviteError}
        </p>
      )}
      {state.link && (
        <div className={notice(stack())}>
          <p>{copy.share}</p>
          <Field
            id="invitation-link"
            label={copy.inviteLink}
            groupClassName="gap-4"
            readOnly
            value={state.link}
            onFocus={(event) => event.currentTarget.select()}
          />
          <Button
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(state.link ?? "");
                setCopiedLink(state.link);
              } catch {
                setCopiedLink(null);
              }
            }}
          >
            {copy.copy}
          </Button>
          <p role="status">{copiedLink === state.link ? copy.copied : copy.copyFallback}</p>
        </div>
      )}
    </form>
  );
}
