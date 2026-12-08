"use client";
import { useId, useRef, useState } from "react";
import { revokeAccess } from "../../../server/auth/actions.ts";
import { Button } from "../../../shared/ui/button.tsx";
import { Dialog } from "../../../shared/ui/dialog.tsx";
import { actions, errorText, stack } from "../../../shared/ui/layout.ts";
import { type AuthLocale, authCopy } from "./copy.ts";
export function RevokeControl({
  id,
  kind,
  subject,
  locale,
}: {
  id: string;
  kind: "member" | "invitation";
  subject: string;
  locale: AuthLocale;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const copy = authCopy[locale];
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  async function confirm() {
    if (pending) return;
    setPending(true);
    setError(false);
    const data = new FormData();
    data.set("id", id);
    data.set("kind", kind);
    try {
      await revokeAccess(data);
      dialog.current?.close();
      requestAnimationFrame(() => {
        if (!trigger.current?.isConnected)
          document
            .getElementById(kind === "member" ? "members-title" : "invitations-title")
            ?.focus();
      });
    } catch {
      setError(true);
    } finally {
      setPending(false);
    }
  }
  return (
    <>
      <Button
        ref={trigger}
        onClick={() => {
          setError(false);
          dialog.current?.showModal();
        }}
      >
        {copy.revoke}
        <span className="sr-only"> {subject}</span>
      </Button>
      <Dialog ref={dialog} aria-labelledby={titleId} onClose={() => trigger.current?.focus()}>
        <div className={stack()}>
          <h2 id={titleId}>{copy.revokeTitle}</h2>
          <p>{subject}</p>
          <p>{kind === "member" ? copy.revokeMember : copy.revokeInvitation}</p>
          {error && (
            <p role="alert" className={errorText()}>
              {copy.revokeError}
            </p>
          )}
          <div className={actions()}>
            <Button onClick={() => dialog.current?.close()}>{copy.cancel}</Button>
            <Button disabled={pending} onClick={() => void confirm()}>
              {pending ? copy.revoking : copy.confirmRevoke}
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}
