import {
  type Copy,
  type Formats,
  type Insights,
  type Snapshot,
  shareOf,
  Timestamp,
} from "./dashboard-shared";
import styles from "./workbench.module.css";

export function StatusCard({ t, snapshot }: { t: Copy; snapshot: Snapshot | null }) {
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

export function KnowledgeCard({ t, snapshot }: { t: Copy; snapshot: Snapshot | null }) {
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

export function ExecutionsCard({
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

export function UsageCard({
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
