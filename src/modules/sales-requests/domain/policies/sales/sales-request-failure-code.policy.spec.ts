import { describe, expect, it } from 'vitest';

import { salesRequestFailureCode } from './sales-request-failure-code.policy.js';

describe('salesRequestFailureCode', () => {
  it('keeps the SMTP diagnostic of a refused e-mail', () => {
    const refusal = Object.assign(new Error('550 <achats@ateliernord.fr> rejected'), {
      name: 'EmailNotSentError',
      diagnostic: 'code EENVELOPE, reply 550, command RCPT',
    });

    expect(salesRequestFailureCode(refusal)).toBe('code EENVELOPE, reply 550, command RCPT');
  });

  it('falls back on the error class, never on its message', () => {
    expect(salesRequestFailureCode(new TypeError('camille.martin@ateliernord.fr'))).toBe(
      'TypeError',
    );
  });

  it('refuses a diagnostic that could quote an address', () => {
    const quoted = Object.assign(new Error('x'), {
      name: 'Bad<achats@ateliernord.fr>',
      diagnostic: 'RCPT TO:<achats@ateliernord.fr>',
    });

    expect(salesRequestFailureCode(quoted)).toBe('unknown');
  });

  it('reads a value that is not an error as unknown', () => {
    expect(salesRequestFailureCode('550 rejected')).toBe('unknown');
  });
});
