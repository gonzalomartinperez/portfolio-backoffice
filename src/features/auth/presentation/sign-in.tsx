"use client";
import { useState } from "react";
import { Button } from "../../../shared/ui/button.tsx";
import { actions, card, errorText, link, stack } from "../../../shared/ui/layout.ts";
import type { BrowserSessionPort } from "../application/browser-session.ts";
import { type AuthLocale, authCopy } from "./copy.ts";
export function SignIn({
  locale = "en",
  unavailable = false,
  session,
}: {
  locale?: AuthLocale;
  unavailable?: boolean;
  session: BrowserSessionPort;
}) {
  const copy = authCopy[locale];
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  async function signIn(provider: "google" | "github") {
    if (pending || unavailable) return;
    setPending(true);
    setError(false);
    try {
      const successful = await session.signIn(provider, locale);
      if (!successful) {
        setError(true);
        setPending(false);
      }
    } catch {
      setError(true);
      setPending(false);
    }
  }
  return (
    <section className={card(stack())} aria-labelledby="sign-in-title">
      <h1 id="sign-in-title">{copy.title}</h1>
      <p>{copy.intro}</p>
      <nav className={actions()} aria-label={copy.language}>
        <a
          className={link()}
          href="/sign-in?locale=en"
          hrefLang="en"
          aria-current={locale === "en" ? "page" : undefined}
        >
          English
        </a>
        <a
          className={link()}
          href="/sign-in?locale=es"
          hrefLang="es"
          aria-current={locale === "es" ? "page" : undefined}
        >
          Español
        </a>
      </nav>
      <div className={actions()}>
        <Button
          variant="default"
          disabled={pending || unavailable}
          onClick={() => void signIn("google")}
        >
          {copy.google}
        </Button>
        <Button disabled={pending || unavailable} onClick={() => void signIn("github")}>
          {copy.github}
        </Button>
      </div>
      {pending && <p role="status">{copy.connecting}</p>}
      {error && (
        <p className={errorText()} role="alert">
          {copy.signInError}
        </p>
      )}
    </section>
  );
}
