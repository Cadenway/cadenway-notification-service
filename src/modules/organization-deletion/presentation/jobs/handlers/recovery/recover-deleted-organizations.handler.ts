import type { Job, JobsService } from '@cadenway/nest-jobs';
import { Logger } from '@nestjs/common';
import type { OnApplicationBootstrap } from '@nestjs/common';

import type { RecoverDeletedOrganizations } from '../../../../application/use-cases/commands/recovery/recover-deleted-organizations/recover-deleted-organizations.use-case.js';

/**
 * Schedules and works `organization-deletion.recover`, a system job without payload: the recovery
 * of missed deletions from the tombstone export of organization-service, the resumption of
 * unfinished erasures and the pending reconciliation of the stops. It is registered after the deletion consumers, so it starts after them.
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
    const { pages, recovered, resumed, resumeFailures, reconciliation } =
      await this.recover.execute({ signal: job.signal });
    if (reconciliation !== null) {
      for (const organizationId of reconciliation.unknown) {
        // A local stop organization-service never heard of: kept, for an operator to look at.
        this.logger.warn(
          { jobId: job.id, organizationId },
          'organization deletion stop unknown to organization-service, stop kept',
        );
      }
      for (const organizationId of reconciliation.released) {
        // A cancellation event this service missed.
        this.logger.warn(
          { jobId: job.id, organizationId },
          'missed organization deletion cancellation reconciled, stop released',
        );
      }
      const { generation, status, scheduled, fenced } = reconciliation;
      const log = { jobId: job.id, generation, status, scheduled, fenced: fenced.length };
      if (status === 'pending-export-failed' || status === 'lookup-failed') {
        // organization-service could not answer: the generation stays pending for the next run.
        this.logger.warn(log, 'organization deletion stops not reconciled yet, stops kept');
      } else {
        this.logger.log(log, 'organization deletion stops reconciliation progressed');
      }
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
