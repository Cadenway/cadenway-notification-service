import { describe, expect, it, vi } from 'vitest';

import type { SalesRequestClaim } from '../../../../models/sales/sales-request-claim.model.js';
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

/**
 * An in-memory delivery with the states of `sales_request_emails`, recording each transition.
 * `failSettleSent` makes the write that records an accepted e-mail fail, like a lost database.
 */
function deliveryIn(
  initial: 'pending' | 'sending' | 'sent' | 'missing',
  failSettleSent: boolean = false,
): {
  readonly deliveries: SalesRequestDeliveries;
  readonly state: () => string;
  readonly log: string[];
} {
  let status: string = initial;
  const log: string[] = [];
  const deliveries: SalesRequestDeliveries = {
    claim: (): Promise<SalesRequestClaim> => {
      if (status === 'pending') {
        status = 'sending';
        log.push('claimed');
        return Promise.resolve({ status: 'claimed', request: atelierNordRequest });
      }
      return Promise.resolve(status === 'sending' ? { status: 'in-doubt' } : { status: 'settled' });
    },
    settleSent: () => {
      if (failSettleSent) return Promise.reject(new Error('connection terminated'));
      status = 'sent';
      log.push('sent');
      return Promise.resolve();
    },
    release: (_deliveryId, failureCode, outcome) => {
      status = outcome;
      log.push(`${outcome} ${failureCode}`);
      return Promise.resolve();
    },
    settleUnconfirmed: () => {
      status = 'unconfirmed';
      log.push('unconfirmed');
      return Promise.resolve();
    },
  };
  return { deliveries, state: () => status, log };
}

describe('DeliverSalesRequest', () => {
  it('claims the request, sends it to the sales mailbox answering the contact address, then settles it sent', async () => {
    const { deliveries, log } = deliveryIn('pending');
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
    expect(log).toEqual(['claimed', 'sent']);
  });

  it('sends nothing for a delivery already settled or erased', async () => {
    for (const initial of ['sent', 'missing'] as const) {
      const { deliveries } = deliveryIn(initial);
      const send = vi.fn<SalesRequestMail['send']>();

      const output = await new DeliverSalesRequest(deliveries, { send }, 'sales@x.test').execute(
        attempt,
      );

      expect(output).toEqual({ outcome: 'already-settled' });
      expect(send).not.toHaveBeenCalled();
    }
  });

  it('does not send again when SMTP accepted the e-mail but recording it failed', async () => {
    const { deliveries, state } = deliveryIn('pending', true);
    const send = vi.fn<SalesRequestMail['send']>().mockResolvedValue(undefined);
    const useCase = new DeliverSalesRequest(deliveries, { send }, 'sales@x.test');

    await expect(useCase.execute(attempt)).rejects.toThrow('connection terminated');
    const retry = await useCase.execute(attempt);

    expect(retry).toEqual({ outcome: 'unconfirmed' });
    expect(send).toHaveBeenCalledOnce();
    expect(state()).toBe('unconfirmed');
  });

  it('gives a refused e-mail back for a retry with its SMTP codes, without its text', async () => {
    const { deliveries, state, log } = deliveryIn('pending');
    const refusal = Object.assign(new Error('550 <achats@ateliernord.fr> rejected'), {
      name: 'EmailNotSentError',
      diagnostic: 'code EENVELOPE, reply 550, command RCPT',
    });
    const send = vi.fn<SalesRequestMail['send']>().mockRejectedValue(refusal);

    const output = await new DeliverSalesRequest(deliveries, { send }, 'sales@x.test').execute(
      attempt,
    );

    expect(output).toEqual({
      outcome: 'retry',
      failureCode: 'code EENVELOPE, reply 550, command RCPT',
    });
    expect(state()).toBe('pending');
    expect(log.join(' ')).not.toContain('@');
  });

  it('settles the delivery failed when the last attempt is refused', async () => {
    const { deliveries, state } = deliveryIn('pending');
    const send = vi.fn<SalesRequestMail['send']>().mockRejectedValue(new TypeError('timeout'));

    const output = await new DeliverSalesRequest(deliveries, { send }, 'sales@x.test').execute({
      ...attempt,
      lastAttempt: true,
    });

    expect(output).toEqual({ outcome: 'failed', failureCode: 'TypeError' });
    expect(state()).toBe('failed');
  });

  it('does not hand the e-mail to SMTP once the queue gave up on the attempt', async () => {
    const { deliveries, state } = deliveryIn('pending');
    const send = vi.fn<SalesRequestMail['send']>();
    const aborted = new AbortController();
    aborted.abort();

    const output = await new DeliverSalesRequest(deliveries, { send }, 'sales@x.test').execute({
      ...attempt,
      signal: aborted.signal,
    });

    expect(output).toEqual({ outcome: 'retry', failureCode: 'aborted' });
    expect(send).not.toHaveBeenCalled();
    expect(state()).toBe('pending');
  });
});
