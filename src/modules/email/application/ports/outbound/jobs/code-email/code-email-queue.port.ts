import type { CodeEmailPurpose } from '../../../../../domain/value-objects/code-email/code-email-purpose.value-object.js';

/**
 * Interface CodeEmailQueue
 *
 * @description
 * The durable queue of the code e-mails: one job per e-mail, enqueued in the transaction of the
 * delivery so that the job exists if and only if the delivery is committed. The job carries the id
 * of the delivery only, which is also its idempotency key: enqueueing the same delivery twice adds
 * nothing.
 */
export interface CodeEmailQueue {
  // #region Methods
  /**
   * Method enqueue
   *
   * @description
   * Enqueues the sending of a delivery, inside the current transaction of the unit of work.
   *
   * @param {string} deliveryId - Id of the delivery in the send log.
   * @param {CodeEmailPurpose} purpose - Routes the delivery to a worker that supports its template.
   * @returns {Promise<void>} Settles once the job is inserted, not sent.
   */
  enqueue(deliveryId: string, purpose: CodeEmailPurpose): Promise<void>;
  // #endregion
}
