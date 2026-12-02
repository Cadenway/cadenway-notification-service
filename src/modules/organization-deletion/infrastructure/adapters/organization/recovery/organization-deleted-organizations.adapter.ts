import {
  ListDeletedOrganizationsInternalQueryParams,
  ListDeletedOrganizationsInternalResponse,
} from '@cadenway/contracts/validators/internal/organization-service';
import { InternalHttpClient, ProblemException } from '@cadenway/nest-common';
import type { InternalHttpClientOptions } from '@cadenway/nest-common';

import { readBoundedJson } from '../../../../../../infrastructure/http/read-bounded-json.js';
import type { DeletedOrganizationsReader } from '../../../../application/ports/outbound/organization/recovery/deleted-organizations-reader.port.js';

/** Largest page the contract allows. */
const PAGE_SIZE = 100;

/** Deadline of one page. */
const TIMEOUT_MS = 5_000;

/** Largest body of a page of 100 tombstones, with a wide margin. */
const MAX_BODY_BYTES = 65_536;

/** Route of `listDeletedOrganizationsInternal`. */
const ROUTE = '/internal/v1/deleted-organizations';

/**
 * Reads the tombstone export of organization-service with an internal token of the system actor
 * `notification-service` and no organization, as the operation requires. Every answer must be
 * `private, no-store`. A cursor it refuses (`400 request.invalid`) is reported as such, so the
 * caller starts again from the first page; another refusal, a malformed page or an unavailable
 * service fails the job, which retries, with a fixed message that quotes nothing of the answer.
 */
export function createOrganizationDeletedOrganizations({
  baseUrl,
  signer,
  fetch: transport = globalThis.fetch,
}: Pick<InternalHttpClientOptions, 'baseUrl' | 'signer' | 'fetch'>): DeletedOrganizationsReader {
  const unavailable = (): Error =>
    new Error('Organization could not supply the deleted organizations.');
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

  return {
    async readPage(cursor, signal) {
      const query = ListDeletedOrganizationsInternalQueryParams.safeParse({
        limit: PAGE_SIZE,
        ...(cursor === null ? {} : { cursor }),
      });
      if (!query.success) {
        if (cursor !== null) return { kind: 'cursor-rejected' };
        throw unavailable();
      }
      const params = new URLSearchParams({ limit: String(query.data.limit) });
      if (query.data.cursor !== undefined) params.set('cursor', query.data.cursor);
      const deadline = AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]);
      let body: unknown;
      try {
        const response = await client.fetch(`${ROUTE}?${params}`, {
          method: 'GET',
          cache: 'no-store',
          claims: { actor: { type: 'system', id: 'notification-service' }, organizationId: null },
          idempotent: true,
          signal: deadline,
        });
        if (response.status !== 200) {
          void response.body?.cancel().catch(() => undefined);
          throw unavailable();
        }
        body = await readBoundedJson(response, deadline, MAX_BODY_BYTES);
      } catch (error: unknown) {
        if (
          cursor !== null &&
          error instanceof ProblemException &&
          error.problem.status === 400 &&
          error.problem.code === 'request.invalid'
        ) {
          return { kind: 'cursor-rejected' };
        }
        throw unavailable();
      }
      const page = ListDeletedOrganizationsInternalResponse.strict().safeParse(body);
      if (!page.success) throw unavailable();
      return {
        kind: 'page',
        items: page.data.items.map((item) => ({
          organizationId: item.organizationId.toLowerCase(),
          deletedAt: Date.parse(item.deletedAt),
          ownerUserId: item.ownerUserId.toLowerCase(),
          organizationName: item.organization.name,
        })),
        nextCursor: page.data.nextCursor,
      };
    },
  };
}
