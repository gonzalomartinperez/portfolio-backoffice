import { ButtonLink } from "#shared/ui/button-link.tsx";
import type { OperationsLocale } from "./copy";
import type { Copy, Format, Formats, Insights, Snapshot } from "./dashboard-shared";
import { shareOf } from "./dashboard-shared";
import { TraceExplorer } from "./trace-explorer";
import styles from "./workbench.module.css";

function latency(value: number | null | undefined, t: Copy, format: Format): string {
  return value === null || value === undefined ? t.notAvailable : `${format.format(value)} ms`;
}

export function TracePanel({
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

export function BudgetPanel({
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
