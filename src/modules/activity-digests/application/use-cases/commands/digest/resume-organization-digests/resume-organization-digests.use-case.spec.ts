import { describe, expect, it, vi } from 'vitest';

import type { ActivityEmailStore } from '../../../../ports/outbound/transactions/digest/activity-email-store.port.js';
import type { ActivityEmailUnitOfWork } from '../../../../ports/outbound/transactions/digest/activity-email-unit-of-work.port.js';
import { ResumeOrganizationDigests } from './resume-organization-digests.use-case.js';

describe('ResumeOrganizationDigests', () => {
  it('plans at once every account with candidates left unassigned during the deletion', async () => {
    const listUnassignedRecipients = vi
      .fn<ActivityEmailStore['listUnassignedRecipients']>()
      .mockResolvedValue(['camille', 'ines']);
    const enqueuePlan = vi.fn<ActivityEmailStore['enqueuePlan']>().mockResolvedValue();
    const store = { listUnassignedRecipients, enqueuePlan } as unknown as ActivityEmailStore;
    const work: ActivityEmailUnitOfWork = {
      runTenant: (_organizationId, run) => run(store),
      runAccount: vi.fn(),
    };

    await expect(
      new ResumeOrganizationDigests(work, () => 42).execute({ organizationId: 'atelier-nord' }),
    ).resolves.toEqual({ planned: 2 });

    expect(listUnassignedRecipients).toHaveBeenCalledExactlyOnceWith('atelier-nord', 1_000);
    expect(enqueuePlan.mock.calls).toEqual([
      ['camille', 42],
      ['ines', 42],
    ]);
  });
});
