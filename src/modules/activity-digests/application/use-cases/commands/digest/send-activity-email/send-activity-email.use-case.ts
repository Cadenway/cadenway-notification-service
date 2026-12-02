import type { ActivityEmailRecipient } from '../../../../models/digest/activity-email-recipient.model.js';
import type { ActivityEmailSender } from '../../../../ports/outbound/email/digest/activity-email-sender.port.js';
import type { ActivityRecipientReader } from '../../../../ports/outbound/identity/digest/activity-recipient-reader.port.js';
import type { InactiveOrganizations } from '../../../../ports/outbound/organization/lifecycle/inactive-organizations.port.js';
import type { ActivityDeliveryStore } from '../../../../ports/outbound/transactions/digest/activity-delivery-store.port.js';
import type { ActivityDeliveryUnitOfWork } from '../../../../ports/outbound/transactions/digest/activity-delivery-unit-of-work.port.js';
import type { SendActivityEmailInput } from './send-activity-email.input.js';
import type { SendActivityEmailOutput } from './send-activity-email.output.js';

interface ClaimedDelivery {
  // #region Properties
  /** Authorization and lease deadline for a sanitized dispatch. */
  readonly leaseId: string;
  readonly validUntil: number;
  readonly count: number;

  /** Organizations whose deletion is pending: their items go back to planning, unsettled. */
  readonly held: readonly string[];

  /** Organizations of the items the e-mail counts, checked again just before it leaves. */
  readonly counted: readonly string[];

  /** Cadence of the occurrence: an individual one is reopened when its item is held. */
  readonly cadence: 'each' | 'daily' | 'weekly';
  // #endregion
}

/** The lease changed before the result could be recorded: the release is rolled back. */
class ActivityLeaseLost extends Error {}

/** Compares Identity fields that authorize the address and determine the schedule and language. */
function sameRecipient(a: ActivityEmailRecipient, b: ActivityEmailRecipient): boolean {
  return (
    a.userId.toLowerCase() === b.userId.toLowerCase() &&
    a.version === b.version &&
    a.email === b.email &&
    a.language === b.language &&
    a.timeZone === b.timeZone
  );
}

/**
 * Sends a leased occurrence only while each included Task permit remains valid. The items of an
 * organization whose deletion is pending are left out of the e-mail and go back to planning,
 * unsettled, so a cancellation sends them later; those of an organization deleted for good are left
 * out and settled with the occurrence.
 */
export class SendActivityEmail {
  // #region Constructor
  /** Binds the current Identity reader, durable state and existing email capability. */
  public constructor(
    private readonly recipients: ActivityRecipientReader,
    private readonly work: ActivityDeliveryUnitOfWork,
    private readonly email: ActivityEmailSender,
    private readonly clock: () => number,
    private readonly organizations: InactiveOrganizations,
  ) {}
  // #endregion

  // #region Methods
  /** Temporary failures release the lease and propagate to bounded job retries. */
  public async execute(
    input: SendActivityEmailInput,
    signal?: AbortSignal,
  ): Promise<SendActivityEmailOutput> {
    signal?.throwIfAborted();
    const { userId, occurrenceId, generation } = input;
    const recipient = await this.recipients.findCurrent(userId);
    signal?.throwIfAborted();
    if (recipient === null) {
      await this.work.runAccount(userId, (store) =>
        store.skipRecipient(userId, occurrenceId, generation),
      );
      return 'empty';
    }
    if (recipient.userId.toLowerCase() !== userId.toLowerCase()) {
      throw new Error('Activity recipient does not match the requested account.');
    }
    const delivery = await this.work.runAccount(userId, (store) =>
      this.claim(store, input, recipient.version),
    );
    if (delivery === null) return 'pending';
    const { leaseId, count, validUntil, held, counted, cadence } = delivery;
    try {
      signal?.throwIfAborted();
      if (count > 0) {
        if (this.clock() >= validUntil) return 'pending';
        const current = await this.recipients.findCurrent(userId);
        signal?.throwIfAborted();
        if (current === null) {
          return (await this.complete(input, leaseId, held, cadence)) ? 'empty' : 'pending';
        }
        if (!sameRecipient(recipient, current)) {
          await this.work.runAccount(userId, (store) => this.replan(store, input, leaseId));
          return 'pending';
        }
        if (this.clock() >= validUntil) return 'pending';
        // An organization whose deletion was scheduled, or which was deleted, since the claim:
        // nothing leaves, and the occurrence is planned again without its items.
        const stopped = await this.work.runAccount(userId, async (store) => {
          if ((await this.organizations.listInactive(counted)).length === 0) return false;
          await this.replan(store, input, leaseId);
          return true;
        });
        if (stopped) return 'pending';
        await this.email.send({ occurrenceId, recipient: current, count, validUntil });
      }
      const finished = await this.complete(input, leaseId, held, cadence);
      if (!finished) throw new Error('Activity delivery lease was lost.');
      return count === 0 ? 'empty' : 'sent';
    } finally {
      await this.work.runAccount(userId, (store) =>
        store.release(userId, occurrenceId, generation, leaseId),
      );
    }
  }

  /** Captures current choices and positive permits under the same account transaction. */
  private async claim(
    store: ActivityDeliveryStore,
    input: SendActivityEmailInput,
    profileVersion: number,
  ): Promise<ClaimedDelivery | null> {
    const { userId, occurrenceId, generation } = input;
    const occurrence = await store.lockDueOccurrence(userId, occurrenceId, generation);
    if (occurrence === null) return null;
    const recipientId = userId.toLowerCase();
    if (
      occurrence.recipientId.toLowerCase() !== recipientId ||
      occurrence.occurrenceId !== occurrenceId ||
      occurrence.generation !== generation
    ) {
      throw new Error('Activity delivery does not match the requested occurrence.');
    }
    const preferences = await store.readPreferences(userId);
    if (
      preferences.cadence !== occurrence.cadence ||
      profileVersion !== occurrence.profileVersion
    ) {
      await this.replan(store, input);
      return null;
    }

    const decisions = await store.listDeliveryDecisions(userId, occurrenceId, generation);
    const inactive = await this.organizations.listInactive([
      ...new Set(decisions.map(({ organizationId }) => organizationId.toLowerCase())),
    ]);
    const excluded = new Set(inactive.map(({ organizationId }) => organizationId));
    const held = inactive
      .filter(({ status }) => status === 'pending')
      .map(({ organizationId }) => organizationId);
    const now = this.clock();
    let permitDeadline = Number.POSITIVE_INFINITY;
    let count = 0;
    const counted = new Set<string>();
    for (const { organizationId, recipientId: owner, kind, outcome, validUntil } of decisions) {
      if (owner.toLowerCase() !== recipientId) {
        throw new Error('Activity decision does not match the requested account.');
      }
      if (excluded.has(organizationId.toLowerCase())) continue;
      if (!preferences.enabled[kind]) continue;
      if (outcome === 'denied' && validUntil !== null) continue;
      if (
        outcome !== 'permitted' ||
        validUntil === null ||
        !Number.isSafeInteger(validUntil) ||
        validUntil <= now
      ) {
        return null;
      }
      permitDeadline = Math.min(permitDeadline, validUntil);
      count += 1;
      counted.add(organizationId.toLowerCase());
    }
    const lease = await store.claim(userId, occurrenceId, generation);
    if (!Number.isSafeInteger(lease.validUntil)) {
      throw new Error('Activity delivery lease has an invalid deadline.');
    }
    return {
      leaseId: lease.id,
      count,
      validUntil: Math.min(lease.validUntil, permitDeadline),
      held,
      counted: [...counted],
      cadence: occurrence.cadence,
    };
  }

  /** Transition and durable planning commit together, after the exact lease check. */
  private async replan(
    store: ActivityDeliveryStore,
    { userId, occurrenceId, generation }: SendActivityEmailInput,
    leaseId?: string,
  ): Promise<void> {
    if (await store.supersede(userId, occurrenceId, generation, leaseId)) {
      await store.enqueuePlan(userId, this.clock());
    }
  }

  /**
   * Records the result only while the same generation and lease still own it. The items held for
   * a pending deletion are first detached from the occurrence, so its completion does not settle
   * them, and the account is planned again; a lost lease rolls the detachment back. An individual
   * occurrence whose only item is held is superseded instead of completed, so planning reopens it
   * once the deletion is cancelled.
   */
  private async complete(
    input: SendActivityEmailInput,
    leaseId: string,
    held: readonly string[],
    cadence: ClaimedDelivery['cadence'],
  ): Promise<boolean> {
    const { userId, occurrenceId, generation } = input;
    try {
      return await this.work.runAccount(userId, async (store) => {
        if (held.length > 0 && cadence === 'each') {
          if (!(await store.supersede(userId, occurrenceId, generation, leaseId))) {
            throw new ActivityLeaseLost();
          }
          await store.enqueuePlan(userId, this.clock());
          return true;
        }
        if (held.length > 0) {
          await store.releaseCandidates(userId, occurrenceId, generation, held);
        }
        if (!(await store.finish(userId, occurrenceId, generation, leaseId))) {
          throw new ActivityLeaseLost();
        }
        if (held.length > 0) await store.enqueuePlan(userId, this.clock());
        return true;
      });
    } catch (error: unknown) {
      if (error instanceof ActivityLeaseLost) return false;
      throw error;
    }
  }
  // #endregion
}
