import type { SecurityEmailTemplate } from '../../../../../domain/value-objects/security-email/security-email-template.value-object.js';

/**
 * Interface SecurityEmailQueue
 *
 * @description
 * The durable queue of the security e-mails: one job per e-mail, enqueued in the transaction of the
 * delivery so that the job exists if and only if the delivery is committed. The job carries the id
 * of the delivery only, which is also its idempotency key: enqueueing the same delivery twice adds
 * nothing. The template lets the adapter keep the e-mails a previous release cannot read out of
 * the reach of its workers.
 */
export interface SecurityEmailQueue {
  // #region Methods
  /**
   * Method enqueue
   *
   * @description
   * Enqueues the sending of a delivery, inside the current transaction of the unit of work.
   *
   * @param {string} deliveryId - Id of the delivery in the send log.
   * @param {SecurityEmailTemplate} template - The e-mail of the delivery.
   * @returns {Promise<void>} Settles once the job is inserted, not sent.
   */
  enqueue(deliveryId: string, template: SecurityEmailTemplate): Promise<void>;
  // #endregion
}
