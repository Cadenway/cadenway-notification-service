import { describe, expect, it } from 'vitest';

import type { SalesRequest } from '../../../../models/sales/sales-request.model.js';
import type { SalesRequestStore } from '../../../../ports/outbound/transactions/sales/sales-request-store.port.js';
import type { SalesRequestUnitOfWork } from '../../../../ports/outbound/transactions/sales/sales-request-unit-of-work.port.js';
import { RecordSalesRequest } from './record-sales-request.use-case.js';

/** The request of Atelier Nord from the contract example. */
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
  teamSize: null,
  message: null,
  contactEmail: null,
  requesterEmail: 'camille.martin@ateliernord.fr',
};

/** An in-memory unit of work that records events once and the jobs it enqueued. */
function inMemoryUnitOfWork(): {
  readonly unitOfWork: SalesRequestUnitOfWork;
  readonly recorded: SalesRequest[];
  readonly enqueued: string[];
} {
  const recorded: SalesRequest[] = [];
  const enqueued: string[] = [];
  const store: SalesRequestStore = {
    record: (request) => {
      if (recorded.some((existing) => existing.eventId === request.eventId)) {
        return Promise.resolve(null);
      }
      recorded.push(request);
      return Promise.resolve(`delivery-${String(recorded.length)}`);
    },
    enqueueDelivery: (deliveryId) => Promise.resolve(void enqueued.push(deliveryId)),
  };
  return { unitOfWork: { run: (work) => work(store) }, recorded, enqueued };
}

describe('RecordSalesRequest', () => {
  it('records a new request and enqueues its single e-mail job', async () => {
    const { unitOfWork, recorded, enqueued } = inMemoryUnitOfWork();

    const output = await new RecordSalesRequest(unitOfWork).execute({
      request: atelierNordRequest,
    });

    expect(output).toEqual({ outcome: 'queued', deliveryId: 'delivery-1' });
    expect(recorded).toEqual([atelierNordRequest]);
    expect(enqueued).toEqual(['delivery-1']);
  });

  it('records and enqueues nothing for an event delivered again', async () => {
    const { unitOfWork, enqueued } = inMemoryUnitOfWork();
    const useCase = new RecordSalesRequest(unitOfWork);
    await useCase.execute({ request: atelierNordRequest });

    const output = await useCase.execute({ request: atelierNordRequest });

    expect(output).toEqual({ outcome: 'duplicate' });
    expect(enqueued).toEqual(['delivery-1']);
  });
});
