import { describe, expect, it, vi } from 'vitest';

import type { OrganizationDeletionStore } from '../../../../ports/outbound/transactions/deletion/organization-deletion-store.port.js';
import type { OrganizationDeletionUnitOfWork } from '../../../../ports/outbound/transactions/deletion/organization-deletion-unit-of-work.port.js';
import { ApplyOrganizationDeletionFact } from './apply-organization-deletion-fact.use-case.js';

/** Atelier Nord, Camille Martin its owner, and the deletion of the contract example. */
const atelierNord = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f';
const camilleMartin = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b30';
const deletionId = '019a7a10-2b3c-7d4e-8f5a-6b7c8d9e0f11';
const scheduledAt = Date.parse('2026-12-02T10:00:00Z');
const deleteAt = Date.parse('2027-01-01T10:00:00Z');

function fixture(
  outcome: 'applied' | 'stale' | 'dropped',
  organizationName: string | null = null,
  emailDue: boolean = outcome === 'applied',
) {
  const store = {
    apply: vi
      .fn<OrganizationDeletionStore['apply']>()
      .mockResolvedValue({ outcome, emailDue, organizationName }),
    stageEmail: vi.fn<OrganizationDeletionStore['stageEmail']>().mockResolvedValue(undefined),
    stageErasure: vi.fn<OrganizationDeletionStore['stageErasure']>().mockResolvedValue(undefined),
    resumeActivity: vi
      .fn<OrganizationDeletionStore['resumeActivity']>()
      .mockResolvedValue(undefined),
  } satisfies OrganizationDeletionStore;
  const work: OrganizationDeletionUnitOfWork = { run: (_id, run) => run(store) };
  return { store, useCase: new ApplyOrganizationDeletionFact(work) };
}

describe('ApplyOrganizationDeletionFact', () => {
  it('e-mails the owner who scheduled the deletion, once per deletion', async () => {
    const { store, useCase } = fixture('applied', 'Atelier Nord');

    await expect(
      useCase.execute({
        organizationId: atelierNord,
        fact: {
          kind: 'scheduled',
          deletionSequence: 1,
          deletionId,
          organizationName: 'Atelier Nord',
          deleteAt,
        },
        occurredAt: scheduledAt,
        recipientUserId: camilleMartin,
        deletedOrganizationName: null,
      }),
    ).resolves.toBe('applied');

    expect(store.stageEmail).toHaveBeenCalledExactlyOnceWith(`${deletionId}:scheduled`, {
      kind: 'scheduled',
      recipientUserId: camilleMartin,
      organizationName: 'Atelier Nord',
      scheduledAt,
      deleteAt,
    });
    expect(store.stageErasure).not.toHaveBeenCalled();
  });

  it('e-mails the cancellation with the name of the scheduling it saw', async () => {
    const { store, useCase } = fixture('applied', 'Atelier Nord');

    await useCase.execute({
      organizationId: atelierNord,
      fact: { kind: 'cancelled', deletionSequence: 2, deletionId },
      occurredAt: scheduledAt,
      recipientUserId: camilleMartin,
      deletedOrganizationName: null,
    });

    expect(store.resumeActivity).toHaveBeenCalledOnce();
    expect(store.stageEmail).toHaveBeenCalledExactlyOnceWith(`${deletionId}:cancelled`, {
      kind: 'cancelled',
      recipientUserId: camilleMartin,
      organizationName: 'Atelier Nord',
    });
  });

  it('e-mails the owner of the final deletion and stages the erasure', async () => {
    const { store, useCase } = fixture('applied');

    await useCase.execute({
      organizationId: atelierNord,
      fact: { kind: 'deleted', deletionSequence: 2, deletionId, deletedAt: deleteAt },
      occurredAt: deleteAt,
      recipientUserId: camilleMartin,
      deletedOrganizationName: 'Atelier Nord',
    });

    expect(store.stageEmail).toHaveBeenCalledExactlyOnceWith('deleted', {
      kind: 'deleted',
      recipientUserId: camilleMartin,
      organizationName: 'Atelier Nord',
    });
    expect(store.stageErasure).toHaveBeenCalledOnce();
  });

  it.each(['stale', 'dropped'] as const)(
    'sends nothing and erases nothing for a %s fact',
    async (outcome) => {
      const { store, useCase } = fixture(outcome);

      await expect(
        useCase.execute({
          organizationId: atelierNord,
          fact: { kind: 'deleted', deletionSequence: null, deletionId: null, deletedAt: deleteAt },
          occurredAt: deleteAt,
          recipientUserId: camilleMartin,
          deletedOrganizationName: 'Atelier Nord',
        }),
      ).resolves.toBe(outcome);

      expect(store.stageEmail).not.toHaveBeenCalled();
      expect(store.stageErasure).not.toHaveBeenCalled();
    },
  );

  it('e-mails the event of a reconciled scheduling, state unchanged, and plans nothing again', async () => {
    const { store, useCase } = fixture('stale', null, true);

    await expect(
      useCase.execute({
        organizationId: atelierNord,
        fact: {
          kind: 'scheduled',
          deletionSequence: 3,
          deletionId,
          organizationName: 'Atelier Nord',
          deleteAt,
        },
        occurredAt: scheduledAt,
        recipientUserId: camilleMartin,
        deletedOrganizationName: null,
      }),
    ).resolves.toBe('stale');

    expect(store.stageEmail).toHaveBeenCalledExactlyOnceWith(
      `${deletionId}:scheduled`,
      expect.objectContaining({ kind: 'scheduled', organizationName: 'Atelier Nord' }),
    );
  });

  it('e-mails the event of a reconciled release without starting the activity again', async () => {
    const { store, useCase } = fixture('stale', 'Atelier Nord', true);

    await useCase.execute({
      organizationId: atelierNord,
      fact: { kind: 'cancelled', deletionSequence: 2, deletionId },
      occurredAt: scheduledAt,
      recipientUserId: camilleMartin,
      deletedOrganizationName: null,
    });

    expect(store.resumeActivity).not.toHaveBeenCalled();
    expect(store.stageEmail).toHaveBeenCalledExactlyOnceWith(`${deletionId}:cancelled`, {
      kind: 'cancelled',
      recipientUserId: camilleMartin,
      organizationName: 'Atelier Nord',
    });
  });

  it.each(['stale', 'dropped'] as const)(
    'sends nothing for a %s cancellation whose e-mail is not due',
    async (outcome) => {
      const { store, useCase } = fixture(outcome, 'Atelier Nord', false);

      await useCase.execute({
        organizationId: atelierNord,
        fact: { kind: 'cancelled', deletionSequence: 2, deletionId },
        occurredAt: scheduledAt,
        recipientUserId: camilleMartin,
        deletedOrganizationName: null,
      });

      expect(store.resumeActivity).not.toHaveBeenCalled();
      expect(store.stageEmail).not.toHaveBeenCalled();
    },
  );

  it('applies a step without a user actor without e-mailing anyone', async () => {
    const { store, useCase } = fixture('applied', 'Atelier Nord');

    await useCase.execute({
      organizationId: atelierNord,
      fact: { kind: 'cancelled', deletionSequence: 2, deletionId },
      occurredAt: scheduledAt,
      recipientUserId: null,
      deletedOrganizationName: null,
    });

    expect(store.apply).toHaveBeenCalledOnce();
    expect(store.stageEmail).not.toHaveBeenCalled();
  });
});
