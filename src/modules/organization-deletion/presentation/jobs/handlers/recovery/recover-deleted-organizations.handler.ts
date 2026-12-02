import type { Job, JobsService } from '@cadenway/nest-jobs';
import { Logger } from '@nestjs/common';
import type { OnApplicationBootstrap } from '@nestjs/common';

import type { RecoverDeletedOrganizations } from '../../../../application/use-cases/commands/recovery/recover-deleted-organizations/recover-deleted-organizations.use-case.js';

/**
 * Schedules and works `organization-deletion.recover`, a system job without payload: the recovery
 * of missed deletions from the tombstone export of organization-service, then the resumption of
 * unfinished erasures. It is registered after the deletion consumers, so it starts after them.
 */
export class RecoverDeletedOrganizationsHandler implements OnApplicationBootstrap {
  // #region Properties
  /** Logger of the handler, routed to the JSON logs of the kit. */
  private readonly logger: Logger = new Logger(RecoverDeletedOrganizationsHandler.name);
  // #endregion

  // #region Constructor
  /** Binds the worker registry, the use case, the queue and its UTC schedule. */
  public constructor(
    private readonly jobs: Pick<JobsService, 'work' | 'schedule'>,
    private readonly recover: Pick<RecoverDeletedOrganizations, 'execute'>,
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
   * Runs one recovery.
   *
   * @throws {Error} When the job was not created by the schedule's system scope with no payload.
   */
  public async handle(job: Job): Promise<void> {
    if (job.organizationId !== null || job.payload !== null) {
      throw new Error('Invalid deleted organizations recovery job.');
    }
    const { pages, recovered, resumed, resumeFailures, reactivated } = await this.recover.execute({
      signal: job.signal,
    });
    for (const organizationId of reactivated) {
      // A pending deletion past its date without a tombstone: its cancellation event was missed.
      this.logger.warn(
        { jobId: job.id, organizationId },
        'overdue organization deletion without tombstone, organization made active again',
      );
    }
    if (recovered > 0 || resumed > 0 || resumeFailures > 0) {
      this.logger.warn(
        { jobId: job.id, pages, recovered, resumed, resumeFailures },
        'missed organization deletions recovered',
      );
    }
  }
  // #endregion
}
