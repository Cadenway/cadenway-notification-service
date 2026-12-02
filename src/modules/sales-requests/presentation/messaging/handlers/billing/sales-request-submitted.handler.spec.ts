import { eventSchemas } from '@cadenway/contracts/events/billing-service';
import type { SalesRequestSubmittedV1 } from '@cadenway/contracts/events/billing-service';
import type { EventConsumers } from '@cadenway/nest-messaging';
import { Logger } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import type { RecordSalesRequest } from '../../../../application/use-cases/commands/sales/record-sales-request/record-sales-request.use-case.js';
import { SalesRequestSubmittedHandler } from './sales-request-submitted.handler.js';

/** The contract example: the owner of Atelier Nord asks about the Enterprise plan in one click. */
const atelierNordRequest: SalesRequestSubmittedV1 = eventSchemas[
  'sales-request.submitted.v1'
].parse({
  id: '019a7005-6f7a-7b8c-9d0e-1f2a3b4c5d61',
  occurredAt: '2026-11-24T10:15:00Z',
  organizationId: '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f',
  actor: { type: 'user', id: '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b30' },
  version: 1,
  salesRequestId: '019a7005-6f7a-7b8c-9d0e-1f2a3b4c5d60',
  plan: 'enterprise',
  currentPlan: 'team',
  seatQuantity: 25,
  seatsInUse: 18,
  teamSize: null,
  message: null,
  contactEmail: null,
  requesterEmail: 'camille.martin@ateliernord.fr',
});

/** Organization status of an organization that is not being deleted. */
const active = { execute: () => Promise.resolve('active' as const) };

describe('SalesRequestSubmittedHandler', () => {
  beforeAll(() => {
    // The handler logs each outcome; the console of the test run stays quiet.
    Logger.overrideLogger(false);
  });

  afterAll(() => {
    Logger.overrideLogger(['log', 'error', 'warn', 'debug', 'verbose', 'fatal']);
  });

  it('subscribes its durable consumer to the restricted event with the contract schemas', async () => {
    const subscribe = vi.fn<EventConsumers['subscribe']>().mockResolvedValue(undefined);
    const handler = new SalesRequestSubmittedHandler({ subscribe }, { execute: vi.fn() }, active);

    await handler.onApplicationBootstrap();

    expect(subscribe).toHaveBeenCalledWith(
      expect.objectContaining({
        handler: 'email-sales-request',
        event: 'sales-request.submitted.v1',
        schemas: eventSchemas,
        deliverPolicy: 'all',
      }),
    );
  });

  it('records every member of the event, the actor as requester', async () => {
    const execute = vi
      .fn<RecordSalesRequest['execute']>()
      .mockResolvedValue({ outcome: 'queued', deliveryId: '019a7005-6f7a-7b8c-9d0e-1f2a3b4c5d70' });
    const handler = new SalesRequestSubmittedHandler({ subscribe: vi.fn() }, { execute }, active);

    await handler.handle(atelierNordRequest);

    expect(execute).toHaveBeenCalledWith({
      request: {
        eventId: atelierNordRequest.id,
        eventVersion: 1,
        salesRequestId: atelierNordRequest.salesRequestId,
        requesterType: 'user',
        requesterId: atelierNordRequest.actor.id,
        submittedAt: new Date('2026-11-24T10:15:00Z'),
        plan: 'enterprise',
        currentPlan: 'team',
        seatQuantity: 25,
        seatsInUse: 18,
        teamSize: null,
        message: null,
        contactEmail: null,
        requesterEmail: 'camille.martin@ateliernord.fr',
      },
    });
  });

  it('accepts an event already recorded without failing the delivery', async () => {
    const execute = vi
      .fn<RecordSalesRequest['execute']>()
      .mockResolvedValue({ outcome: 'duplicate' });
    const handler = new SalesRequestSubmittedHandler({ subscribe: vi.fn() }, { execute }, active);

    await expect(handler.handle(atelierNordRequest)).resolves.toBeUndefined();
  });

  it('drops a request of an organization deleted for good', async () => {
    const execute = vi.fn<RecordSalesRequest['execute']>();
    const handler = new SalesRequestSubmittedHandler(
      { subscribe: vi.fn() },
      { execute },
      { execute: () => Promise.resolve('deleted') },
    );

    await handler.handle(atelierNordRequest);

    expect(execute).not.toHaveBeenCalled();
  });

  it('refuses, through the contract schema, a payload with an unknown member', () => {
    expect(
      eventSchemas['sales-request.submitted.v1'].safeParse({
        ...atelierNordRequest,
        crmId: 'not-in-the-contract',
      }).success,
    ).toBe(false);
  });
});
