import type { AuditEvent } from "../domain/audit-event.ts";

/**
 * The append-only access audit as the rest of the application sees it. `Tx` is the writer's
 * transaction handle. The port does not hide that a same-transaction write needs the caller's
 * connection, so the PostgreSQL adapters instantiate it with a pg connection; the pure layers never
 * name it. `record` joins the caller's transaction so a failed audit
 * write rolls the audited change back, while `tryRecord` is for events that must never change
 * an access decision.
 */
export interface AuditTrail<Tx> {
  /** Server-generated correlation id; a client-supplied id is never trusted. */
  requestId(source: object | undefined): string;
  /** Writes inside the caller's transaction; failures propagate. */
  record(tx: Tx, event: AuditEvent): Promise<void>;
  /** Best effort: a failed write is logged without detail and swallowed. */
  tryRecord(event: AuditEvent): Promise<void>;
  emailOf(userId: string): Promise<string | undefined>;
  /** True when the user holds a second or later account, which makes a new one a link. */
  hasFurtherAccount(userId: string): Promise<boolean>;
}
