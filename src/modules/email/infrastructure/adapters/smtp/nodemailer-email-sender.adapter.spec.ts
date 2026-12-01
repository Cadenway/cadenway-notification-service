import { createTransport } from 'nodemailer';
import { describe, expect, it, vi } from 'vitest';

import { EmailNotSentError, NodemailerEmailSender } from './nodemailer-email-sender.adapter.js';

vi.mock('nodemailer', () => ({ createTransport: vi.fn() }));

describe('SMTP transport security', () => {
  it.each([
    { port: 465, allowInsecureLocal: false, secure: true, requireTLS: false },
    { port: 587, allowInsecureLocal: false, secure: false, requireTLS: true },
    { port: 1025, allowInsecureLocal: true, secure: false, requireTLS: false },
  ])('configures TLS for port $port and the validated development exception', (mode) => {
    new NodemailerEmailSender({
      host: mode.allowInsecureLocal ? 'mailpit' : 'smtp.example.test',
      port: mode.port,
      allowInsecureLocal: mode.allowInsecureLocal,
      user: undefined,
      password: undefined,
      from: 'sender@example.test',
      webAppUrl: 'https://app.example.test',
    });

    expect(createTransport).toHaveBeenLastCalledWith(
      expect.objectContaining({
        secure: mode.secure,
        requireTLS: mode.requireTLS,
        tls: { rejectUnauthorized: true },
      }),
    );
  });
});

describe('Reply-To', () => {
  /** Builds a sender over a transport that records the messages it is handed. */
  function senderWithTransport(): {
    readonly sender: NodemailerEmailSender;
    readonly sendMail: ReturnType<typeof vi.fn>;
  } {
    const sendMail = vi.fn().mockResolvedValue({});
    vi.mocked(createTransport).mockReturnValue({ sendMail, close: vi.fn() } as never);
    const sender = new NodemailerEmailSender({
      host: 'smtp.example.test',
      port: 587,
      allowInsecureLocal: false,
      user: undefined,
      password: undefined,
      from: 'no-reply@cadenway.localhost',
      webAppUrl: 'https://app.example.test',
    });
    return { sender, sendMail };
  }

  const email = {
    id: 'sales-019a7005-6f7a-7b8c-9d0e-1f2a3b4c5d61',
    to: { address: 'sales@cadenway.localhost', name: '' },
    subject: 'Enterprise plan request',
    html: '<p>Request</p>',
    text: 'Request',
    unsubscribe: false,
  } as const;

  it('answers to the address the e-mail names', async () => {
    const { sender, sendMail } = senderWithTransport();

    await sender.send({ ...email, replyTo: 'camille.martin@ateliernord.fr' });

    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        replyTo: { name: '', address: 'camille.martin@ateliernord.fr' },
        messageId: '<sales-019a7005-6f7a-7b8c-9d0e-1f2a3b4c5d61@cadenway.localhost>',
      }),
    );
  });

  it('sets no Reply-To on an e-mail that expects no answer', async () => {
    const { sender, sendMail } = senderWithTransport();

    await sender.send(email);

    expect(sendMail.mock.calls[0]?.[0]).not.toHaveProperty('replyTo');
  });
});

describe('EmailNotSentError', () => {
  it('keeps the codes of an SMTP refusal and drops its message, which quotes the recipient', () => {
    const refusal: Error = Object.assign(
      new Error(
        "Can't send mail - all recipients were rejected: 550 5.1.1 <camille.martin@ateliernord.fr>: Recipient address rejected",
      ),
      { code: 'EENVELOPE', responseCode: 550, command: 'RCPT TO:<camille.martin@ateliernord.fr>' },
    );

    const error: EmailNotSentError = new EmailNotSentError(refusal);

    expect(error.name).toBe('EmailNotSentError');
    expect(error.message).toBe(
      'The SMTP server did not accept the e-mail (code EENVELOPE, reply 550, command RCPT).',
    );
    expect(error.message).not.toContain('camille.martin');
    expect(error.diagnostic).toBe('code EENVELOPE, reply 550, command RCPT');
    expect(error.cause).toBeUndefined();
  });

  /** A nodemailer error with the given properties. */
  function smtpError(properties: Readonly<Record<string, unknown>>): Error {
    return Object.assign(new Error('smtp failure'), properties);
  }

  it.each([
    ['a 5xx reply to RCPT TO', { code: 'EENVELOPE', responseCode: 550, command: 'RCPT TO' }],
    ['a 4xx reply to MAIL FROM', { code: 'EENVELOPE', responseCode: 451, command: 'MAIL FROM' }],
    ['a 5xx reply to the end of DATA', { code: 'EMESSAGE', responseCode: 554, command: 'DATA' }],
    ['a refused connection', { code: 'ESOCKET', originalCode: 'ECONNREFUSED', command: 'CONN' }],
    ['a host name that does not resolve', { code: 'EDNS', command: 'CONN' }],
    ['a TLS failure', { code: 'ETLS', command: 'STARTTLS' }],
    ['a refused login', { code: 'EAUTH', responseCode: 535, command: 'AUTH PLAIN' }],
  ])('proves the server did not take the e-mail after %s', (_case, properties) => {
    expect(new EmailNotSentError(smtpError(properties)).acceptance).toBe('refused');
  });

  it.each([
    ['a socket timeout', { code: 'ETIMEDOUT', command: 'CONN' }],
    ['a connection closed during the transaction', { code: 'ECONNECTION', command: 'CONN' }],
    ['a reset connection', { code: 'ESOCKET', originalCode: 'ECONNRESET', command: 'CONN' }],
    ['an unexpected response', { code: 'EPROTOCOL', command: 'CONN' }],
    ['an undescribed error', {}],
  ])('leaves the acceptance uncertain after %s', (_case, properties) => {
    expect(new EmailNotSentError(smtpError(properties)).acceptance).toBe('uncertain');
  });

  it('describes an error without codes in general terms', () => {
    expect(new EmailNotSentError(new Error('socket hang up')).message).toBe(
      'The SMTP server did not accept the e-mail.',
    );
    expect(new EmailNotSentError('unexpected').message).toBe(
      'The SMTP server did not accept the e-mail.',
    );
    expect(new EmailNotSentError('unexpected').diagnostic).toBe('unknown');
  });
});
