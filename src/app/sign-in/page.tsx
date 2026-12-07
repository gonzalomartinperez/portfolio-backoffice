import { SignIn } from "../../features/auth/entry.tsx";
import { authCopy, authLocale } from "../../features/auth/presentation/copy.ts";
import { getAuthLocale, readiness } from "../../server/auth/session.ts";
import { languageTag } from "../../shared/ui/intl.ts";
import { errorText, notice, page } from "../../shared/ui/layout.ts";
export const metadata = {
  title: "Sign in — Portfolio backoffice",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";
export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const locale = params.locale ? authLocale(params.locale) : await getAuthLocale();
  const available = await readiness();
  const copy = authCopy[locale];
  return (
    <main id="main" tabIndex={-1} lang={languageTag(locale)} className={page()}>
      <SignIn locale={locale} unavailable={!available} />
      <p>
        <a href={`/privacy?locale=${locale}`}>
          {locale === "es" ? "Privacidad y datos" : "Privacy and data"}
        </a>
      </p>
      {!available ? (
        <p className={notice()} role="status">
          {copy.unavailable}
        </p>
      ) : (
        params.error && (
          <p className={errorText()} role="alert">
            {copy.denied}
          </p>
        )
      )}
    </main>
  );
}
