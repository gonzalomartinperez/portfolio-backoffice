import type { ReactNode } from "react";
import type { Metric } from "../../../shared/metric/metric.ts";
import { Button } from "../../../shared/ui/button";
import { ButtonLink } from "../../../shared/ui/button-link";
import { languageTag, numberFormat } from "../../../shared/ui/intl.ts";
import type { ThemePreference } from "../../../shared/ui/theme.ts";
import { SignOut } from "../../auth/entry";
import { summarizeOperations } from "../domain/insights";
import type { OperationalRead } from "../domain/models";
import { SnapshotChart } from "./charts";
import { type OperationsLocale, operationsCopy } from "./copy";
import { Preferences } from "./preferences";
import { TraceExplorer } from "./trace-explorer";
import styles from "./workbench.module.css";

const shareOf = (metric: Metric<number>): number | null =>
  metric.kind === "available" ? metric.value : null;

function Timestamp({ value }: { value: string }) {
  return <time dateTime={value}>{value.replace("T", " ").replace(/(?:\.\d+)?Z$/, " UTC")}</time>;
}

type Copy = (typeof operationsCopy)[OperationsLocale];
type Snapshot = Extract<OperationalRead, { kind: "available" }>["snapshot"];
type Insights = ReturnType<typeof summarizeOperations>;
type Format = ReturnType<typeof numberFormat>;
type Formats = { format: Format; money: Format; percent: Format };

function DashboardHeader({
  t,
  locale,
  role,
  theme,
}: {
  t: Copy;
  locale: OperationsLocale;
  role: "owner" | "viewer";
  theme: ThemePreference;
}) {
  return (
    <header className={`operations-header ${styles.header}`}>
      <div className={styles.identity}>
        <span className={styles.brandMark} aria-hidden="true">
          G
        </span>
        <div>
          <p className="eyebrow">GMP / Backoffice</p>
          <h1>{t.title}</h1>
          <p>{t.description}</p>
        </div>
      </div>
      <nav aria-label={t.account}>
        <ButtonLink href={`/analytics?locale=${locale}`}>
          {locale === "es" ? "Interacciones" : "Interactions"}
        </ButtonLink>
        {role === "owner" && <ButtonLink href={`/access?locale=${locale}`}>{t.access}</ButtonLink>}
        <Preferences locale={locale} theme={theme} />
        <SignOut label={t.signOut} locale={locale} />
      </nav>
    </header>
  );
}

function DashboardToolbar({
  t,
  locale,
  checkedAt,
}: {
  t: Copy;
  locale: OperationsLocale;
  checkedAt: string;
}) {
  return (
    <div className={`operations-toolbar ${styles.toolbar}`}>
      <div className={styles.sectionNav}>
        <a href="#overview">{t.overview}</a>
        <a href="#execution-details">{t.traces}</a>
      </div>
      <div className={styles.refreshGroup}>
        <p>
          {t.checked}: <Timestamp value={checkedAt} />
        </p>
        <form method="get">
          <input type="hidden" name="locale" value={locale} />
          <Button type="submit">{t.refresh}</Button>
        </form>
      </div>
    </div>
  );
}

function MissingSnapshotNotice({ t, result }: { t: Copy; result: OperationalRead }) {
  const pending = result.kind === "unconfigured";
  return (
    <section className="operational-notice">
      <h2>{pending ? t.pendingTitle : t.unavailableTitle}</h2>
      <p>{pending ? t.pendingBody : t.unavailableBody}</p>
    </section>
  );
}

function StatusCard({ t, snapshot }: { t: Copy; snapshot: Snapshot | null }) {
  return (
    <section className={`operation-card ${styles.metricCard}`}>
      <div className={styles.cardHeading}>
        <h2>{t.status}</h2>
        <span
          className={styles.signalDot}
          data-state={snapshot?.availability ?? "unknown"}
          aria-hidden="true"
        />
      </div>
      <p className={`metric ${styles.value}`}>
        {snapshot ? t[snapshot.availability] : t.notAvailable}
      </p>
      <p className={styles.caption}>{t.serviceScope}</p>
      {snapshot && (
        <p className={styles.cardFoot}>
          {t.observed}: <Timestamp value={snapshot.observedAt} />
        </p>
      )}
    </section>
  );
}

function KnowledgeCard({ t, snapshot }: { t: Copy; snapshot: Snapshot | null }) {
  return (
    <section className={`operation-card ${styles.metricCard}`}>
      <div className={styles.cardHeading}>
        <h2>{t.knowledge}</h2>
        <span
          className={styles.signalDot}
          data-state={snapshot?.knowledge.state ?? "unknown"}
          aria-hidden="true"
        />
      </div>
      <p className={`metric ${styles.value}`}>
        {snapshot ? t[snapshot.knowledge.state] : t.notAvailable}
      </p>
      {snapshot && (
        <>
          <p className={styles.caption}>
            {t.source}
            <br />
            <code>{snapshot.knowledge.sourceCommit.slice(0, 12)}</code>
          </p>
          <p className={styles.cardFoot}>
            {t.indexed}: <Timestamp value={snapshot.knowledge.indexedAt} />
          </p>
          <p className={styles.cardFoot}>
            {t.corpus}: <code>{snapshot.knowledge.corpusVersion}</code>
          </p>
        </>
      )}
    </section>
  );
}

function ExecutionsCard({
  t,
  snapshot,
  insights,
  formats,
}: {
  t: Copy;
  snapshot: Snapshot | null;
  insights: Insights | null;
  formats: Formats;
}) {
  const completionShare = insights ? shareOf(insights.completionShare) : null;
  return (
    <section className={`operation-card ${styles.metricCard}`}>
      <div className={styles.cardHeading}>
        <h2>{t.executions}</h2>
        <span className={styles.cardLabel}>{t.executionWindow}</span>
      </div>
      <p className={`metric ${styles.value}`}>
        {snapshot ? formats.format.format(snapshot.executions.total) : "—"}
      </p>
      {snapshot && insights && (
        <dl>
          <dt>{t.completed}</dt>
          <dd>{formats.format.format(snapshot.executions.completed)}</dd>
          <dt>{t.completionShare}</dt>
          <dd>
            {completionShare === null ? t.notAvailable : formats.percent.format(completionShare)}
          </dd>
        </dl>
      )}
    </section>
  );
}

function UsageCard({
  t,
  snapshot,
  formats,
}: {
  t: Copy;
  snapshot: Snapshot | null;
  formats: Formats;
}) {
  return (
    <section className={`operation-card ${styles.metricCard}`}>
      <div className={styles.cardHeading}>
        <h2>{t.usage}</h2>
        <span className={styles.cardLabel}>{t.usageWindow}</span>
      </div>
      <p className={`metric ${styles.value}`}>
        {snapshot ? formats.money.format(snapshot.usage.settledUsd) : "—"}
      </p>
      {snapshot && (
        <dl>
          <dt>{t.reserve}</dt>
          <dd>{formats.money.format(snapshot.usage.reservedUsd)}</dd>
          <dt>{t.budget}</dt>
          <dd>{formats.money.format(snapshot.usage.budgetUsd)}</dd>
        </dl>
      )}
    </section>
  );
}

function latency(value: number | null | undefined, t: Copy, format: Format): string {
  return value === null || value === undefined ? t.notAvailable : `${format.format(value)} ms`;
}

function TracePanel({
  t,
  locale,
  snapshot,
  grafanaUrl,
  format,
}: {
  t: Copy;
  locale: OperationsLocale;
  snapshot: Snapshot | null;
  grafanaUrl: string | null;
  format: Format;
}) {
  return (
    <section
      id="execution-details"
      tabIndex={-1}
      className={`operation-card trace-section ${styles.tracePanel}`}
    >
      <div className={styles.panelHeading}>
        <div>
          <p className="eyebrow">{t.firstOutput}</p>
          <h2>{t.traces}</h2>
        </div>
        {grafanaUrl && (
          <ButtonLink href={grafanaUrl} target="_blank" rel="noopener noreferrer">
            {t.grafana}
            <span aria-hidden="true">↗</span>
          </ButtonLink>
        )}
      </div>
      <dl className={styles.latencyStats}>
        <div>
          <dt>{t.median}</dt>
          <dd>{latency(snapshot?.executions.firstTokenP50Ms, t, format)}</dd>
        </div>
        <div>
          <dt>{t.tail}</dt>
          <dd>{latency(snapshot?.executions.firstTokenP95Ms, t, format)}</dd>
        </div>
      </dl>
      <p className={styles.caption}>{t.latencyContext}</p>
      <p className={styles.caption}>{t.traceContext}</p>
      <TraceExplorer traces={snapshot?.traces ?? []} locale={locale} />
    </section>
  );
}

function BudgetMeter({
  t,
  insights,
  fill,
  percent,
}: {
  t: Copy;
  insights: Insights;
  fill: number;
  percent: Format;
}) {
  const share = shareOf(insights.budgetShare);
  if (share === null) return <p>{t.zeroBudget}</p>;
  return (
    <meter
      className="sr-only"
      min={0}
      max={100}
      value={fill}
      aria-label={t.budgetShare}
      aria-valuetext={percent.format(share)}
    />
  );
}

function BudgetDetails({
  t,
  snapshot,
  insights,
  formats,
}: {
  t: Copy;
  snapshot: Snapshot;
  insights: Insights;
  formats: Formats;
}) {
  const { format, money, percent } = formats;
  const share = shareOf(insights.budgetShare);
  const fill = share === null ? 0 : Math.min(100, Math.max(0, share * 100));
  return (
    <>
      <div className={styles.budgetSummary}>
        <div
          className={styles.budgetRing}
          aria-hidden="true"
          style={{
            background: `conic-gradient(var(--accent) ${fill}%, var(--line-subtle) 0)`,
          }}
        >
          <span>{share === null ? "—" : percent.format(share)}</span>
        </div>
        <div>
          <p className={styles.budgetValue}>{money.format(insights.accountedUsd)}</p>
          <p>{t.accounted}</p>
        </div>
      </div>
      <BudgetMeter t={t} insights={insights} fill={fill} percent={percent} />
      <dl>
        <dt>{t.remaining}</dt>
        <dd>{money.format(insights.remainingUsd)}</dd>
        <dt>{t.budget}</dt>
        <dd>{money.format(snapshot.usage.budgetUsd)}</dd>
        <dt>{t.input}</dt>
        <dd>{format.format(snapshot.usage.inputTokens)}</dd>
        <dt>{t.output}</dt>
        <dd>{format.format(snapshot.usage.outputTokens)}</dd>
      </dl>
    </>
  );
}

function BudgetPanel({
  t,
  snapshot,
  insights,
  formats,
}: {
  t: Copy;
  snapshot: Snapshot | null;
  insights: Insights | null;
  formats: Formats;
}) {
  return (
    <section className={`operation-card ${styles.budgetPanel}`}>
      <p className="eyebrow">{t.usageWindow}</p>
      <h2>{t.budgetTitle}</h2>
      {snapshot && insights ? (
        <BudgetDetails t={t} snapshot={snapshot} insights={insights} formats={formats} />
      ) : (
        <p>{t.notAvailable}</p>
      )}
      <p className={styles.caption}>{t.pricing}</p>
    </section>
  );
}

function Provenance({ t, snapshot }: { t: Copy; snapshot: Snapshot }) {
  return (
    <details className={styles.provenance}>
      <summary>{t.snapshotDetails}</summary>
      <dl>
        <dt>API</dt>
        <dd>
          <code>{snapshot.apiCommit}</code>
        </dd>
        <dt>{t.pricingRevision}</dt>
        <dd>{snapshot.usage.pricingRevision}</dd>
      </dl>
    </details>
  );
}

export function Dashboard({
  result,
  role,
  locale,
  theme,
  fixture,
  grafanaUrl,
  projectOverview,
  assistantFeedback,
}: {
  result: OperationalRead;
  role: "owner" | "viewer";
  locale: OperationsLocale;
  theme: ThemePreference;
  fixture: boolean;
  grafanaUrl: string | null;
  projectOverview: ReactNode;
  assistantFeedback: ReactNode;
}) {
  const t = operationsCopy[locale];
  const snapshot = result.kind === "available" ? result.snapshot : null;
  const insights = snapshot ? summarizeOperations(snapshot) : null;
  const formats: Formats = {
    format: numberFormat(locale),
    money: numberFormat(locale, {
      style: "currency",
      currency: "USD",
      maximumFractionDigits: 4,
    }),
    percent: numberFormat(locale, {
      style: "percent",
      maximumFractionDigits: 1,
    }),
  };
  return (
    <main
      id="main"
      tabIndex={-1}
      className={`operations-shell ${styles.shell}`}
      lang={languageTag(locale)}
    >
      <DashboardHeader t={t} locale={locale} role={role} theme={theme} />
      <DashboardToolbar t={t} locale={locale} checkedAt={result.checkedAt} />
      {fixture && <p className={`operational-notice ${styles.fixtureNotice}`}>{t.fixture}</p>}
      {projectOverview}
      {!snapshot && <MissingSnapshotNotice t={t} result={result} />}
      <div id="overview" tabIndex={-1} className={styles.overviewGrid}>
        <div className={`operations-grid ${styles.metricsGrid}`}>
          <StatusCard t={t} snapshot={snapshot} />
          <KnowledgeCard t={t} snapshot={snapshot} />
          <ExecutionsCard t={t} snapshot={snapshot} insights={insights} formats={formats} />
          <UsageCard t={t} snapshot={snapshot} formats={formats} />
        </div>
        {snapshot && (
          <SnapshotChart executions={snapshot.executions} usage={snapshot.usage} locale={locale} />
        )}
      </div>
      {assistantFeedback}
      <div className={styles.detailGrid}>
        <TracePanel
          t={t}
          locale={locale}
          snapshot={snapshot}
          grafanaUrl={grafanaUrl}
          format={formats.format}
        />
        <BudgetPanel t={t} snapshot={snapshot} insights={insights} formats={formats} />
      </div>
      {snapshot && <Provenance t={t} snapshot={snapshot} />}
    </main>
  );
}
