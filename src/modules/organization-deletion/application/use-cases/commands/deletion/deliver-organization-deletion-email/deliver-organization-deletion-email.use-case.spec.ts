import { describe, expect, it, vi } from 'vitest';

import type { OrganizationDeletionEmail } from '../../../../models/deletion/organization-deletion-email.model.js';
import { DeliverOrganizationDeletionEmail } from './deliver-organization-deletion-email.use-case.js';

/** Atelier Nord and Camille Martin, its owner. */
const atelierNord = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f';
const camilleMartin = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b30';
const emailId = '019a7a10-2b3c-7d4e-8f5a-6b7c8d9e0f40';
const deleted: OrganizationDeletionEmail = {
  kind: 'deleted',
  recipientUserId: camilleMartin,
  organizationName: 'Atelier Nord',
};
const recipient = {
  address: 'camille.martin@ateliernord.fr',
  language: 'fr',
  timeZone: 'Europe/Paris',
};

function setup(staged: OrganizationDeletionEmail | null, sendFails = false) {
  const emails = {
    find: vi.fn(() => Promise.resolve(staged)),
    discard: vi.fn<(organizationId: string, id: string) => Promise<void>>().mockResolvedValue(),
  };
  const recipients = { findCurrent: vi.fn(() => Promise.resolve(recipient)) };
  const sender = {
    send: vi.fn(() => (sendFails ? Promise.reject(new Error('smtp')) : Promise.resolve())),
  };
  return {
    emails,
    sender,
    useCase: new DeliverOrganizationDeletionEmail(emails, recipients, sender),
  };
}

const input = {
  organizationId: atelierNord,
  emailId,
  sendId: 'job-1',
  lastAttempt: false,
  signal: new AbortController().signal,
};

describe('DeliverOrganizationDeletionEmail', () => {
  it('sends the staged e-mail, then discards its content', async () => {
    const { useCase, emails, sender } = setup(deleted);

    await expect(useCase.execute(input)).resolves.toBe('sent');
    expect(sender.send).toHaveBeenCalledExactlyOnceWith('job-1', recipient, deleted);
    expect(emails.discard).toHaveBeenCalledExactlyOnceWith(atelierNord, emailId);
    expect(emails.discard.mock.invocationCallOrder[0]).toBeGreaterThan(
      sender.send.mock.invocationCallOrder[0] ?? 0,
    );
  });

  it('does nothing once the content is gone', async () => {
    const { useCase, sender } = setup(null);

    await expect(useCase.execute(input)).resolves.toBe('already-handled');
    expect(sender.send).not.toHaveBeenCalled();
  });

  it('keeps the content for a retry, and discards it when the last attempt fails', async () => {
    const retried = setup(deleted, true);
    await expect(retried.useCase.execute(input)).rejects.toThrow('smtp');
    expect(retried.emails.discard).not.toHaveBeenCalled();

    const last = setup(deleted, true);
    await expect(last.useCase.execute({ ...input, lastAttempt: true })).rejects.toThrow('smtp');
    expect(last.emails.discard).toHaveBeenCalledExactlyOnceWith(atelierNord, emailId);
  });
});
