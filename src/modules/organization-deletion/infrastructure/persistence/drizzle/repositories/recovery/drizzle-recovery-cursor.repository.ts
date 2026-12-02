import type { SystemTransactionRunner } from '@cadenway/nest-common/database';
import { eq, sql } from 'drizzle-orm';

import type { RecoveryCursorStore } from '../../../../../application/ports/outbound/persistence/recovery/recovery-cursor-store.port.js';
import { organizationDeletionRecovery as recovery } from '../../schemas/recovery/organization-deletion-recovery.schema.js';

/** Key of the row of the tombstone export of organization-service. */
const SOURCE = 'deleted-organizations';

/** Keeps the cursors of the tombstone export in short system transactions. */
export class DrizzleRecoveryCursor implements RecoveryCursorStore {
  // #region Constructor
  /** Binds the system runner. */
  public constructor(private readonly system: SystemTransactionRunner) {}
  // #endregion

  // #region Methods
  /** The kept positions, all `null` before the first run. */
  public read(): Promise<{
    readonly cursor: string | null;
    readonly scanCursor: string | null;
    readonly scannedAt: number | null;
    readonly scanStartedAt: number | null;
  }> {
    return this.system.run(async (scope) => {
      const [row] = await scope.db
        .select({
          cursor: recovery.cursor,
          scanCursor: recovery.scanCursor,
          scannedAt: recovery.scannedAt,
          scanStartedAt: recovery.scanStartedAt,
        })
        .from(recovery)
        .where(eq(recovery.source, SOURCE));
      return {
        cursor: row?.cursor ?? null,
        scanCursor: row?.scanCursor ?? null,
        scannedAt: row?.scannedAt?.getTime() ?? null,
        scanStartedAt: row?.scanStartedAt?.getTime() ?? null,
      };
    });
  }

  /** Inserts or replaces the incremental cursor. */
  public async saveCursor(cursor: string | null): Promise<void> {
    await this.system.run((scope) =>
      scope.db
        .insert(recovery)
        .values({ source: SOURCE, cursor })
        .onConflictDoUpdate({
          target: recovery.source,
          set: { cursor, updatedAt: sql`clock_timestamp()` },
        }),
    );
  }

  /** Inserts or replaces the progress of the full rescan. */
  public async saveScan({
    scanCursor,
    scannedAt,
    scanStartedAt,
  }: {
    readonly scanCursor: string | null;
    readonly scannedAt: number | null;
    readonly scanStartedAt: number | null;
  }): Promise<void> {
    const values = {
      scanCursor,
      scannedAt: scannedAt === null ? null : new Date(scannedAt),
      scanStartedAt: scanStartedAt === null ? null : new Date(scanStartedAt),
    };
    await this.system.run((scope) =>
      scope.db
        .insert(recovery)
        .values({ source: SOURCE, ...values })
        .onConflictDoUpdate({
          target: recovery.source,
          set: { ...values, updatedAt: sql`clock_timestamp()` },
        }),
    );
  }
  // #endregion
}
