import type { Job, JobsService } from '@cadenway/nest-jobs';
import { Logger } from '@nestjs/common';
import type { OnApplicationBootstrap } from '@nestjs/common';

import type { EraseQuotaCrossings } from '../../../../application/use-cases/commands/retention/erase-quota-crossings/erase-quota-crossings.use-case.js';

/**
 * Schedules and works the system sweep of the quota crossing receipts, with an empty payload. It
 * runs whether or not quota alerts are configured, so a receipt is always erased on time.
 */
export class EraseQuotaCrossingsHandler implements OnApplicationBootstrap {
  // #region Properties
  /** Logger of the handler, routed to the JSON logs of the kit. */
  private readonly logger: Logger = new Logger(EraseQuotaCrossingsHandler.name);
  // #endregion

  // #region Constructor
  /** Uses the provisioned queue and its UTC schedule. */
  public constructor(
    private readonly jobs: Pick<JobsService, 'work' | 'schedule'>,
    private readonly erase: Pick<EraseQuotaCrossings, 'execute'>,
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
      throw new Error('Invalid quota crossing sweep job.');
    }
    job.signal.throwIfAborted();
    const erased = await this.erase.execute();
    if (erased > 0) this.logger.log({ erased, jobId: job.id }, 'quota crossing receipts erased');
  }
  // #endregion
}
