import { describe, expect, it } from 'vitest';

import { salesRequestReplyAddress } from './sales-request-reply.policy.js';

describe('salesRequestReplyAddress', () => {
  it('answers the address the requester gave', () => {
    expect(salesRequestReplyAddress('achats@ateliernord.fr', 'camille.martin@ateliernord.fr')).toBe(
      'achats@ateliernord.fr',
    );
  });

  it('answers the verified account address when the requester gave none', () => {
    expect(salesRequestReplyAddress(null, 'camille.martin@ateliernord.fr')).toBe(
      'camille.martin@ateliernord.fr',
    );
  });

  it('answers nobody when the request carries neither address', () => {
    expect(salesRequestReplyAddress(null, null)).toBeNull();
  });
});
