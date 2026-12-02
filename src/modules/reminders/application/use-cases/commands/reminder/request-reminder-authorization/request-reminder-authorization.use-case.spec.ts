import { describe, expect, it, vi } from 'vitest';

import { Reminder } from '../../../../../domain/aggregates/reminder/reminder.aggregate.js';
import type { ReminderAuthorizationStore } from '../../../../ports/outbound/transactions/reminder/reminder-authorization-store.port.js';
import type { ReminderAuthorizationUnitOfWork } from '../../../../ports/outbound/transactions/reminder/reminder-authorization-unit-of-work.port.js';
import { RequestReminderAuthorization } from './request-reminder-authorization.use-case.js';

/** Atelier Nord, Camille Martin and her reminder on CAD-482. */
const atelierNord = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f';
const camilleMartin = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b30';
const reminderId = '019a7a10-2b3c-7d4e-8f5a-6b7c8d9e0f31';
const now = Date.parse('2026-12-03T09:00:00Z');

function setup(status: 'active' | 'pending' | 'deleted') {
  const reminder = Reminder.restore({
    id: reminderId,
    organizationId: atelierNord,
    userId: camilleMartin,
    taskId: '019a7a10-2b3c-7d4e-8f5a-6b7c8d9e0f32',
    remindAt: now - 1_000,
    note: null,
    createdAt: now - 86_400_000,
    firedAt: null,
    completedAt: null,
    version: 1,
    scheduleVersion: 1,
  });
  const store = {
    readOrganizationStatus: vi.fn(() => Promise.resolve(status)),
    deferWhilePending: vi.fn<ReminderAuthorizationStore['deferWhilePending']>().mockResolvedValue(),
    allocateAttemptId: vi.fn(() => Promise.resolve('019a7a10-2b3c-7d4e-8f5a-6b7c8d9e0f33')),
    findAttempt: vi.fn(),
    lockReminder: vi.fn(() => Promise.resolve(reminder)),
    lockCurrentAttempt: vi.fn(() => Promise.resolve(null)),
    requestAuthorization: vi
      .fn<ReminderAuthorizationStore['requestAuthorization']>()
      .mockResolvedValue(),
    scheduleRetry: vi.fn<ReminderAuthorizationStore['scheduleRetry']>().mockResolvedValue(),
    finishAttempt: vi.fn(),
    save: vi.fn(),
    recordDue: vi.fn(),
  } satisfies ReminderAuthorizationStore;
  const work: ReminderAuthorizationUnitOfWork = { run: (_id, run) => run(store) };
  return { store, useCase: new RequestReminderAuthorization(work, () => now) };
}

const input = {
  organizationId: atelierNord,
  userId: camilleMartin,
  reminderId,
  scheduleVersion: 1,
  expiresAt: now + 30_000,
  retryCount: 0,
  previousAttemptId: null,
};

describe('RequestReminderAuthorization', () => {
  it('asks Task for a due reminder of an active organization', async () => {
    const { store, useCase } = setup('active');

    await expect(useCase.execute(input)).resolves.toBe(true);
    expect(store.requestAuthorization).toHaveBeenCalledOnce();
    expect(store.deferWhilePending).not.toHaveBeenCalled();
  });

  it('postpones a due reminder 15 minutes while the deletion of its organization is pending', async () => {
    const { store, useCase } = setup('pending');

    await expect(useCase.execute(input)).resolves.toBe(false);
    expect(store.requestAuthorization).not.toHaveBeenCalled();
    expect(store.deferWhilePending).toHaveBeenCalledExactlyOnceWith({
      organizationId: atelierNord,
      userId: camilleMartin,
      reminderId,
      scheduleVersion: 1,
      retryCount: 0,
      previousAttemptId: null,
      runAt: now + 15 * 60_000,
    });
  });

  it('drops the reminder of an organization deleted for good', async () => {
    const { store, useCase } = setup('deleted');

    await expect(useCase.execute(input)).resolves.toBe(false);
    expect(store.lockReminder).not.toHaveBeenCalled();
    expect(store.requestAuthorization).not.toHaveBeenCalled();
    expect(store.deferWhilePending).not.toHaveBeenCalled();
  });
});
