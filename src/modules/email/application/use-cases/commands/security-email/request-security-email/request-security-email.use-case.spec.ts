import { beforeEach, describe, expect, it } from 'vitest';
import { InvalidResetLinkTokenError } from '../../../../../domain/errors/security-email/invalid-reset-link-token.error.js';
import { InvalidSendWindowError } from '../../../../../domain/errors/security-email/invalid-send-window.error.js';
import type { SecurityEmailContent } from '../../../../models/security-email/security-email-content.model.js';
import type { SecurityEmailRequestClient } from '../../../../models/security-email/security-email-request-client.model.js';
import {
  FixedClock,
  ImmediateUnitOfWork,
} from '../../../../ports/outbound/persistence/code-email/code-email-deliveries.port.fixture.js';
import {
  InMemorySecurityEmailDeliveries,
  InMemorySecurityEmailQueue,
} from '../../../../ports/outbound/persistence/security-email/security-email-deliveries.port.fixture.js';
import type { RequestSecurityEmailInput } from './request-security-email.input.js';
import type { RequestSecurityEmailOutput } from './request-security-email.output.js';
import { RequestSecurityEmail } from './request-security-email.use-case.js';

/**
 * Constant TOKEN
 *
 * @description
 * The token of the example of `password-reset-link.issued.v1` in the contract.
 *
 * @type {string}
 */
const TOKEN: string = 'ExampleOnlyResetToken0000000000000000000000';

/**
 * Constant firefoxOnWindows
 *
 * @description
 * The browser of Camille Martin, as the identity-service events give it.
 *
 * @type {SecurityEmailRequestClient}
 */
const firefoxOnWindows: SecurityEmailRequestClient = {
  device: { type: 'desktop', browser: 'Firefox', os: 'Windows', osVersion: null },
  ipAddress: '192.0.2.14',
};

/**
 * Function resetRequested
 *
 * @description
 * The reset link Camille Martin asked for on 9 November 2026 at 14:10 in Paris, valid 30 minutes.
 *
 * @param {Partial<RequestSecurityEmailInput>} overrides - Fields to change.
 * @returns {RequestSecurityEmailInput} The input.
 */
function resetRequested(
  overrides: Partial<RequestSecurityEmailInput> = {},
): RequestSecurityEmailInput {
  return {
    eventId: '019a6b44-0a1b-7c2d-8e3f-4a5b6c7d8e06',
    userId: '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b30',
    occurredAt: new Date('2026-11-09T13:10:00.000Z'),
    recipient: { email: 'camille.martin@ateliernord.fr', name: 'Camille Martin' },
    language: 'fr',
    timeZone: 'Europe/Paris',
    request: {
      template: 'password-reset',
      token: TOKEN,
      expiresAt: new Date('2026-11-09T13:40:00.000Z'),
      client: firefoxOnWindows,
    },
    ...overrides,
  };
}

/**
 * Function twoStepChanged
 *
 * @description
 * A change of the two-step verification of Camille Martin on 9 November 2026 at 14:10 in Paris, as
 * `user.two-step-verification-changed.v1` gives it.
 *
 * @param {string} change - `change` of the event.
 * @param {string | null} securityKeyName - Name of the key added or removed, or `null`.
 * @returns {RequestSecurityEmailInput} The input.
 */
function twoStepChanged(
  change: string,
  securityKeyName: string | null = null,
): RequestSecurityEmailInput {
  return resetRequested({
    eventId: '019a6b44-0a1b-7c2d-8e3f-4a5b6c7d8e08',
    request: {
      template: 'two-step-verification-changed',
      change,
      backupCodesRemaining: 10,
      securityKeyName,
      client: firefoxOnWindows,
    },
  });
}

describe('RequestSecurityEmail', () => {
  let deliveries: InMemorySecurityEmailDeliveries;
  let queue: InMemorySecurityEmailQueue;
  let clock: FixedClock;
  let unitOfWork: ImmediateUnitOfWork;
  let useCase: RequestSecurityEmail;

  beforeEach(() => {
    deliveries = new InMemorySecurityEmailDeliveries();
    queue = new InMemorySecurityEmailQueue();
    clock = new FixedClock(new Date('2026-11-09T13:10:01.000Z'));
    unitOfWork = new ImmediateUnitOfWork();
    useCase = new RequestSecurityEmail(unitOfWork, deliveries, queue, clock);
  });

  it('records a reset e-mail, keeps its token with the content only, and enqueues one job', async () => {
    const result: RequestSecurityEmailOutput = await useCase.execute(resetRequested());

    expect(result).toEqual({ outcome: 'queued', deliveryId: queue.enqueued[0] });
    expect(unitOfWork.transactions).toBe(1);
    const [stored] = [...deliveries.deliveries.values()];
    expect(stored?.draft).toMatchObject({
      eventId: '019a6b44-0a1b-7c2d-8e3f-4a5b6c7d8e06',
      userId: '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b30',
      template: 'password-reset',
      language: 'fr',
      skipReason: null,
    });
    expect(stored?.draft.window.minutes).toBe(30);
    expect(JSON.stringify(stored?.draft)).not.toContain(TOKEN);
    const content: SecurityEmailContent | undefined = deliveries.contents.get(
      queue.enqueued[0] ?? '',
    );
    expect(content?.details.template === 'password-reset' && content.details.token.reveal()).toBe(
      TOKEN,
    );
    expect(JSON.stringify(content)).not.toContain(TOKEN);
  });

  it('keeps the browser without its version, every text cleaned', async () => {
    await useCase.execute(
      resetRequested({
        recipient: { email: 'camille.martin@ateliernord.fr', name: 'Camille\u202e Martin\n' },
        request: {
          template: 'new-device',
          client: {
            device: { type: 'mobile', browser: 'Safari\u200b', os: '\u2028', osVersion: '18.1' },
            ipAddress: '86.247.12.30',
          },
        },
      }),
    );

    expect([...deliveries.contents.values()]).toEqual([
      {
        recipientEmail: 'camille.martin@ateliernord.fr',
        recipientName: 'Camille Martin',
        timeZone: 'Europe/Paris',
        details: {
          template: 'new-device',
          client: {
            deviceType: 'mobile',
            browser: 'Safari',
            os: null,
            osVersion: '18.1',
            ipAddress: '86.247.12.30',
          },
        },
      },
    ]);
  });

  it('keeps none of the device texts that do not look like what they claim to be', async () => {
    await useCase.execute(
      resetRequested({
        request: {
          template: 'password-reset',
          token: TOKEN,
          expiresAt: new Date('2026-11-09T13:40:00.000Z'),
          client: {
            device: {
              type: '__proto__',
              browser: 'Appelez le 0612345678',
              os: 'cadenway-support.example',
              osVersion: '18.1 beta',
            },
            ipAddress: 'evil.example',
          },
        },
      }),
    );

    const [content] = [...deliveries.contents.values()];
    expect(content?.details).toMatchObject({
      template: 'password-reset',
      client: { deviceType: 'unknown', browser: null, os: null, osVersion: null, ipAddress: null },
    });
  });

  it('gives a notice a day to leave', async () => {
    await useCase.execute(
      resetRequested({
        request: { template: 'deletion-scheduled', deleteAt: new Date('2026-12-09T13:10:00Z') },
      }),
    );

    const [stored] = [...deliveries.deliveries.values()];
    expect(stored?.draft.window.sendBefore).toEqual(new Date('2026-11-10T13:10:00.000Z'));
  });

  it('records a reset link that expired before the event arrived as skipped, without content or job', async () => {
    clock.instant = new Date('2026-11-09T13:40:00.000Z');

    const result: RequestSecurityEmailOutput = await useCase.execute(resetRequested());

    expect(result).toMatchObject({ outcome: 'skipped', reason: 'expired' });
    expect(queue.enqueued).toEqual([]);
    expect(deliveries.contents.size).toBe(0);
  });

  it('records a notice more than a day old as skipped', async () => {
    clock.instant = new Date('2026-11-10T13:10:00.000Z');

    const result: RequestSecurityEmailOutput = await useCase.execute(
      resetRequested({
        request: {
          template: 'password-changed',
          method: 'change',
          closedSessionCount: 0,
          client: firefoxOnWindows,
        },
      }),
    );

    expect(result).toMatchObject({ outcome: 'skipped', reason: 'expired' });
    expect(deliveries.contents.size).toBe(0);
  });

  it('writes nothing for an event it already recorded: one e-mail per event', async () => {
    await useCase.execute(resetRequested());

    const again: RequestSecurityEmailOutput = await useCase.execute(resetRequested());

    expect(again).toEqual({ outcome: 'duplicate' });
    expect(deliveries.deliveries.size).toBe(1);
    expect(queue.enqueued).toHaveLength(1);
  });

  it('refuses a token that breaks the contract, without quoting it', async () => {
    const request: RequestSecurityEmailInput = resetRequested();

    await expect(
      useCase.execute({
        ...request,
        request: {
          template: 'password-reset',
          token: 'short',
          expiresAt: new Date('2026-11-09T13:40:00.000Z'),
          client: firefoxOnWindows,
        },
      }),
    ).rejects.toThrow(InvalidResetLinkTokenError);
    expect(deliveries.deliveries.size).toBe(0);
  });

  it('refuses a link that expires before it was issued, or more than a day later', async () => {
    for (const expiresAt of ['2026-11-09T13:10:00.000Z', '2026-11-10T13:10:01.000Z']) {
      await expect(
        useCase.execute(
          resetRequested({
            request: {
              template: 'password-reset',
              token: TOKEN,
              expiresAt: new Date(expiresAt),
              client: firefoxOnWindows,
            },
          }),
        ),
      ).rejects.toThrow(InvalidSendWindowError);
    }
    expect(deliveries.deliveries.size).toBe(0);
  });
  it.each([
    ['enabled', 'two-step-enabled'],
    ['disabled', 'two-step-disabled'],
    ['authenticator-app-replaced', 'authenticator-app-replaced'],
    ['backup-codes-regenerated', 'backup-codes-regenerated'],
    ['security-key-added', 'security-key-added'],
    ['security-key-removed', 'security-key-removed'],
  ])(
    'records the change %s of the two-step verification as the e-mail %s, with a day to leave',
    async (change, template) => {
      const result: RequestSecurityEmailOutput = await useCase.execute(
        twoStepChanged(change, 'YubiKey 5C NFC'),
      );

      expect(result).toEqual({ outcome: 'queued', deliveryId: queue.enqueued[0] });
      const [stored] = [...deliveries.deliveries.values()];
      expect(stored?.draft).toMatchObject({ template, skipReason: null });
      expect(stored?.draft.window.sendBefore).toEqual(new Date('2026-11-10T13:10:00.000Z'));
      expect([...deliveries.contents.values()][0]?.details.template).toBe(template);
    },
  );

  it('keeps the backup codes left for the e-mails that count them, and no key name', async () => {
    await useCase.execute(twoStepChanged('enabled'));
    await useCase.execute({
      ...twoStepChanged('backup-codes-regenerated'),
      eventId: '019a6b44-0a1b-7c2d-8e3f-4a5b6c7d8e09',
    });

    expect([...deliveries.contents.values()].map((content) => content.details)).toEqual([
      {
        template: 'two-step-enabled',
        backupCodesRemaining: 10,
        client: {
          deviceType: 'desktop',
          browser: 'Firefox',
          os: 'Windows',
          osVersion: null,
          ipAddress: '192.0.2.14',
        },
      },
      {
        template: 'backup-codes-regenerated',
        backupCodesRemaining: 10,
        client: {
          deviceType: 'desktop',
          browser: 'Firefox',
          os: 'Windows',
          osVersion: null,
          ipAddress: '192.0.2.14',
        },
      },
    ]);
  });

  it('keeps the name of a key cleaned, and none that does not look like the name of a device', async () => {
    await useCase.execute(twoStepChanged('security-key-added', 'YubiKey\u202e 5C\nNFC'));
    await useCase.execute({
      ...twoStepChanged('security-key-removed', 'Appelez le 0612345678'),
      eventId: '019a6b44-0a1b-7c2d-8e3f-4a5b6c7d8e09',
    });

    expect(
      [...deliveries.contents.values()].map((content) =>
        'securityKeyName' in content.details ? content.details.securityKeyName : undefined,
      ),
    ).toEqual(['YubiKey 5C NFC', null]);
  });

  it('records a change it does not know as skipped, without template, content or job', async () => {
    const result: RequestSecurityEmailOutput = await useCase.execute(twoStepChanged('admin-reset'));

    expect(result).toMatchObject({ outcome: 'skipped', reason: 'change-not-supported' });
    const [stored] = [...deliveries.deliveries.values()];
    expect(stored).toMatchObject({
      status: 'skipped',
      skipReason: 'change-not-supported',
      draft: { template: null, skipReason: 'change-not-supported' },
    });
    expect(deliveries.contents.size).toBe(0);
    expect(queue.enqueued).toEqual([]);
  });

  it('writes nothing when a change it does not know is delivered again', async () => {
    await useCase.execute(twoStepChanged('admin-reset'));

    const again: RequestSecurityEmailOutput = await useCase.execute(twoStepChanged('admin-reset'));

    expect(again).toEqual({ outcome: 'duplicate' });
    expect(deliveries.deliveries.size).toBe(1);
  });

  describe('sign-in providers', () => {
    /**
     * Function providerChanged
     *
     * @description
     * A link of a sign-in provider of Camille Martin made or removed on 9 November 2026 at 14:10 in
     * Paris, as `user.sign-in-provider-linked.v1` or `user.sign-in-provider-unlinked.v1` gives it.
     *
     * @param {'sign-in-provider-linked' | 'sign-in-provider-unlinked'} template - The e-mail.
     * @param {string} provider - `provider` of the event.
     * @param {string | null} accountLabel - `accountLabel` of the event.
     * @returns {RequestSecurityEmailInput} The input.
     */
    function providerChanged(
      template: 'sign-in-provider-linked' | 'sign-in-provider-unlinked',
      provider: string,
      accountLabel: string | null,
    ): RequestSecurityEmailInput {
      return resetRequested({
        eventId: '019a6b44-0a1b-7c2d-8e3f-4a5b6c7d8e10',
        request: { template, provider, accountLabel, client: firefoxOnWindows },
      });
    }

    it.each<'sign-in-provider-linked' | 'sign-in-provider-unlinked'>([
      'sign-in-provider-linked',
      'sign-in-provider-unlinked',
    ])('records %s with the provider and its account, with a day to leave', async (template) => {
      const result: RequestSecurityEmailOutput = await useCase.execute(
        providerChanged(template, 'github', '@cmartin'),
      );

      expect(result).toEqual({ outcome: 'queued', deliveryId: queue.enqueued[0] });
      // The template reaches the queue, which keeps these e-mails away from older workers.
      expect([...queue.templates.values()]).toEqual([template]);
      const [stored] = [...deliveries.deliveries.values()];
      expect(stored?.draft).toMatchObject({ template, skipReason: null });
      expect(stored?.draft.window.sendBefore).toEqual(new Date('2026-11-10T13:10:00.000Z'));
      expect([...deliveries.contents.values()][0]?.details).toEqual({
        template,
        provider: 'github',
        accountLabel: '@cmartin',
        client: {
          deviceType: 'desktop',
          browser: 'Firefox',
          os: 'Windows',
          osVersion: null,
          ipAddress: '192.0.2.14',
        },
      });
    });

    it('keeps a provider it does not know as none, and an account label cleaned', async () => {
      await useCase.execute(
        providerChanged('sign-in-provider-linked', 'apple', ' camille.martin@ateliernord.fr\n'),
      );

      expect([...deliveries.contents.values()][0]?.details).toMatchObject({
        provider: null,
        accountLabel: 'camille.martin@ateliernord.fr',
      });
    });

    it.each([
      ['holds a link', '@https://evil.example'],
      ['hides a format character', 'camille.martin​@ateliernord.fr'],
    ])('keeps no account label that %s', async (_kind, accountLabel) => {
      await useCase.execute(providerChanged('sign-in-provider-unlinked', 'gitlab', accountLabel));

      expect([...deliveries.contents.values()][0]?.details).toMatchObject({
        provider: 'gitlab',
        accountLabel: null,
      });
    });

    it('writes nothing when the same link is delivered again', async () => {
      await useCase.execute(providerChanged('sign-in-provider-linked', 'github', '@cmartin'));

      const again: RequestSecurityEmailOutput = await useCase.execute(
        providerChanged('sign-in-provider-linked', 'github', '@cmartin'),
      );

      expect(again).toEqual({ outcome: 'duplicate' });
      expect(deliveries.deliveries.size).toBe(1);
      expect(queue.enqueued).toHaveLength(1);
    });
  });
});
