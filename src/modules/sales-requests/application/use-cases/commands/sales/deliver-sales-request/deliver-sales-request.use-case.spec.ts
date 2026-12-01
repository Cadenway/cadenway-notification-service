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
  eventVersion: 1,
  salesRequestId: '019a7005-6f7a-7b8c-9d0e-1f2a3b4c5d60',
  requesterType: 'user',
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

/** An SMTP failure as the Email module reports it, with the SMTP codes and what they prove. */
function smtpFailure(diagnostic: string, acceptance: 'refused' | 'uncertain'): Error {
  return Object.assign(new Error('550 <achats@ateliernord.fr> rejected'), {
    name: 'EmailNotSentError',
    diagnostic,
    acceptance,
  });
}

/** Options of the in-memory delivery. */
interface DeliveryOptions {
  // #region Properties
  /** Makes the write that records an accepted e-mail fail, like a lost database. */
  readonly failSettleSent?: boolean;

  /** Runs before the first `settleUnconfirmed`, as an overlapping attempt would. */
  readonly overlap?: (setStatus: (status: string) => void) => void;
  // #endregion
}

/**
 * An in-memory delivery with the states and the conditional transitions of
 * `sales_request_emails`, recording each transition that changed it.
 */
function deliveryIn(
  initial: 'pending' | 'sending' | 'sent' | 'missing',
  options: DeliveryOptions = {},
): {
  readonly deliveries: SalesRequestDeliveries;
  readonly state: () => string;
  readonly log: string[];
} {
  let status: string = initial;
  let overlap = options.overlap;
  const log: string[] = [];
  /** Moves the delivery when it is in one of the given states. */
  function transition(from: readonly string[], to: string, entry: string): Promise<boolean> {
    if (!from.includes(status)) return Promise.resolve(false);
    status = to;
    log.push(entry);
    return Promise.resolve(true);
  }
  const deliveries: SalesRequestDeliveries = {
    claim: (): Promise<SalesRequestClaim> => {
      if (status === 'pending') {
        status = 'sending';
        log.push('claimed');
        return Promise.resolve({ status: 'claimed', request: atelierNordRequest });
      }
      return Promise.resolve(status === 'sending' ? { status: 'in-doubt' } : { status: 'settled' });
    },
    settleSent: () =>
      options.failSettleSent === true
        ? Promise.reject(new Error('connection terminated'))
        : transition(['sending', 'unconfirmed'], 'sent', 'sent'),
    release: (_deliveryId, failureCode, outcome) =>
      transition(['sending'], outcome, `${outcome} ${failureCode}`),
    settleUnconfirmed: (_deliveryId, failureCode) => {
      overlap?.((next) => (status = next));
      overlap = undefined;
      return transition(['sending'], 'unconfirmed', `unconfirmed ${failureCode}`);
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
    const { deliveries, state } = deliveryIn('pending', { failSettleSent: true });
    const send = vi.fn<SalesRequestMail['send']>().mockResolvedValue(undefined);
    const useCase = new DeliverSalesRequest(deliveries, { send }, 'sales@x.test');

    await expect(useCase.execute(attempt)).rejects.toThrow('connection terminated');
    const retry = await useCase.execute(attempt);

    expect(retry).toEqual({ outcome: 'unconfirmed', failureCode: 'unconfirmed' });
    expect(send).toHaveBeenCalledOnce();
    expect(state()).toBe('unconfirmed');
  });

  it('gives an e-mail the server provably refused back for a retry, with its SMTP codes only', async () => {
    const { deliveries, state, log } = deliveryIn('pending');
    const send = vi
      .fn<SalesRequestMail['send']>()
      .mockRejectedValue(smtpFailure('code EENVELOPE, reply 550, command RCPT', 'refused'));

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

  it('settles the delivery failed when the server refuses the last attempt', async () => {
    const { deliveries, state } = deliveryIn('pending');
    const send = vi
      .fn<SalesRequestMail['send']>()
      .mockRejectedValue(smtpFailure('code ESOCKET, command CONN', 'refused'));

    const output = await new DeliverSalesRequest(deliveries, { send }, 'sales@x.test').execute({
      ...attempt,
      lastAttempt: true,
    });

    expect(output).toEqual({ outcome: 'failed', failureCode: 'code ESOCKET, command CONN' });
    expect(state()).toBe('failed');
  });

  it.each([
    ['a connection closed after DATA', smtpFailure('code ECONNECTION, command CONN', 'uncertain')],
    ['a socket timeout', smtpFailure('code ETIMEDOUT, command CONN', 'uncertain')],
    ['an unknown error', new TypeError('camille.martin@ateliernord.fr')],
  ])('settles the delivery unconfirmed, never to be sent again, after %s', async (_case, error) => {
    const { deliveries, state } = deliveryIn('pending');
    const send = vi.fn<SalesRequestMail['send']>().mockRejectedValue(error);
    const useCase = new DeliverSalesRequest(deliveries, { send }, 'sales@x.test');

    const output = await useCase.execute(attempt);
    const retry = await useCase.execute(attempt);

    expect(output).toMatchObject({ outcome: 'unconfirmed' });
    expect(retry).toEqual({ outcome: 'already-settled' });
    expect(send).toHaveBeenCalledOnce();
    expect(state()).toBe('unconfirmed');
  });

  it('sends a delivery an overlapping attempt gave back while this one settled it unconfirmed', async () => {
    // Attempt A claimed the delivery and expired; attempt B finds it `sending`. Before B's write,
    // A gets its refusal and returns the delivery to `pending`: B's write changes nothing, so B
    // reads the delivery again, claims it and sends it.
    const { deliveries, state, log } = deliveryIn('sending', {
      overlap: (setStatus) => {
        setStatus('pending');
      },
    });
    const send = vi.fn<SalesRequestMail['send']>().mockResolvedValue(undefined);

    const output = await new DeliverSalesRequest(deliveries, { send }, 'sales@x.test').execute(
      attempt,
    );

    expect(output).toEqual({ outcome: 'sent' });
    expect(send).toHaveBeenCalledOnce();
    expect(log).toEqual(['claimed', 'sent']);
    expect(state()).toBe('sent');
  });

  it('completes without sending when an overlapping attempt settled the delivery first', async () => {
    const { deliveries } = deliveryIn('sending', {
      overlap: (setStatus) => {
        setStatus('sent');
      },
    });
    const send = vi.fn<SalesRequestMail['send']>();

    const output = await new DeliverSalesRequest(deliveries, { send }, 'sales@x.test').execute(
      attempt,
    );

    expect(output).toEqual({ outcome: 'already-settled' });
    expect(send).not.toHaveBeenCalled();
  });

  it('reports a refusal a concurrent settlement overtook as already settled', async () => {
    const { deliveries } = deliveryIn('pending');
    const useCase = new DeliverSalesRequest(
      { ...deliveries, release: () => Promise.resolve(false) },
      {
        send: () =>
          Promise.reject(smtpFailure('code EENVELOPE, reply 451, command MAIL', 'refused')),
      },
      'sales@x.test',
    );

    expect(await useCase.execute(attempt)).toEqual({ outcome: 'already-settled' });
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
