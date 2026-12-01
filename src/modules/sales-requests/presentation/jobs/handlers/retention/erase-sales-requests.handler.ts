import type { Job, JobsService } from '@cadenway/nest-jobs';
import { Logger } from '@nestjs/common';
import type { OnApplicationBootstrap } from '@nestjs/common';

import type { EraseSalesRequests } from '../../../../application/use-cases/commands/retention/erase-sales-requests/erase-sales-requests.use-case.js';

/**
 * Schedules and works the system sweep of the sales requests, with an empty payload. It runs
 * whether or not the sales mailbox is configured, so a request recorded before the address was
 * removed is still erased on time.
 */
export class EraseSalesRequestsHandler implements OnApplicationBootstrap {
  // #region Properties
  /** Logger of the handler, routed to the JSON logs of the kit. */
  private readonly logger: Logger = new Logger(EraseSalesRequestsHandler.name);
  // #endregion

  // #region Constructor
  /** Uses the provisioned queue and its UTC schedule. */
  public constructor(
    private readonly jobs: Pick<JobsService, 'work' | 'schedule'>,
    private readonly erase: Pick<EraseSalesRequests, 'execute'>,
    private readonly queueName: string,
    private readonly cron: string,
  ) {}
  // #endregion

  // #region Methods
  /** Registers the persistent schedule and its worker on each replica. */
  public async onApplicationBootstrap(): Promise<void> {
    await this.jobs.schedule(this.queueName, this.cron, { timeZone: 'UTC' });
    await this.jobs.work(this.queueName, (job: Job) => this.handle(job));
  }

  /**
   * Runs one sweep.
   *
   * @throws {Error} When the job was not created by the schedule's system scope with no payload.
   */
  public async handle(job: Job): Promise<void> {
    if (job.organizationId !== null || job.payload !== null) {
      throw new Error('Invalid sales request sweep job.');
    }
    job.signal.throwIfAborted();
    const { failed, unconfirmed, erased } = await this.erase.execute();
    if (failed > 0 || unconfirmed > 0) {
      // Requests whose job ended without settling them: the operator checks the queue and SMTP.
      this.logger.warn(
        { failed, unconfirmed, jobId: job.id },
        'sales requests settled after their job ended',
      );
    }
    if (erased > 0) this.logger.log({ erased, jobId: job.id }, 'sales requests erased');
  }
  // #endregion
}
