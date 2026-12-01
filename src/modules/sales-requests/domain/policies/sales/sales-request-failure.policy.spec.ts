import { describe, expect, it } from 'vitest';

import { salesRequestFailure } from './sales-request-failure.policy.js';

describe('salesRequestFailure', () => {
  it('keeps the SMTP diagnostic of an e-mail the server refused', () => {
    const refusal = Object.assign(new Error('550 <achats@ateliernord.fr> rejected'), {
      name: 'EmailNotSentError',
      diagnostic: 'code EENVELOPE, reply 550, command RCPT',
      acceptance: 'refused',
    });

    expect(salesRequestFailure(refusal)).toEqual({
      code: 'code EENVELOPE, reply 550, command RCPT',
      refused: true,
    });
  });

  it('treats a failure that may have delivered the e-mail as not refused', () => {
    const closed = Object.assign(new Error('Connection closed unexpectedly'), {
      name: 'EmailNotSentError',
      diagnostic: 'code ECONNECTION, command CONN',
      acceptance: 'uncertain',
    });

    expect(salesRequestFailure(closed)).toEqual({
      code: 'code ECONNECTION, command CONN',
      refused: false,
    });
  });

  it('falls back on the error class, never on its message, and does not call it refused', () => {
    expect(salesRequestFailure(new TypeError('camille.martin@ateliernord.fr'))).toEqual({
      code: 'TypeError',
      refused: false,
    });
  });

  it('refuses a diagnostic that could quote an address', () => {
    const quoted = Object.assign(new Error('x'), {
      name: 'Bad<achats@ateliernord.fr>',
      diagnostic: 'RCPT TO:<achats@ateliernord.fr>',
    });

    expect(salesRequestFailure(quoted).code).toBe('unknown');
  });

  it('reads a value that is not an error as an unknown, uncertain failure', () => {
    expect(salesRequestFailure('550 rejected')).toEqual({ code: 'unknown', refused: false });
  });
});
