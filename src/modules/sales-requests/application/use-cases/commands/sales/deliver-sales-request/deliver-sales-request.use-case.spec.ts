import { describe, expect, it, vi } from 'vitest';

import type { SalesRequest } from '../../../../models/sales/sales-request.model.js';
import type { SalesRequestMail } from '../../../../ports/outbound/mail/sales/sales-request-mail.port.js';
import type { SalesRequestDeliveries } from '../../../../ports/outbound/persistence/sales/sales-request-deliveries.port.js';
import type { DeliverSalesRequestInput } from './deliver-sales-request.input.js';
import { DeliverSalesRequest } from './deliver-sales-request.use-case.js';

/** The request of Atelier Nord from the contract example, with a contact address. */
const atelierNordRequest: SalesRequest = {
  eventId: '019a7005-6f7a-7b8c-9d0e-1f2a3b4c5d61',
  salesRequestId: '019a7005-6f7a-7b8c-9d0e-1f2a3b4c5d60',
  requesterId: '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b30',
  submittedAt: new Date('2026-11-24T10:15:00Z'),
  plan: 'enterprise',
  currentPlan: 'team',
  seatQuantity: 25,
  seatsInUse: 18,
  teamSize: 40,
  message: 'Can we talk about Sprint 14?',
  contactEmail: 'achats@ateliernord.fr',
  requesterEmail: 'camille.martin@ateliernord.fr',
};

const attempt: DeliverSalesRequestInput = {
  deliveryId: '019a7005-6f7a-7b8c-9d0e-1f2a3b4c5d70',
  organizationId: '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f',
  lastAttempt: false,
  signal: new AbortController().signal,
};

/** Deliveries holding one pending request, recording each settlement. */
function deliveriesOf(request: SalesRequest | null): {
  readonly deliveries: SalesRequestDeliveries;
  readonly settled: string[];
} {
  const settled: string[] = [];
  return {
    deliveries: {
      loadPending: () => Promise.resolve(request),
      settlePending: (_deliveryId, outcome) => Promise.resolve(void settled.push(outcome)),
    },
    settled,
  };
}

describe('DeliverSalesRequest', () => {
  it('sends the request to the sales mailbox, answering the contact address, then settles it sent', async () => {
    const { deliveries, settled } = deliveriesOf(atelierNordRequest);
    const send = vi.fn<SalesRequestMail['send']>().mockResolvedValue(undefined);

    const output = await new DeliverSalesRequest(
      deliveries,
      { send },
      'sales@cadenway.localhost',
    ).execute(attempt);

    expect(output).toEqual({ outcome: 'sent' });
    expect(send).toHaveBeenCalledWith({
      deliveryId: attempt.deliveryId,
      organizationId: attempt.organizationId,
      salesAddress: 'sales@cadenway.localhost',
      replyTo: 'achats@ateliernord.fr',
      request: atelierNordRequest,
    });
    expect(settled).toEqual(['sent']);
  });

  it('sends nothing for a delivery already settled or erased', async () => {
    const { deliveries, settled } = deliveriesOf(null);
    const send = vi.fn<SalesRequestMail['send']>();

    const output = await new DeliverSalesRequest(deliveries, { send }, 'sales@x.test').execute(
      attempt,
    );

    expect(output).toEqual({ outcome: 'already-settled' });
    expect(send).not.toHaveBeenCalled();
    expect(settled).toEqual([]);
  });

  it('fails a refused attempt with a fixed message and keeps the delivery pending for a retry', async () => {
    const { deliveries, settled } = deliveriesOf(atelierNordRequest);
    const send = vi
      .fn<SalesRequestMail['send']>()
      .mockRejectedValue(new Error('550 <achats@ateliernord.fr> rejected'));

    await expect(
      new DeliverSalesRequest(deliveries, { send }, 'sales@x.test').execute(attempt),
    ).rejects.toThrow(/^Sales request delivery failed\.$/u);
    expect(settled).toEqual([]);
  });

  it('settles the delivery failed when the last attempt fails', async () => {
    const { deliveries, settled } = deliveriesOf(atelierNordRequest);
    const send = vi.fn<SalesRequestMail['send']>().mockRejectedValue(new Error('timeout'));

    await expect(
      new DeliverSalesRequest(deliveries, { send }, 'sales@x.test').execute({
        ...attempt,
        lastAttempt: true,
      }),
    ).rejects.toThrow('Sales request delivery failed.');
    expect(settled).toEqual(['failed']);
  });

  it('does not hand the e-mail to SMTP once the queue gave up on the attempt', async () => {
    const { deliveries } = deliveriesOf(atelierNordRequest);
    const send = vi.fn<SalesRequestMail['send']>();
    const aborted = new AbortController();
    aborted.abort();

    await expect(
      new DeliverSalesRequest(deliveries, { send }, 'sales@x.test').execute({
        ...attempt,
        signal: aborted.signal,
      }),
    ).rejects.toThrow('Sales request delivery failed.');
    expect(send).not.toHaveBeenCalled();
  });
});
