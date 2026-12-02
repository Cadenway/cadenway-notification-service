import {
  GetOrganizationDeletionStatesInternalBody,
  GetOrganizationDeletionStatesInternalResponse,
  ListPendingOrganizationDeletionsInternalQueryParams,
  ListPendingOrganizationDeletionsInternalResponse,
} from '@cadenway/contracts/validators/internal/organization-service';
import { InternalHttpClient, ProblemException } from '@cadenway/nest-common';
import type { InternalHttpClientOptions } from '@cadenway/nest-common';

import { readBoundedJson } from '../../../../../../infrastructure/http/read-bounded-json.js';
import type { OrganizationDeletionStateAnswer } from '../../../../application/models/recovery/organization-deletion-state-answer.model.js';
import type { OrganizationDeletionStatesReader } from '../../../../application/ports/outbound/organization/recovery/organization-deletion-states-reader.port.js';

/** Largest page and lookup the contract allows. */
const BATCH_SIZE = 100;

/** Deadline of one call. */
const TIMEOUT_MS = 5_000;

/** Largest body of a page or a lookup of 100 organizations, with a wide margin. */
const MAX_BODY_BYTES = 65_536;

/** Route of `listPendingOrganizationDeletionsInternal`. */
const PENDING_ROUTE = '/internal/v1/pending-organization-deletions';

/** Route of `getOrganizationDeletionStatesInternal`. */
const LOOKUP_ROUTE = '/internal/v1/organization-deletion-states/lookup';

/**
 * Reads the pending deletions and the deletion states of organization-service with an internal
 * token of the system actor `notification-service` and no organization, as both operations
 * require, the same way as the tombstone export. Every answer must be `private, no-store` and
 * match the contract; a lookup must answer each requested id exactly once. A cursor it refuses
 * (`400 request.invalid`) is reported as such; anything else (`404` of a release that does not
 * serve the route yet, `503`, a timeout) fails with a fixed message that quotes nothing of the
 * answer, and the caller keeps its stops.
 */
export function createOrganizationDeletionStatesReader({
  baseUrl,
  signer,
  fetch: transport = globalThis.fetch,
}: Pick<
  InternalHttpClientOptions,
  'baseUrl' | 'signer' | 'fetch'
>): OrganizationDeletionStatesReader {
  const unavailable = (): Error =>
    new Error('Organization could not supply the organization deletion states.');
  const client = new InternalHttpClient({
    service: 'organization-service',
    baseUrl,
    signer,
    callTimeoutMs: TIMEOUT_MS,
    fetch: async (input, init) => {
      const response = await transport(input, init);
      const cache = response.headers.get('Cache-Control')?.trim().toLowerCase();
      const mediaType = response.headers
        .get('Content-Type')
        ?.split(';', 1)[0]
        ?.trim()
        .toLowerCase();
      if (
        cache !== 'private, no-store' ||
        (response.status === 200 && mediaType !== 'application/json')
      ) {
        void response.body?.cancel().catch(() => undefined);
        throw unavailable();
      }
      return response;
    },
  });

  /**
   * Calls one route as the system actor and returns its bounded JSON body, 200 only, or
   * `cursor-rejected` for a `400 request.invalid` when `cursorSent`.
   */
  async function call(
    path: string,
    init: { readonly method: 'GET' } | { readonly method: 'POST'; readonly body: string },
    signal: AbortSignal,
    cursorSent = false,
  ): Promise<{ readonly body: unknown } | 'cursor-rejected'> {
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]);
    try {
      const response = await client.fetch(path, {
        ...init,
        ...(init.method === 'POST' ? { headers: { 'Content-Type': 'application/json' } } : {}),
        cache: 'no-store',
        claims: { actor: { type: 'system', id: 'notification-service' }, organizationId: null },
        idempotent: true,
        signal: deadline,
      });
      if (response.status !== 200) {
        void response.body?.cancel().catch(() => undefined);
        throw unavailable();
      }
      return { body: await readBoundedJson(response, deadline, MAX_BODY_BYTES) };
    } catch (error: unknown) {
      if (
        cursorSent &&
        error instanceof ProblemException &&
        error.problem.status === 400 &&
        error.problem.code === 'request.invalid'
      ) {
        return 'cursor-rejected';
      }
      throw unavailable();
    }
  }

  return {
    async readPendingPage(cursor, signal) {
      const query = ListPendingOrganizationDeletionsInternalQueryParams.safeParse({
        limit: BATCH_SIZE,
        ...(cursor === null ? {} : { cursor }),
      });
      if (!query.success) {
        if (cursor !== null) return { kind: 'cursor-rejected' };
        throw unavailable();
      }
      const params = new URLSearchParams({ limit: String(query.data.limit) });
      if (query.data.cursor !== undefined) params.set('cursor', query.data.cursor);
      const answer = await call(
        `${PENDING_ROUTE}?${params}`,
        { method: 'GET' },
        signal,
        cursor !== null,
      );
      if (answer === 'cursor-rejected') return { kind: 'cursor-rejected' };
      const page = ListPendingOrganizationDeletionsInternalResponse.strict().safeParse(answer.body);
      if (!page.success) throw unavailable();
      return {
        kind: 'page',
        items: page.data.items.map((item) => ({
          organizationId: item.organizationId.toLowerCase(),
          deletionSequence: item.deletionSequence,
          deletionId: item.deletionId.toLowerCase(),
          deleteAt: Date.parse(item.deleteAt),
        })),
        nextCursor: page.data.nextCursor,
      };
    },

    async lookup(organizationIds, signal) {
      const body = GetOrganizationDeletionStatesInternalBody.safeParse({
        organizationIds: [...organizationIds],
      });
      if (!body.success || body.data.organizationIds.length > BATCH_SIZE) throw unavailable();
      const answer = await call(
        LOOKUP_ROUTE,
        { method: 'POST', body: JSON.stringify(body.data) },
        signal,
      );
      if (answer === 'cursor-rejected') throw unavailable();
      const result = GetOrganizationDeletionStatesInternalResponse.strict().safeParse(answer.body);
      if (!result.success) throw unavailable();
      const requested = new Set(body.data.organizationIds.map((id) => id.toLowerCase()));
      const items = result.data.items.map((item): OrganizationDeletionStateAnswer => {
        const organizationId = item.organizationId.toLowerCase();
        switch (item.status) {
          case 'active':
            return { organizationId, status: 'active', deletionSequence: item.deletionSequence };
          case 'pending-deletion':
            return {
              organizationId,
              status: 'pending-deletion',
              deletionSequence: item.deletionSequence,
              deletionId: item.pendingDeletion.deletionId.toLowerCase(),
              deleteAt: Date.parse(item.pendingDeletion.deleteAt),
            };
          case 'deleted':
            return { organizationId, status: 'deleted', deletionSequence: item.deletionSequence };
        }
      });
      const unknown = result.data.unknown.map((id) => id.toLowerCase());
      const answered = [...items.map(({ organizationId }) => organizationId), ...unknown];
      if (
        answered.length !== requested.size ||
        new Set(answered).size !== requested.size ||
        answered.some((id) => !requested.has(id))
      ) {
        throw unavailable();
      }
      return { items, unknown };
    },
  };
}
