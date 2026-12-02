import { ProblemException } from '@cadenway/nest-common';
import type { TransactionScope } from '@cadenway/nest-common/database';
import { describe, expect, it, vi } from 'vitest';

import { guardOrganizationWrites, type TenantRunner } from './guard-organization-writes.js';

const atelierNord = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f';

/** A runner that opens a tenant transaction of Atelier Nord. */
const runner: TenantRunner = {
  run: (work) => work({ kind: 'tenant', organizationId: atelierNord } as TransactionScope),
};

describe('guardOrganizationWrites', () => {
  it('refuses a write for an organization deleted for good before running it', async () => {
    const work = vi.fn(() => Promise.resolve('written'));
    const guarded = guardOrganizationWrites(runner, () => Promise.resolve(true));

    const refusal = await guarded.run(work).catch((error: unknown) => error);

    expect(refusal).toBeInstanceOf(ProblemException);
    expect((refusal as ProblemException).problem).toMatchObject({
      status: 404,
      code: 'organization.not-found',
    });
    expect(work).not.toHaveBeenCalled();
  });

  it('runs the write of an organization that is not deleted, and reads without checking', async () => {
    const isDeleted = vi.fn(() => Promise.resolve(false));
    const guarded = guardOrganizationWrites(runner, isDeleted);

    await expect(guarded.run(() => Promise.resolve('written'))).resolves.toBe('written');
    expect(isDeleted).toHaveBeenCalledExactlyOnceWith(atelierNord);
    await expect(guarded.run(() => Promise.resolve('read'), { readOnly: true })).resolves.toBe(
      'read',
    );
    expect(isDeleted).toHaveBeenCalledOnce();
  });
});
