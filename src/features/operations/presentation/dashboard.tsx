import type { ReactNode } from "react";
import { languageTag, numberFormat } from "#shared/ui/intl.ts";
import type { ThemePreference } from "#shared/ui/theme.ts";
import { summarizeOperations } from "../domain/insights";
import type { OperationalRead } from "../domain/models";
import { SnapshotChart } from "./charts";
import { type OperationsLocale, operationsCopy } from "./copy";
import { ExecutionsCard, KnowledgeCard, StatusCard, UsageCard } from "./dashboard-cards";
import {
  DashboardHeader,
  DashboardToolbar,
  MissingSnapshotNotice,
  Provenance,
} from "./dashboard-chrome";
import { BudgetPanel, TracePanel } from "./dashboard-panels";
import type { Formats } from "./dashboard-shared";
import styles from "./workbench.module.css";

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
