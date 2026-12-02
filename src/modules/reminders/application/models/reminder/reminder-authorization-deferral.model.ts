/**
 * The same reminder authorization job, postponed while the deletion of its organization is
 * pending: it keeps its schedule, retry count and previous attempt, so the reminder fires once the
 * deletion is cancelled, and finds nothing once the organization is erased.
 */
export interface ReminderAuthorizationDeferral {
  // #region Properties
  /** Routing and scheduling data of the postponed job. */
  readonly organizationId: string;
  readonly userId: string;
  readonly reminderId: string;
  readonly scheduleVersion: number;
  readonly retryCount: number;
  readonly previousAttemptId: string | null;

  /** When to check again (epoch milliseconds). */
  readonly runAt: number;
  // #endregion
}
