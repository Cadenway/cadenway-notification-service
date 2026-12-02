import { InternalTokenSigner } from '@cadenway/nest-common';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { notificationIdentityTestKey } from '../../../../../../../tests/support/notification-identity-test-config.js';
import { createOrganizationDeletionStatesReader } from './organization-deletion-states.adapter.js';

/** Atelier Nord and the organizations of the contract example of the lookup. */
const atelierNord = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f';
const studioPivot = '019a5f40-2b6d-7e1a-8c3f-5d7e9a1b3c50';
const pendingOrganization = '019a5f41-3c7e-7f2b-9d4a-6e8f0a2b4c61';
const unknownOrganization = '019a5f42-4d8f-7a3c-8e5b-7f9a1b3c5d72';
const deletionId = '019a7b20-3c4d-7e5f-8a6b-7c8d9e0f1a22';
const headers = { 'Cache-Control': 'private, no-store' };
const signal = new AbortController().signal;

describe('Organization deletion states reader', () => {
  let signer: InternalTokenSigner;
  beforeAll(async () => {
    signer = await InternalTokenSigner.create({
      issuer: 'notification-service',
      privateJwk: notificationIdentityTestKey(),
    });
  });

  function reader(...responses: readonly Response[]) {
    const transport = vi.fn<typeof fetch>();
    for (const response of responses) transport.mockResolvedValueOnce(response);
    return {
      transport,
      reader: createOrganizationDeletionStatesReader({
        baseUrl: 'http://organization.test',
        signer,
        fetch: transport,
      }),
    };
  }

  it('reads a page of the pending deletions as the system actor, with its cursor', async () => {
    const { reader: states, transport } = reader(
      Response.json(
        {
          items: [
            {
              organizationId: atelierNord.toUpperCase(),
              deletionSequence: 1,
              deletionId,
              deleteAt: '2027-01-01T10:00:00Z',
            },
          ],
          nextCursor: 'next-page',
        },
        { headers },
      ),
    );

    await expect(states.readPendingPage('this-page', signal)).resolves.toEqual({
      kind: 'page',
      items: [
        {
          organizationId: atelierNord,
          deletionSequence: 1,
          deletionId,
          deleteAt: Date.parse('2027-01-01T10:00:00Z'),
        },
      ],
      nextCursor: 'next-page',
    });
    const [url, init] = transport.mock.calls[0] ?? [];
    if (!(url instanceof URL)) throw new Error('Expected an organization URL.');
    expect(url.pathname).toBe('/internal/v1/pending-organization-deletions');
    expect(Object.fromEntries(url.searchParams)).toEqual({ limit: '100', cursor: 'this-page' });
    expect(init).toMatchObject({ method: 'GET' });
  });

  it('maps each answer of the lookup and the unknown ids', async () => {
    const { reader: states, transport } = reader(
      Response.json(
        {
          items: [
            {
              organizationId: atelierNord,
              status: 'active',
              deletionSequence: 2,
              pendingDeletion: null,
            },
            {
              organizationId: studioPivot,
              status: 'deleted',
              deletionSequence: null,
              pendingDeletion: null,
            },
            {
              organizationId: pendingOrganization,
              status: 'pending-deletion',
              deletionSequence: 3,
              pendingDeletion: { deletionId, deleteAt: '2027-01-04T09:00:00Z' },
            },
          ],
          unknown: [unknownOrganization],
        },
        { headers },
      ),
    );

    await expect(
      states.lookup([atelierNord, studioPivot, pendingOrganization, unknownOrganization], signal),
    ).resolves.toEqual({
      items: [
        { organizationId: atelierNord, status: 'active', deletionSequence: 2 },
        { organizationId: studioPivot, status: 'deleted', deletionSequence: null },
        {
          organizationId: pendingOrganization,
          status: 'pending-deletion',
          deletionSequence: 3,
          deletionId,
          deleteAt: Date.parse('2027-01-04T09:00:00Z'),
        },
      ],
      unknown: [unknownOrganization],
    });
    expect(transport.mock.calls[0]?.[1]).toMatchObject({
      method: 'POST',
      body: JSON.stringify({
        organizationIds: [atelierNord, studioPivot, pendingOrganization, unknownOrganization],
      }),
    });
  });

  it('fails a lookup that does not answer every requested id exactly once', async () => {
    const { reader: states } = reader(
      Response.json({ items: [], unknown: [] }, { headers }),
      Response.json({ items: [], unknown: [atelierNord, atelierNord] }, { headers }),
    );
    await expect(states.lookup([atelierNord], signal)).rejects.toThrow();
    await expect(states.lookup([atelierNord], signal)).rejects.toThrow();
  });

  it('fails a lookup of more than 100 organizations without calling organization-service', async () => {
    const { reader: states, transport } = reader();
    const many = Array.from(
      { length: 101 },
      (_, index) => `019a5f3c-8d2e-7c4a-9b1f-${String(index).padStart(12, '0')}`,
    );
    await expect(states.lookup(many, signal)).rejects.toThrow();
    expect(transport).not.toHaveBeenCalled();
  });

  it('fails on an unavailable route, a refusal or a response without the required cache policy', async () => {
    const problem = (status: number, code: string) =>
      new Response(JSON.stringify({ type: 'about:blank', title: 'Error', status, code }), {
        status,
        headers: { ...headers, 'Content-Type': 'application/problem+json' },
      });
    const unavailable = reader(problem(503, 'service.unavailable')).reader;
    await expect(unavailable.lookup([atelierNord], signal)).rejects.toThrow(
      'Organization could not supply the organization deletion states.',
    );
    const notServed = reader(problem(404, 'route.not-found')).reader;
    await expect(notServed.lookup([atelierNord], signal)).rejects.toThrow();
    const refused = reader(problem(400, 'request.invalid'), problem(400, 'request.invalid')).reader;
    await expect(refused.readPendingPage('expired', signal)).resolves.toEqual({
      kind: 'cursor-rejected',
    });
    await expect(refused.readPendingPage(null, signal)).rejects.toThrow();
    const uncached = reader(Response.json({ items: [], nextCursor: null })).reader;
    await expect(uncached.readPendingPage(null, signal)).rejects.toThrow();
  });
});
