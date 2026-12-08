import { productCopy } from "../../../features/analytics/presentation/copy";
import { ProductMetrics } from "../../../features/analytics/presentation/metrics";
import { CalendarReport } from "../../../features/analytics/presentation/report";
import styles from "../../../features/analytics/presentation/report.module.css";
import { reportCopy } from "../../../features/analytics/presentation/report-copy";
import { ReportFilters } from "../../../features/analytics/presentation/report-filters";
import { Preferences } from "../../../features/operations/presentation/preferences";
import { getAuthLocale, getThemePreference } from "../../../server/auth/session";
import { loadAnalytics } from "../../../server/dal/analytics";
import { requireSession } from "../../../server/dal/session";
import { environment } from "../../../server/env.ts";
import { ButtonLink } from "../../../shared/ui/button-link";
import { languageTag } from "../../../shared/ui/intl.ts";

type Locale = keyof typeof productCopy;
type View = Awaited<ReturnType<typeof loadAnalytics>>;
type Text = (typeof productCopy)[Locale];
type ReportText = (typeof reportCopy)[Locale];

export const dynamic = "force-dynamic";

async function pageLocale(requested: string | string[] | undefined): Promise<Locale> {
  if (requested === "es" || requested === "en") return requested;
  return getAuthLocale();
}

function Unavailable({ result, t }: { result: { kind: string }; t: Text }) {
  const disabled = result.kind === "disabled";
  return (
    <section className="operational-notice">
      <h2>{disabled ? t.disabled : t.unavailable}</h2>
      <p>{disabled ? t.disabledBody : t.unavailableBody}</p>
    </section>
  );
}

function Invalid({ locale, reportText }: { locale: Locale; reportText: ReportText }) {
  return (
    <section className="operational-notice">
      <h2>{reportText.invalid}</h2>
      <p>{reportText.invalidBody}</p>
      <ButtonLink href={`/analytics?locale=${locale}`}>{reportText.reset}</ButtonLink>
    </section>
  );
}

function ViewResult({
  view,
  locale,
  t,
}: {
  view: Exclude<View, { kind: "invalid" }>;
  locale: Locale;
  t: Text;
}) {
  if (view.result.kind !== "available") return <Unavailable result={view.result} t={t} />;
  if (view.kind === "legacy") {
    return <ProductMetrics snapshot={view.result.snapshot} locale={locale} />;
  }
  return <CalendarReport report={view.result.report} locale={locale} />;
}

function ViewBody({
  view,
  locale,
  t,
  reportText,
}: {
  view: View;
  locale: Locale;
  t: Text;
  reportText: ReportText;
}) {
  if (view.kind === "invalid") return <Invalid locale={locale} reportText={reportText} />;
  return (
    <>
      {view.kind === "calendar" && <ReportFilters locale={locale} selection={view.selection} />}
      <ViewResult view={view} locale={locale} t={t} />
    </>
  );
}

function ViewNavigation({
  view,
  locale,
  reportText,
}: {
  view: View;
  locale: Locale;
  reportText: ReportText;
}) {
  return (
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
  );
}

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireSession();
  const params = await searchParams;
  const locale = await pageLocale(params.locale);
  const view = await loadAnalytics(params);
  const t = productCopy[locale];
  const reportText = reportCopy[locale];
  const legacy = view.kind === "legacy";
  return (
    <main id="main" tabIndex={-1} lang={languageTag(locale)} className="operations-shell">
      <header className="operations-header">
        <div>
          <p className="eyebrow">GMP / Backoffice</p>
          <h1>{t.title}</h1>
          <p>{legacy ? t.description : reportText.description}</p>
        </div>
        <nav aria-label={t.back}>
          <ButtonLink href={`/?locale=${locale}`}>{t.back}</ButtonLink>
          <ButtonLink href={`/privacy?locale=${locale}`}>{t.privacy}</ButtonLink>
          <Preferences locale={locale} theme={await getThemePreference()} />
        </nav>
      </header>
      {environment().operations.fixtureMode && <p className="operational-notice">{t.fixture}</p>}
      <ViewNavigation view={view} locale={locale} reportText={reportText} />
      <p>{legacy ? t.scope : reportText.scope}</p>
      <ViewBody view={view} locale={locale} t={t} reportText={reportText} />
    </main>
  );
}
