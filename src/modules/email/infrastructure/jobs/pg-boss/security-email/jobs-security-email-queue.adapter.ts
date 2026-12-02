import { SystemTransactionRunner } from '@cadenway/nest-common/database';
import type { TransactionScope } from '@cadenway/nest-common/database';
import { JobsService } from '@cadenway/nest-jobs';
import { Injectable } from '@nestjs/common';
import {
  SEND_SECURITY_EMAIL_QUEUE,
  SEND_SIGN_IN_PROVIDER_EMAIL_QUEUE,
} from '../../../../../../config/job-queues.js';
import type { SecurityEmailQueue } from '../../../../application/ports/outbound/jobs/security-email/security-email-queue.port.js';
import type { SecurityEmailTemplate } from '../../../../domain/value-objects/security-email/security-email-template.value-object.js';

/**
 * Function queueOf
 *
 * @description
 * The queue of a security e-mail. The e-mails of the sign-in providers go to
 * `email.send-sign-in-provider`, which only the releases that render them work: a release before
 * them works `email.send-security` alone, so during a rolling deploy or after a rollback it never
 * claims a delivery whose template it cannot read. Every other template stays on
 * `email.send-security`, where both releases render it.
 *
 * @param {SecurityEmailTemplate} template - The e-mail of the delivery.
 * @returns {string} The name of its queue.
 */
export function queueOf(template: SecurityEmailTemplate): string {
  switch (template) {
    case 'sign-in-provider-linked':
    case 'sign-in-provider-unlinked':
      return SEND_SIGN_IN_PROVIDER_EMAIL_QUEUE;
    case 'password-reset':
    case 'password-changed':
    case 'email-changed':
    case 'new-device':
    case 'deletion-scheduled':
    case 'deletion-cancelled':
    case 'two-step-enabled':
    case 'two-step-disabled':
    case 'authenticator-app-replaced':
    case 'backup-codes-regenerated':
    case 'security-key-added':
    case 'security-key-removed':
      return SEND_SECURITY_EMAIL_QUEUE;
  }
}

/**
 * Interface SendSecurityEmailJob
 *
 * @description
 * Payload of a job of `email.send-security` or `email.send-sign-in-provider`: the id of the
 * delivery, nothing else. The address, the
 * device and the reset token stay in `pending_security_emails`, so the rows of pg-boss, kept an
 * hour after the job finished and a day as dead letters, hold none of them.
 */
export interface SendSecurityEmailJob {
  // #region Properties
  /**
   * Property deliveryId
   *
   * @description
   * Id of the delivery in `security_email_deliveries`.
   *
   * @type {string}
   * @readonly
   */
  readonly deliveryId: string;
  // #endregion
}

/**
 * Class JobsSecurityEmailQueue
 *
 * @description
 * `SecurityEmailQueue` on the durable jobs of `@cadenway/nest-jobs` (pg-boss in this service's own
 * database). The job is inserted through the client of the system transaction already open, so it
 * exists if and only if the delivery is committed, on the queue of its template (`queueOf`). Its
 * occurrence key is the id of the delivery: enqueueing the same delivery twice inserts nothing.
 */
@Injectable()
export class JobsSecurityEmailQueue implements SecurityEmailQueue {
  // #region Properties
  /**
   * Property system
   *
   * @description
   * The system transaction runner of the kit, joined to reach the open transaction.
   *
   * @type {SystemTransactionRunner}
   * @readonly
   */
  private readonly system: SystemTransactionRunner;

  /**
   * Property jobs
   *
   * @description
   * The jobs of `JobsModule`.
   *
   * @type {JobsService}
   * @readonly
   */
  private readonly jobs: JobsService;
  // #endregion

  // #region Constructor
  /**
   * Constructor
   *
   * @description
   * Receives the system transaction runner and the jobs service.
   *
   * @param {SystemTransactionRunner} system - The system transaction runner.
   * @param {JobsService} jobs - The jobs service.
   * @constructor
   */
  public constructor(system: SystemTransactionRunner, jobs: JobsService) {
    this.system = system;
    this.jobs = jobs;
  }
  // #endregion

  // #region Methods
  /**
   * Method enqueue
   *
   * @description
   * Inserts the job of a delivery in the open transaction, on the queue of its template.
   *
   * @param {string} deliveryId - Id of the delivery.
   * @param {SecurityEmailTemplate} template - The e-mail of the delivery.
   * @returns {Promise<void>} Settles once the job is inserted.
   */
  public async enqueue(deliveryId: string, template: SecurityEmailTemplate): Promise<void> {
    const job: SendSecurityEmailJob = { deliveryId };
    await this.system.run(async (tx: TransactionScope): Promise<void> => {
      await this.jobs.enqueue(tx, queueOf(template), job, { occurrenceKey: deliveryId });
    });
  }
  // #endregion
}
