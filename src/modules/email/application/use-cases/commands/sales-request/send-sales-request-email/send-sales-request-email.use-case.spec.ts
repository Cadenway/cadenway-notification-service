import { describe, expect, it, vi } from 'vitest';

import type { OutgoingEmail } from '../../../../models/code-email/outgoing-email.model.js';
import type { SendSalesRequestEmailInput } from './send-sales-request-email.input.js';
import { SendSalesRequestEmail } from './send-sales-request-email.use-case.js';

/** The request of Atelier Nord from the contract example, answered at Camille Martin's address. */
const atelierNordRequest: SendSalesRequestEmailInput = {
  deliveryId: '019a7005-6f7a-7b8c-9d0e-1f2a3b4c5d70',
  salesAddress: 'sales@cadenway.localhost',
  replyTo: 'camille.martin@ateliernord.fr',
  organizationId: '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f',
  eventId: '019a7005-6f7a-7b8c-9d0e-1f2a3b4c5d61',
  eventVersion: 1,
  salesRequestId: '019a7005-6f7a-7b8c-9d0e-1f2a3b4c5d60',
  requesterType: 'user',
  requesterId: '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b30',
  submittedAt: new Date('2026-11-24T10:15:00Z'),
  plan: 'enterprise',
  currentPlan: 'team',
  seatQuantity: 25,
  seatsInUse: 18,
  teamSize: null,
  message: null,
  contactEmail: null,
  requesterEmail: 'camille.martin@ateliernord.fr',
};

describe('SendSalesRequestEmail', () => {
  it('sends the rendered request to the sales mailbox with a stable Message-ID and Reply-To', async () => {
    const renderSalesRequest = vi.fn().mockReturnValue({ subject: 's', html: 'h', text: 't' });
    const sent: OutgoingEmail[] = [];
    const useCase = new SendSalesRequestEmail(
      { renderSalesRequest },
      { send: (email) => Promise.resolve(void sent.push(email)) },
    );

    await useCase.execute(atelierNordRequest);

    expect(renderSalesRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: atelierNordRequest.organizationId,
        eventId: atelierNordRequest.eventId,
        plan: 'enterprise',
        seatQuantity: 25,
        requesterEmail: 'camille.martin@ateliernord.fr',
        replyTo: 'camille.martin@ateliernord.fr',
      }),
    );
    expect(sent).toEqual([
      {
        subject: 's',
        html: 'h',
        text: 't',
        id: `sales-${atelierNordRequest.deliveryId}`,
        to: { address: 'sales@cadenway.localhost', name: '' },
        replyTo: 'camille.martin@ateliernord.fr',
        unsubscribe: false,
      },
    ]);
  });

  it('sets no Reply-To when the request carries no address to answer', async () => {
    const sent: OutgoingEmail[] = [];
    const useCase = new SendSalesRequestEmail(
      { renderSalesRequest: () => ({ subject: 's', html: 'h', text: 't' }) },
      { send: (email) => Promise.resolve(void sent.push(email)) },
    );

    await useCase.execute({ ...atelierNordRequest, replyTo: null });

    expect(sent[0]).not.toHaveProperty('replyTo');
  });
});
