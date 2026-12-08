import { SignOut } from "#features/auth/entry.tsx";
import { Button } from "#shared/ui/button.tsx";
import { ButtonLink } from "#shared/ui/button-link.tsx";
import type { ThemePreference } from "#shared/ui/theme.ts";
import type { OperationalRead } from "../domain/models";
import type { OperationsLocale } from "./copy";
import { type Copy, type Snapshot, Timestamp } from "./dashboard-shared";
import { Preferences } from "./preferences";
import styles from "./workbench.module.css";

export function DashboardHeader({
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

export function DashboardToolbar({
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

export function MissingSnapshotNotice({ t, result }: { t: Copy; result: OperationalRead }) {
  const pending = result.kind === "unconfigured";
  return (
    <section className="operational-notice">
      <h2>{pending ? t.pendingTitle : t.unavailableTitle}</h2>
      <p>{pending ? t.pendingBody : t.unavailableBody}</p>
    </section>
  );
}

export function Provenance({ t, snapshot }: { t: Copy; snapshot: Snapshot }) {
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
