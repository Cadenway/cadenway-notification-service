import type { SystemTransactionRunner } from '@cadenway/nest-common/database';
import { eq, sql } from 'drizzle-orm';

import type { RecoveryCursorStore } from '../../../../../application/ports/outbound/persistence/recovery/recovery-cursor-store.port.js';
import { organizationDeletionRecovery as recovery } from '../../schemas/recovery/organization-deletion-recovery.schema.js';

/** Key of the row of the tombstone export of organization-service. */
const SOURCE = 'deleted-organizations';

/** Keeps the cursor of the tombstone export in a short system transaction. */
export class DrizzleRecoveryCursor implements RecoveryCursorStore {
  // #region Constructor
  /** Binds the system runner. */
  public constructor(private readonly system: SystemTransactionRunner) {}
  // #endregion

  // #region Methods
  /** The kept cursor, `null` before the first page. */
  public read(): Promise<string | null> {
    return this.system.run(async (scope) => {
      const [row] = await scope.db
        .select({ cursor: recovery.cursor })
        .from(recovery)
        .where(eq(recovery.source, SOURCE));
      return row?.cursor ?? null;
    });
  }

  /** Inserts or replaces the cursor. */
  public async save(cursor: string): Promise<void> {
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
  // #endregion
}
