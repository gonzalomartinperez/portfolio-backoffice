import { productCopy } from "#features/analytics/presentation/copy.ts";
import { ProductMetrics } from "#features/analytics/presentation/metrics.tsx";
import styles from "#features/analytics/presentation/report.module.css";
import { CalendarReport } from "#features/analytics/presentation/report.tsx";
import { reportCopy } from "#features/analytics/presentation/report-copy.ts";
import { ReportFilters } from "#features/analytics/presentation/report-filters.tsx";
import { Preferences } from "#features/operations/presentation/preferences.tsx";
import { getAuthLocale, getThemePreference } from "#server/auth/session.ts";
import { loadAnalytics } from "#server/dal/analytics.ts";
import { requireSession } from "#server/dal/session.ts";
import { environment } from "#server/env.ts";
import { ButtonLink } from "#shared/ui/button-link.tsx";
import { languageTag } from "#shared/ui/intl.ts";
export const dynamic = "force-dynamic";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireSession();
  const params = await searchParams;
  const locale =
    params.locale === "es" ? "es" : params.locale === "en" ? "en" : await getAuthLocale();
  const view = await loadAnalytics(params);
  const t = productCopy[locale];
  const reportText = reportCopy[locale];
  return (
    <main id="main" lang={languageTag(locale)} className="operations-shell">
      <header className="operations-header">
        <div>
          <p className="eyebrow">GMP / Backoffice</p>
          <h1>{t.title}</h1>
          <p>{view.kind === "legacy" ? t.description : reportText.description}</p>
        </div>
        <nav aria-label={t.back}>
          <ButtonLink href={`/?locale=${locale}`}>{t.back}</ButtonLink>
          <ButtonLink href={`/privacy?locale=${locale}`}>{t.privacy}</ButtonLink>
          <Preferences locale={locale} theme={await getThemePreference()} />
        </nav>
      </header>
      {environment().operations.fixtureMode && <p className="operational-notice">{t.fixture}</p>}
      <nav className={`operations-toolbar ${styles.navigation}`} aria-label={reportText.calendar}>
        <ButtonLink
          href={`/analytics?locale=${locale}`}
          aria-current={view.kind === "calendar" ? "page" : undefined}
        >
          {reportText.calendar}
        </ButtonLink>
        <ButtonLink
          href={`/analytics?view=legacy&locale=${locale}`}
          aria-current={view.kind === "legacy" ? "page" : undefined}
        >
          {reportText.legacy}
        </ButtonLink>
      </nav>
      <p>{view.kind === "legacy" ? t.scope : reportText.scope}</p>
      {view.kind === "invalid" ? (
        <section className="operational-notice">
          <h2>{reportText.invalid}</h2>
          <p>{reportText.invalidBody}</p>
          <ButtonLink href={`/analytics?locale=${locale}`}>{reportText.reset}</ButtonLink>
        </section>
      ) : (
        <>
          {view.kind === "calendar" && <ReportFilters locale={locale} selection={view.selection} />}
          {view.result.kind !== "available" ? (
            <section className="operational-notice">
              <h2>{view.result.kind === "disabled" ? t.disabled : t.unavailable}</h2>
              <p>{view.result.kind === "disabled" ? t.disabledBody : t.unavailableBody}</p>
            </section>
          ) : view.kind === "legacy" ? (
            <ProductMetrics snapshot={view.result.snapshot} locale={locale} />
          ) : (
            <CalendarReport report={view.result.report} locale={locale} />
          )}
        </>
      )}
    </main>
  );
}
