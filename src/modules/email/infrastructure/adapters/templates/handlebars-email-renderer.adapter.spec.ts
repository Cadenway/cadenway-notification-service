import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { RenderedEmail } from '../../../application/models/code-email/rendered-email.model.js';
import type { InvitationEmailMessage } from '../../../application/models/invitation-email/invitation-email-message.model.js';
import type { SecurityEmailClient } from '../../../application/models/security-email/security-email-client.model.js';
import type { SecurityEmailDetails } from '../../../application/models/security-email/security-email-details.model.js';
import type { SecurityEmailMessage } from '../../../application/models/security-email/security-email-message.model.js';
import type { CodeEmailTemplate } from '../../../domain/value-objects/code-email/code-email-template.value-object.js';
import { OneTimeCode } from '../../../domain/value-objects/code-email/one-time-code.value-object.js';
import { ResetLinkToken } from '../../../domain/value-objects/security-email/reset-link-token.value-object.js';
import type { SecurityEmailTemplate } from '../../../domain/value-objects/security-email/security-email-template.value-object.js';
import { HandlebarsEmailRenderer } from './handlebars-email-renderer.adapter.js';

/**
 * Constant WEB_APP_URL
 *
 * @description
 * The web application of the local stack.
 *
 * @type {string}
 */
const WEB_APP_URL: string = 'http://app.cadenway.localhost';

/**
 * Function occurrences
 *
 * @description
 * Counts the occurrences of a text in another.
 *
 * @param {string} text - Where to look.
 * @param {string} searched - What to count.
 * @returns {number} How many times it appears.
 */
function occurrences(text: string, searched: string): number {
  return text.split(searched).length - 1;
}

/**
 * Function preheaderOf
 *
 * @description
 * Reads the preheader MJML writes as the first hidden block of the body.
 *
 * @param {string} html - The HTML part.
 * @returns {string} The preheader, whitespace collapsed.
 */
function preheaderOf(html: string): string {
  const match: RegExpExecArray | null = /overflow:hidden;">([\s\S]*?)<\/div>/u.exec(html);
  return (match?.[1] ?? '').replace(/\s+/gu, ' ').trim();
}

/**
 * Function visibleTextOf
 *
 * @description
 * The text a reader sees in the HTML part: tags, styles and the head removed, entities decoded,
 * whitespace collapsed.
 *
 * @param {string} html - The HTML part.
 * @returns {string} Its visible text.
 */
function visibleTextOf(html: string): string {
  return html
    .replace(/<head>[\s\S]*?<\/head>/u, ' ')
    .replace(/<!--[\s\S]*?-->/gu, ' ')
    .replace(/<[^>]+>/gu, ' ')
    .replace(/&lt;/gu, '<')
    .replace(/&gt;/gu, '>')
    .replace(/&amp;/gu, '&')
    .replace(/\s+/gu, ' ')
    .trim();
}

describe('HandlebarsEmailRenderer', () => {
  let renderer: HandlebarsEmailRenderer;

  it.each([
    ['en-GB', 2, 'en', 'Your Cadenway activity', '2 new activities', 'Manage notifications'],
    ['fr-CA', 1, 'fr', 'Votre activité Cadenway', '1 nouvelle activité', 'Gérer mes notifications'],
    ['fr', 2, 'fr', 'Votre activité Cadenway', '2 nouvelles activités', 'Gérer mes notifications'],
    ['de-DE', 1, 'en', 'Your Cadenway activity', '1 new activity', 'Manage notifications'],
    ['es', 1_200, 'en', 'Your Cadenway activity', '1,200 new activities', 'Manage notifications'],
  ])(
    'renders the activity notice for %s in English, or in French for a French account',
    (language, count, locale, subject, summary, footer) => {
      const notice = renderer.renderActivityNotice(language, count);
      expect(notice.subject).toBe(subject);
      expect(notice.html).toContain(`lang="${locale}"`);
      expect(preheaderOf(notice.html)).toContain(summary);
      expect(visibleTextOf(notice.html)).toContain(footer);
      expect(notice.html).toContain(`href="${WEB_APP_URL}/account/notifications"`);
      expect(notice.html).toContain(`href="${WEB_APP_URL}/home"`);
      expect(notice.text).toContain(summary);
      expect(notice.text).toContain(`${footer} : ${WEB_APP_URL}/account/notifications`);
    },
  );

  describe('organization deletion', () => {
    const scheduledAt = new Date('2026-12-02T10:00:00Z');
    const deleteAt = new Date('2027-01-01T10:00:00Z');

    it('renders the scheduling in English with the date, the delay and the cancel link', () => {
      const email = renderer.renderOrganizationDeletion({
        kind: 'scheduled',
        language: 'en-US',
        timeZone: 'Europe/Paris',
        organizationName: 'Atelier <Nord>',
        scheduledAt,
        deleteAt,
      });
      expect(email.subject).toBe('The deletion of your organization is scheduled');
      expect(email.subject.length).toBeLessThanOrEqual(60);
      expect(preheaderOf(email.html)).toContain(
        'Your organization will be deleted on January 1, 2027. You can still cancel.',
      );
      expect(email.html).toContain('Atelier &lt;Nord&gt;');
      expect(email.html).not.toContain('Atelier <Nord>');
      expect(email.html).toContain(`href="${WEB_APP_URL}/organizations"`);
      expect(email.text).toContain('DELETION SCHEDULED FOR JANUARY 1');
      expect(email.text).toContain(
        'the organization Atelier <Nord> and its data will be permanently deleted in 30 days',
      );
      expect(email.text).toContain(`Cancel deletion: ${WEB_APP_URL}/organizations\n`);
      expect(email.text).not.toContain('List-Unsubscribe');
    });

    it('renders the scheduling in French for a French account', () => {
      const email = renderer.renderOrganizationDeletion({
        kind: 'scheduled',
        language: 'fr',
        timeZone: 'Europe/Paris',
        organizationName: 'Atelier Nord',
        scheduledAt,
        deleteAt,
      });
      expect(email.subject).toBe('La suppression de votre organisation est programmée');
      expect(preheaderOf(email.html)).toContain(
        'Votre organisation sera supprimée le 1er janvier 2027',
      );
      expect(email.text).toContain('SUPPRESSION PROGRAMMÉE LE 1ER JANVIER');
      expect(email.text).toContain(`Annuler la suppression : ${WEB_APP_URL}/organizations\n`);
    });

    it.each([
      ['en', 'Atelier Nord', 'the organization “Atelier Nord”'],
      ['en', null, 'your organization'],
      ['fr-FR', 'Atelier Nord', 'l’organisation « Atelier Nord »'],
      ['fr-FR', null, 'votre organisation'],
    ])(
      'renders the cancellation for %s naming the organization when known',
      (language, organizationName, label) => {
        const email = renderer.renderOrganizationDeletion({
          kind: 'cancelled',
          language,
          timeZone: 'Europe/Paris',
          organizationName,
        });
        expect(email.subject.length).toBeLessThanOrEqual(60);
        expect(email.text).toContain(label);
        expect(preheaderOf(email.html).length).toBeLessThanOrEqual(90);
      },
    );

    it('renders the final deletion with the name of the organization', () => {
      const email = renderer.renderOrganizationDeletion({
        kind: 'deleted',
        language: 'en',
        timeZone: 'Europe/Paris',
        organizationName: 'Atelier Nord',
      });
      expect(email.subject).toBe('Your organization was deleted');
      expect(email.text).toContain(
        'As scheduled, the organization Atelier Nord and its data were permanently deleted.',
      );
    });
  });

  describe('quota alerts', () => {
    /** Normalizes the narrow no-break spaces of French numbers for comparison. */
    function plain(value: string): string {
      return value.replace(/\s/gu, ' ');
    }

    it.each([
      [
        'en-GB',
        'seats',
        8,
        10,
        'Seat limit almost reached',
        'Seats: 8 of 10 in use.',
        'The number of seats in use has reached the 80% threshold for your organization (8 of 10 seats).',
        'Manage quotas',
      ],
      [
        'de-DE',
        'storage',
        4_000_000_000,
        5_000_000_000,
        'Storage almost full',
        'Storage: 4,000,000,000 of 5,000,000,000 bytes used.',
        'Storage has reached the 80% threshold for your organization (4,000,000,000 of 5,000,000,000 bytes).',
        'Manage quotas',
      ],
      [
        'fr',
        'seats',
        8,
        10,
        'Limite de sièges proche',
        'Sièges : 8 sur 10 utilisés.',
        'Le nombre de sièges utilisés a atteint le seuil de 80 % pour votre organisation (8 sur 10 sièges).',
        'Gérer les quotas',
      ],
      [
        'fr-CA',
        'storage',
        4_000_000_000,
        5_000_000_000,
        'Stockage presque plein',
        'Stockage : 4 000 000 000 sur 5 000 000 000 octets utilisés.',
        'Le stockage a atteint le seuil de 80 % pour votre organisation (4 000 000 000 sur 5 000 000 000 octets).',
        'Gérer les quotas',
      ],
    ] as const)(
      'writes the %s %s alert in English, or in French for a French account',
      (language, metric, used, limit, subject, preheader, summary, action) => {
        const email = renderer.renderQuotaAlert({
          metric,
          thresholdPercent: 80,
          used,
          limit,
          periodStart: null,
          language,
        });

        expect(email.subject).toBe(subject);
        expect(email.html).toContain(`lang="${language.startsWith('fr') ? 'fr' : 'en'}"`);
        expect(plain(preheaderOf(email.html))).toBe(preheader);
        expect(plain(visibleTextOf(email.html))).toContain(summary);
        expect(plain(email.text)).toContain(summary);
        expect(email.text).toContain(`${action} : ${WEB_APP_URL}/org/quotas`);
      },
    );

    it('says the API call allowance passed its threshold, with the counts, month and reset date', () => {
      const email = renderer.renderQuotaAlert({
        metric: 'api-calls',
        thresholdPercent: 80,
        used: 400_120,
        limit: 500_000,
        periodStart: '2026-12-01T00:00:00Z',
        language: 'en-GB',
      });

      expect(email.subject).toBe('Monthly API calls almost used up');
      expect(email.html).toContain('lang="en"');
      expect(preheaderOf(email.html)).toBe('API calls: 400,120 of 500,000 used in December 2026.');
      const summary =
        'Your organization has passed 80% of its API calls for December 2026: 400,120 of 500,000 used. The allowance resets on January 1, 2027.';
      expect(email.text).toContain(summary);
      expect(visibleTextOf(email.html)).toContain(summary);
      expect(email.html).toContain(`href="${WEB_APP_URL}/org/quotas"`);
      expect(email.text).toContain(`Manage quotas : ${WEB_APP_URL}/org/quotas`);
      expect(email.text).toContain(`Manage notifications : ${WEB_APP_URL}/account/notifications`);
    });

    it('translates the automation run allowance into French for a French account', () => {
      const email = renderer.renderQuotaAlert({
        metric: 'automation-runs',
        thresholdPercent: 80,
        used: 8_000,
        limit: 10_000,
        periodStart: '2026-04-01T00:00:00Z',
        language: 'fr-FR',
      });

      expect(email.subject).toBe('Exécutions d’automatisations du mois presque épuisées');
      expect(email.html).toContain('lang="fr"');
      expect(plain(preheaderOf(email.html))).toBe(
        'Automatisations : 8 000 sur 10 000 exécutions en avril 2026.',
      );
      expect(plain(email.text)).toContain(
        'Votre organisation a dépassé 80 % de ses exécutions d’automatisations d’avril 2026 : 8 000 sur 10 000 utilisées. Le quota repart de zéro le 1er mai 2026.',
      );
      expect(email.text).toContain(`Gérer les quotas : ${WEB_APP_URL}/org/quotas`);
    });

    it('writes the automation run allowance in English for any other account language', () => {
      const email = renderer.renderQuotaAlert({
        metric: 'automation-runs',
        thresholdPercent: 80,
        used: 8_000,
        limit: 10_000,
        periodStart: '2026-12-01T00:00:00Z',
        language: 'de-DE',
      });

      expect(email.subject).toBe('Monthly automation runs almost used up');
      expect(email.text).toContain(
        'Your organization has passed 80% of its automation runs for December 2026: 8,000 of 10,000 used. The allowance resets on January 1, 2027.',
      );
    });

    it('renders a monthly allowance without its month rather than failing', () => {
      const email = renderer.renderQuotaAlert({
        metric: 'api-calls',
        thresholdPercent: 80,
        used: 8,
        limit: 10,
        periodStart: null,
        language: 'en',
      });

      expect(preheaderOf(email.html)).toBe('API calls: 8 of 10 used this month.');
      expect(email.text).toContain('passed 80% of its API calls for this month: 8 of 10 used.');
      expect(email.text).not.toContain('resets');
    });

    it.each(['en', 'fr'])(
      'keeps the %s subjects within 60 characters and the preheaders within 90',
      (language) => {
        for (const metric of ['seats', 'storage', 'api-calls', 'automation-runs'] as const) {
          const email = renderer.renderQuotaAlert({
            metric,
            thresholdPercent: 80,
            used: 400_000_000_000,
            limit: 500_000_000_000,
            periodStart: '2026-09-01T00:00:00Z',
            language,
          });

          expect(email.subject.length).toBeLessThanOrEqual(60);
          expect(preheaderOf(email.html).length).toBeGreaterThan(0);
          expect(preheaderOf(email.html).length).toBeLessThanOrEqual(90);
          for (const part of [email.subject, email.html, email.text]) {
            expect(part).not.toMatch(/\{\{|\}\}|undefined/u);
          }
        }
      },
    );
  });
  /**
   * Function render
   *
   * @description
   * Renders a template for Camille Martin, with the code of the mockup, in French unless told
   * otherwise.
   *
   * @param {CodeEmailTemplate} template - The template.
   * @param {string} recipientName - The name to greet.
   * @param {string} language - The language tag of the event.
   * @returns {RenderedEmail} The e-mail.
   */
  function render(
    template: CodeEmailTemplate,
    recipientName = 'Camille Martin',
    language = 'fr',
  ): RenderedEmail {
    return renderer.renderCodeEmail({
      template,
      recipientName,
      code: OneTimeCode.of('482913'),
      validityMinutes: 10,
      language,
    });
  }

  beforeAll(async () => {
    renderer = await HandlebarsEmailRenderer.load(WEB_APP_URL);
  });

  describe.each<CodeEmailTemplate>(['email-verification', 'sign-in', 'email-change'])(
    '%s',
    (template) => {
      it('shows the code once in each part, grouped as 482 913, and never as typed', () => {
        const email: RenderedEmail = render(template);

        expect(occurrences(email.html, '482 913')).toBe(1);
        expect(occurrences(email.text, '482 913')).toBe(1);
        expect(email.html).not.toContain('482913');
        expect(email.text).not.toContain('482913');
      });

      it('leaves no variable unrendered', () => {
        const email: RenderedEmail = render(template);

        for (const part of [email.subject, email.html, email.text]) {
          expect(part).not.toMatch(/\{\{|\}\}/u);
          expect(part).not.toContain('undefined');
        }
      });

      it('keeps the subject within 60 characters and the preheader within 90', () => {
        const email: RenderedEmail = render(template);

        expect(email.subject.length).toBeLessThanOrEqual(60);
        expect(preheaderOf(email.html).length).toBeGreaterThan(0);
        expect(preheaderOf(email.html).length).toBeLessThanOrEqual(90);
      });

      it('says the code is valid 10 minutes, once, and that a security e-mail cannot be turned off', () => {
        const email: RenderedEmail = render(template);

        for (const part of [visibleTextOf(email.html), email.text]) {
          expect(part).toContain('Valable 10 minutes, une seule fois');
          expect(part).toContain(
            'E-mail de sécurité lié à votre compte : il ne peut pas être désactivé.',
          );
          expect(part).toContain('Cadenway · 12 rue de la Charité, 69002 Lyon');
        }
      });

      it('mentions no workspace: an account has none at sign-up', () => {
        const email: RenderedEmail = render(template);

        for (const part of [email.subject, visibleTextOf(email.html), email.text]) {
          expect(part).not.toContain('espace de travail');
          expect(part).not.toContain('Atelier Nord');
        }
      });

      it('declares French as the language of the HTML part of a French account', () => {
        expect(render(template).html).toMatch(/<html lang="fr"/u);
      });

      it('shows the frame of the security e-mails: "Sécurité · toujours envoyé"', () => {
        expect(visibleTextOf(render(template).html)).toContain(
          'Cadenway Sécurité · toujours envoyé',
        );
      });
    },
  );

  describe('Code de changement d’adresse', () => {
    it('asks to confirm the new address with a code valid 15 minutes', () => {
      const email: RenderedEmail = renderer.renderCodeEmail({
        template: 'email-change',
        recipientName: 'Camille Martin',
        code: OneTimeCode.of('208457'),
        validityMinutes: 15,
        language: 'fr-FR',
      });

      expect(email.subject).toBe('Confirmez votre nouvelle adresse e-mail');
      expect(preheaderOf(email.html)).toBe(
        'Code valable 15 minutes. Ne le communiquez à personne, même à l’assistance.',
      );
      expect(visibleTextOf(email.html)).toContain('Confirmez votre nouvelle adresse');
      expect(email.text).toBe(
        [
          'CONFIRMEZ VOTRE NOUVELLE ADRESSE',
          '',
          'Bonjour Camille Martin, saisissez ce code dans Cadenway pour faire de cette adresse celle de votre compte.',
          '',
          '    208 457',
          '    Valable 15 minutes, une seule fois',
          '',
          'Vous n’avez rien demandé ? Ignorez cet e-mail : l’adresse du compte ne changera pas. Ne communiquez ce code à personne, même à l’assistance.',
          '',
          '--',
          'E-mail de sécurité lié à votre compte : il ne peut pas être désactivé.',
          'Cadenway · 12 rue de la Charité, 69002 Lyon',
          '',
        ].join('\n'),
      );
    });

    it('greets without a name when none is left, and escapes the name in the HTML part', () => {
      const anonymous: RenderedEmail = render('email-change', '');
      const marked: RenderedEmail = render('email-change', 'Camille <i>M.</i>');

      expect(anonymous.text).toContain('Bonjour, saisissez ce code');
      expect(marked.html).toContain('Bonjour Camille &lt;i&gt;M.&lt;/i&gt;,');
      expect(marked.html).not.toContain('<i>M.</i>');
    });
  });

  describe('Confirmation de l’adresse', () => {
    it('greets the new account and asks to confirm the address with the code', () => {
      const email: RenderedEmail = render('email-verification');
      const expected: readonly string[] = [
        'BIENVENUE SUR CADENWAY',
        'Bonjour Camille Martin, votre compte a été créé. Confirmez votre adresse avec ce code pour commencer à organiser vos tâches et vos espaces.',
        'Vous n’avez pas créé de compte ? Ignorez cet e-mail : rien ne sera activé.',
      ];

      expect(email.subject).toBe('Confirmez votre adresse pour activer votre compte');
      expect(preheaderOf(email.html)).toBe(
        'Un code pour finir votre inscription sur Cadenway, valable 10 minutes.',
      );
      expect(visibleTextOf(email.html)).toContain('Bienvenue sur Cadenway');
      for (const line of expected.slice(1)) {
        expect(visibleTextOf(email.html)).toContain(line);
      }
      for (const line of expected) {
        expect(email.text).toContain(line);
      }
    });

    it('writes the text part as the plain-text version of the mockup', () => {
      expect(render('email-verification').text).toBe(
        [
          'BIENVENUE SUR CADENWAY',
          '',
          'Bonjour Camille Martin, votre compte a été créé. Confirmez votre adresse avec ce code pour commencer à organiser vos tâches et vos espaces.',
          '',
          '    482 913',
          '    Valable 10 minutes, une seule fois',
          '',
          'Vous n’avez pas créé de compte ? Ignorez cet e-mail : rien ne sera activé.',
          '',
          '--',
          'E-mail de sécurité lié à votre compte : il ne peut pas être désactivé.',
          'Cadenway · 12 rue de la Charité, 69002 Lyon',
          '',
        ].join('\n'),
      );
    });

    it('greets without a name when none is left to show', () => {
      const email: RenderedEmail = render('email-verification', '');

      expect(email.text).toContain('Bonjour, votre compte a été créé.');
      expect(visibleTextOf(email.html)).toContain('Bonjour, votre compte a été créé.');
    });

    it('escapes the name in the HTML part', () => {
      const email: RenderedEmail = render('email-verification', 'Camille <b>Martin</b>');

      expect(email.html).toContain('Bonjour Camille &lt;b&gt;Martin&lt;/b&gt;,');
      expect(email.html).not.toContain('<b>Martin</b>');
    });
  });

  describe('Code de connexion', () => {
    it('shows the code in the subject, as the mockup does, and asks to type it on the sign-in page', () => {
      const email: RenderedEmail = render('sign-in');

      expect(email.subject).toBe('482 913 est votre code de connexion Cadenway');
      expect(preheaderOf(email.html)).toBe(
        'Code valable 10 minutes. Ne le communiquez à personne, même à l’assistance.',
      );
      for (const part of [visibleTextOf(email.html), email.text]) {
        expect(part).toContain(
          'Saisissez ce code sur la page de connexion pour accéder à Cadenway.',
        );
        expect(part).toContain(
          'Vous n’avez rien demandé ? Ignorez cet e-mail et ne communiquez ce code à personne, même à l’assistance.',
        );
      }
      expect(email.text).toContain('VOTRE CODE DE CONNEXION');
      expect(visibleTextOf(email.html)).toContain('Votre code de connexion');
    });

    it('links to the sign-in page of the web application', () => {
      const email: RenderedEmail = render('sign-in');

      expect(email.html).toContain(`href="${WEB_APP_URL}/login/code"`);
      expect(visibleTextOf(email.html)).toContain('Ouvrir la page de connexion');
      expect(email.text).toContain(`Ouvrir la page de connexion : ${WEB_APP_URL}/login/code`);
    });
  });

  it.each([
    [
      'en',
      'Your Cadenway identity confirmation code',
      'the Cadenway dialog where you requested it',
    ],
    [
      'fr',
      'Votre code de confirmation d’identité Cadenway',
      'la fenêtre de Cadenway où vous l’avez demandé',
    ],
  ])(
    'directs the recipient of an identity confirmation code back to the original dialog (%s)',
    (language, subject, instruction) => {
      const email: RenderedEmail = render('reauthentication', 'Camille Martin', language);
      const preheader: string = preheaderOf(email.html);

      expect(email.subject).toBe(subject);
      expect(preheader).not.toContain('482 913');
      expect(preheader.length).toBeGreaterThan(0);
      expect(preheader.length).toBeLessThanOrEqual(90);
      expect(visibleTextOf(email.html)).toContain(instruction);
      expect(email.text).toContain(instruction);
      expect(occurrences(email.html, '482 913')).toBe(1);
      expect(occurrences(email.text, '482 913')).toBe(1);
      expect(email.html).not.toContain('href=');
    },
  );

  describe('code e-mails in English', () => {
    describe.each<CodeEmailTemplate>(['email-verification', 'sign-in', 'email-change'])(
      '%s',
      (template) => {
        it.each(['en', 'en-GB', 'de-DE', 'es', ''])(
          'is written in English for the language "%s", the default',
          (language) => {
            const email: RenderedEmail = render(template, 'Camille Martin', language);
            const visible: string = visibleTextOf(email.html);

            expect(email.html).toMatch(/<html lang="en"/u);
            expect(visible).toContain('Cadenway Security · always sent');
            for (const part of [visible, email.text]) {
              expect(part).toContain('Valid for 10 minutes, single use');
              expect(part).toContain(
                'Security e-mail about your account: it cannot be turned off.',
              );
              expect(part).not.toContain('Valable');
              expect(part).not.toContain('Sécurité');
            }
            expect(occurrences(email.html, '482 913')).toBe(1);
            expect(occurrences(email.text, '482 913')).toBe(1);
            expect(email.subject.length).toBeLessThanOrEqual(60);
            expect(preheaderOf(email.html).length).toBeGreaterThan(0);
            expect(preheaderOf(email.html).length).toBeLessThanOrEqual(90);
            for (const part of [email.subject, email.html, email.text]) {
              expect(part).not.toMatch(/\{\{|\}\}|undefined/u);
            }
          },
        );

        it.each(['fr', 'fr-FR', 'fr-CA', 'FR-be'])(
          'is written in French for the French language "%s"',
          (language) => {
            const email: RenderedEmail = render(template, 'Camille Martin', language);

            expect(email.html).toMatch(/<html lang="fr"/u);
            expect(email.text).toContain('Valable 10 minutes, une seule fois');
          },
        );
      },
    );

    it('shows the code in the subject of the sign-in code, and links to the sign-in page', () => {
      const email: RenderedEmail = render('sign-in', 'Camille Martin', 'en');

      expect(email.subject).toBe('482 913 is your Cadenway sign-in code');
      expect(preheaderOf(email.html)).toBe(
        'Code valid for 10 minutes. Don’t share it with anyone, not even support.',
      );
      expect(email.html).toContain(`href="${WEB_APP_URL}/login/code"`);
      expect(email.text).toBe(
        [
          'YOUR SIGN-IN CODE',
          '',
          'Enter this code on the sign-in page to access Cadenway.',
          '',
          '    482 913',
          '    Valid for 10 minutes, single use',
          '',
          'Didn’t ask for this? Ignore this e-mail and don’t share this code with anyone, not even support.',
          '',
          `Open the sign-in page: ${WEB_APP_URL}/login/code`,
          '',
          '--',
          'Security e-mail about your account: it cannot be turned off.',
          'Cadenway · 12 rue de la Charité, 69002 Lyon',
          '',
        ].join('\n'),
      );
    });

    it('greets the new account and asks to confirm the address with the code', () => {
      const email: RenderedEmail = render('email-verification', 'Camille Martin', 'en-US');

      expect(email.subject).toBe('Confirm your address to activate your account');
      expect(preheaderOf(email.html)).toBe(
        'A code to finish signing up for Cadenway, valid for 10 minutes.',
      );
      expect(email.text).toBe(
        [
          'WELCOME TO CADENWAY',
          '',
          'Hello Camille Martin, your account has been created. Confirm your address with this code to start organizing your tasks and spaces.',
          '',
          '    482 913',
          '    Valid for 10 minutes, single use',
          '',
          'Didn’t create an account? Ignore this e-mail: nothing will be activated.',
          '',
          '--',
          'Security e-mail about your account: it cannot be turned off.',
          'Cadenway · 12 rue de la Charité, 69002 Lyon',
          '',
        ].join('\n'),
      );
    });

    it('asks to confirm a new address, greets without a name when none is left, and escapes it', () => {
      const anonymous: RenderedEmail = render('email-change', '', 'en');
      const marked: RenderedEmail = render('email-change', 'Camille <i>M.</i>', 'en');

      expect(anonymous.subject).toBe('Confirm your new e-mail address');
      expect(anonymous.text).toContain('Hello, enter this code in Cadenway');
      expect(marked.html).toContain('Hello Camille &lt;i&gt;M.&lt;/i&gt;,');
      expect(marked.html).not.toContain('<i>M.</i>');
    });
  });

  describe('security e-mails', () => {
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
     * The browser of Camille Martin in the mockup.
     *
     * @type {SecurityEmailClient}
     */
    const firefoxOnWindows: SecurityEmailClient = {
      deviceType: 'desktop',
      browser: 'Firefox',
      os: 'Windows',
      osVersion: null,
      ipAddress: '192.0.2.14',
    };

    /**
     * Constant passwordChangedFromSession
     *
     * @description
     * A change of password from a session, which closes nothing.
     *
     * @type {SecurityEmailDetails}
     */
    const passwordChangedFromSession: SecurityEmailDetails = {
      template: 'password-changed',
      method: 'change',
      closedSessionCount: 0,
      client: firefoxOnWindows,
    };

    /**
     * Constant DETAILS
     *
     * @description
     * One message of each template, for Camille Martin, as the examples of the contract.
     *
     * @type {Readonly<Record<SecurityEmailTemplate, SecurityEmailDetails>>}
     */
    const DETAILS: Readonly<Record<SecurityEmailTemplate, SecurityEmailDetails>> = {
      'password-reset': {
        template: 'password-reset',
        token: ResetLinkToken.of(TOKEN),
        client: firefoxOnWindows,
      },
      'password-changed': {
        template: 'password-changed',
        method: 'reset',
        closedSessionCount: 3,
        client: firefoxOnWindows,
      },
      'email-changed': {
        template: 'email-changed',
        newEmail: 'camille@ateliernord.fr',
        client: firefoxOnWindows,
      },
      'new-device': {
        template: 'new-device',
        client: {
          deviceType: 'mobile',
          browser: 'Safari',
          os: 'iOS',
          osVersion: '18.1',
          ipAddress: '86.247.12.30',
        },
      },
      'deletion-scheduled': {
        template: 'deletion-scheduled',
        deleteAt: new Date('2026-12-09T15:30:00.000Z'),
      },
      'deletion-cancelled': { template: 'deletion-cancelled', client: firefoxOnWindows },
      'two-step-enabled': {
        template: 'two-step-enabled',
        backupCodesRemaining: 10,
        client: firefoxOnWindows,
      },
      'two-step-disabled': { template: 'two-step-disabled', client: firefoxOnWindows },
      'authenticator-app-replaced': {
        template: 'authenticator-app-replaced',
        client: firefoxOnWindows,
      },
      'backup-codes-regenerated': {
        template: 'backup-codes-regenerated',
        backupCodesRemaining: 10,
        client: firefoxOnWindows,
      },
      'security-key-added': {
        template: 'security-key-added',
        securityKeyName: 'YubiKey 5C NFC',
        client: firefoxOnWindows,
      },
      'security-key-removed': {
        template: 'security-key-removed',
        securityKeyName: 'YubiKey 5C NFC',
        client: firefoxOnWindows,
      },
      'sign-in-provider-linked': {
        template: 'sign-in-provider-linked',
        provider: 'github',
        accountLabel: '@cmartin',
        client: firefoxOnWindows,
      },
      'sign-in-provider-unlinked': {
        template: 'sign-in-provider-unlinked',
        provider: 'google',
        accountLabel: 'camille.martin@ateliernord.fr',
        client: firefoxOnWindows,
      },
    };

    /**
     * Constant PROVIDER_TEMPLATES
     *
     * @description
     * The e-mails of the links of the sign-in providers.
     *
     * @type {readonly ('sign-in-provider-linked' | 'sign-in-provider-unlinked')[]}
     */
    const PROVIDER_TEMPLATES: readonly ('sign-in-provider-linked' | 'sign-in-provider-unlinked')[] =
      ['sign-in-provider-linked', 'sign-in-provider-unlinked'];

    /**
     * Constant FOOTER
     *
     * @description
     * The last lines of the text part of every security e-mail.
     *
     * @type {readonly string[]}
     */
    const FOOTER: readonly string[] = [
      '--',
      'E-mail de sécurité lié à votre compte : il ne peut pas être désactivé.',
      'Cadenway · 12 rue de la Charité, 69002 Lyon',
      '',
    ];

    /**
     * Constant TWO_STEP_TEMPLATES
     *
     * @description
     * The e-mails of the changes of the two-step verification.
     *
     * @type {readonly SecurityEmailTemplate[]}
     */
    const TWO_STEP_TEMPLATES: readonly SecurityEmailTemplate[] = [
      'two-step-enabled',
      'two-step-disabled',
      'authenticator-app-replaced',
      'backup-codes-regenerated',
      'security-key-added',
      'security-key-removed',
    ];

    /**
     * Function secure
     *
     * @description
     * Renders a security e-mail for Camille Martin, on 9 November 2026 at 14:10 in Paris, with a
     * window of 30 minutes, in French unless told otherwise.
     *
     * @param {SecurityEmailDetails} details - What the template shows.
     * @param {Partial<SecurityEmailMessage>} overrides - Fields of the message to change.
     * @returns {RenderedEmail} The e-mail.
     */
    function secure(
      details: SecurityEmailDetails,
      overrides: Partial<SecurityEmailMessage> = {},
    ): RenderedEmail {
      return renderer.renderSecurityEmail({
        recipientEmail: 'camille.martin@ateliernord.fr',
        occurredAt: new Date('2026-11-09T13:10:00.000Z'),
        validityMinutes: 30,
        timeZone: 'Europe/Paris',
        language: 'fr',
        details,
        ...overrides,
      });
    }

    describe.each<SecurityEmailTemplate>([
      'password-reset',
      'password-changed',
      'email-changed',
      'new-device',
      'deletion-scheduled',
      'deletion-cancelled',
      ...TWO_STEP_TEMPLATES,
      ...PROVIDER_TEMPLATES,
    ])('%s', (template) => {
      it('leaves no variable unrendered', () => {
        const email: RenderedEmail = secure(DETAILS[template]);

        for (const part of [email.subject, email.html, email.text]) {
          expect(part).not.toMatch(/\{\{|\}\}/u);
          expect(part).not.toContain('undefined');
          expect(part).not.toContain('null');
        }
      });

      it('keeps the subject within 60 characters and the preheader within 90', () => {
        const email: RenderedEmail = secure(DETAILS[template]);

        expect(email.subject.length).toBeLessThanOrEqual(60);
        expect(preheaderOf(email.html).length).toBeGreaterThan(0);
        expect(preheaderOf(email.html).length).toBeLessThanOrEqual(90);
      });

      it('shows the frame of the security e-mails, in French for a French account, with no unsubscription', () => {
        const email: RenderedEmail = secure(DETAILS[template]);

        expect(email.html).toMatch(/<html lang="fr"/u);
        expect(visibleTextOf(email.html)).toContain('Cadenway Sécurité · toujours envoyé');
        for (const part of [visibleTextOf(email.html), email.text]) {
          expect(part).toContain(
            'E-mail de sécurité lié à votre compte : il ne peut pas être désactivé.',
          );
          expect(part).toContain('Cadenway · 12 rue de la Charité, 69002 Lyon');
          expect(part).not.toContain('Gérer mes notifications');
          expect(part).not.toContain('Lieu (approximatif)');
        }
      });
    });

    describe('Réinitialisation du mot de passe', () => {
      const resetUrl: string = `${WEB_APP_URL}/reset#token=${TOKEN}`;

      it('writes the subject of the mockup and a link valid 30 minutes, not "1 heure"', () => {
        const email: RenderedEmail = secure(DETAILS['password-reset']);

        expect(email.subject).toBe('Réinitialisez votre mot de passe Cadenway');
        expect(preheaderOf(email.html)).toBe(
          'Lien valable 30 minutes. Ignorez cet e-mail si la demande ne vient pas de vous.',
        );
        for (const part of [email.subject, visibleTextOf(email.html), email.text]) {
          expect(part).not.toContain('1 heure');
        }
      });

      it('writes the text part as the plain-text version of the mockup, with the IP address instead of a place', () => {
        expect(secure(DETAILS['password-reset']).text).toBe(
          [
            'CHOISIR UN NOUVEAU MOT DE PASSE',
            '',
            'Une réinitialisation a été demandée pour camille.martin@ateliernord.fr. Choisissez un nouveau mot de passe avec le bouton ci-dessous.',
            '',
            `Choisir un nouveau mot de passe : ${resetUrl}`,
            '',
            'Appareil : Firefox sur Windows',
            'Adresse IP : 192.0.2.14',
            'Date : 9 novembre 2026 à 14:10 (heure de Paris)',
            '',
            'Le lien expire dans 30 minutes. Votre mot de passe actuel reste valable tant que vous n’en choisissez pas un nouveau.',
            '',
            '--',
            'E-mail de sécurité lié à votre compte : il ne peut pas être désactivé.',
            'Cadenway · 12 rue de la Charité, 69002 Lyon',
            '',
          ].join('\n'),
        );
      });

      it('puts the token in the fragment of the link of the button and of the copyable link only', () => {
        const email: RenderedEmail = secure(DETAILS['password-reset']);
        const visible: string = visibleTextOf(email.html);

        // Handlebars escapes `=` in the HTML part; a browser reads `&#x3D;` back as `=`.
        expect(email.html).toContain(`href="${WEB_APP_URL}/reset#token&#x3D;${TOKEN}"`);
        expect(occurrences(email.html, TOKEN)).toBe(2);
        expect(occurrences(email.text, TOKEN)).toBe(1);
        expect(email.subject).not.toContain(TOKEN);
        expect(preheaderOf(email.html)).not.toContain(TOKEN);
        expect(email.html).toContain('<strong>camille.martin@ateliernord.fr</strong>');
        expect(visible).toContain(
          'Le bouton ne fonctionne pas ? Copiez ce lien dans votre navigateur :',
        );
        expect(visible).toContain(
          'Appareil Firefox sur Windows Adresse IP 192.0.2.14 Date 9 novembre 2026 à 14:10 (heure de Paris)',
        );
      });
    });

    describe('Mot de passe modifié', () => {
      it('says the reset closed the 3 other sessions, as the event counts them', () => {
        const email: RenderedEmail = secure(DETAILS['password-changed']);

        expect(email.subject).toBe('Votre mot de passe a été modifié');
        expect(preheaderOf(email.html)).toBe(
          'Si ce n’était pas vous, sécurisez votre compte maintenant.',
        );
        expect(email.html).toContain('<strong>vos 3 autres sessions ont été fermées</strong>');
        expect(email.html).toContain(`href="${WEB_APP_URL}/forgot"`);
        expect(email.text).toBe(
          [
            'MOT DE PASSE MODIFIÉ',
            '',
            'Le mot de passe de votre compte vient d’être modifié. Par sécurité, vos 3 autres sessions ont été fermées.',
            '',
            'Appareil : Firefox sur Windows',
            'Adresse IP : 192.0.2.14',
            'Date : 9 novembre 2026 à 14:10 (heure de Paris)',
            '',
            '---',
            '',
            'Ce n’était pas vous ? Réinitialisez votre mot de passe tout de suite, puis prévenez l’administrateur de votre organisation.',
            '',
            `Sécuriser mon compte : ${WEB_APP_URL}/forgot`,
            '',
            '--',
            'E-mail de sécurité lié à votre compte : il ne peut pas être désactivé.',
            'Cadenway · 12 rue de la Charité, 69002 Lyon',
            '',
          ].join('\n'),
        );
      });

      it.each<[string, SecurityEmailDetails, string]>([
        [
          'a reset that closed 5 sessions',
          { ...passwordChangedFromSession, method: 'reset', closedSessionCount: 5 },
          'Par sécurité, vos 5 autres sessions ont été fermées.',
        ],
        [
          'a reset that closed 1 session',
          { ...passwordChangedFromSession, method: 'reset', closedSessionCount: 1 },
          'Par sécurité, votre autre session a été fermée.',
        ],
        [
          'a reset that kept the other sessions',
          { ...passwordChangedFromSession, method: 'reset', closedSessionCount: 0 },
          'modifié. Vos autres sessions restent ouvertes.',
        ],
        [
          'a change from a session',
          passwordChangedFromSession,
          'modifié. Vos autres sessions restent ouvertes.',
        ],
      ])('states what happened to the sessions after %s', (_case, details, sentence) => {
        const email: RenderedEmail = secure(details);

        expect(email.text).toContain(sentence);
        expect(visibleTextOf(email.html)).not.toContain('vos 3 autres sessions');
      });
    });

    describe('Adresse e-mail modifiée', () => {
      it('tells the previous address which one replaced it, with no link to revert the change', () => {
        const email: RenderedEmail = secure(DETAILS['email-changed']);

        expect(email.subject).toBe('L’adresse e-mail de votre compte a été modifiée');
        expect(preheaderOf(email.html)).toBe(
          'Vos e-mails partent désormais vers une autre adresse. Ce n’était pas vous ? Agissez vite.',
        );
        expect(email.html).toContain('<strong>camille@ateliernord.fr</strong>');
        expect(email.text).toBe(
          [
            'ADRESSE E-MAIL MODIFIÉE',
            '',
            'L’adresse e-mail de votre compte a été remplacée par camille@ateliernord.fr : elle est vérifiée et reçoit désormais vos e-mails. Cette adresse-ci n’en recevra plus.',
            '',
            'Appareil : Firefox sur Windows',
            'Adresse IP : 192.0.2.14',
            'Date : 9 novembre 2026 à 14:10 (heure de Paris)',
            '',
            '---',
            '',
            'Ce n’était pas vous ? Quelqu’un a peut-être accès à votre compte. Si vous êtes encore connecté, vérifiez vos sessions et changez votre mot de passe, puis prévenez l’administrateur de votre organisation.',
            '',
            `Vérifier mes sessions : ${WEB_APP_URL}/account/security`,
            '',
            '--',
            'E-mail de sécurité lié à votre compte : il ne peut pas être désactivé.',
            'Cadenway · 12 rue de la Charité, 69002 Lyon',
            '',
          ].join('\n'),
        );
        expect([...email.html.matchAll(/href="([^"]+)"/gu)].map((match) => match[1])).toEqual([
          `${WEB_APP_URL}/account/security`,
        ]);
      });
    });

    describe('Nouvelle connexion', () => {
      it('names the browser in the subject and shows the IP address instead of a place', () => {
        const email: RenderedEmail = secure(DETAILS['new-device'], {
          occurredAt: new Date('2026-11-09T07:42:00.000Z'),
        });

        expect(email.subject).toBe('Nouvelle connexion depuis Safari sur iOS');
        expect(preheaderOf(email.html)).toBe(
          '9 novembre à 08:42. Vérifiez vos sessions si ce n’était pas vous.',
        );
        expect(email.html).toContain(`href="${WEB_APP_URL}/account/security"`);
        expect(email.text).toBe(
          [
            'NOUVELLE CONNEXION DÉTECTÉE',
            '',
            'Votre compte vient d’être utilisé sur un appareil que nous ne connaissions pas.',
            '',
            'Appareil : Safari sur iOS 18.1',
            'Adresse IP : 86.247.12.30',
            'Date : 9 novembre 2026 à 08:42 (heure de Paris)',
            '',
            'Si c’était vous, vous n’avez rien à faire. Sinon, fermez cette session et changez votre mot de passe.',
            '',
            `Vérifier mes sessions : ${WEB_APP_URL}/account/security`,
            '',
            '--',
            'E-mail de sécurité lié à votre compte : il ne peut pas être désactivé.',
            'Cadenway · 12 rue de la Charité, 69002 Lyon',
            '',
          ].join('\n'),
        );
      });

      it.each<[string, Partial<SecurityEmailClient>]>([
        ['the browser', { browser: null }],
        ['the operating system', { os: null }],
        ['both', { browser: null, os: null }],
      ])('falls back on a subject without device when %s is unknown', (_part, unknown) => {
        const email: RenderedEmail = secure({
          template: 'new-device',
          client: { ...firefoxOnWindows, ...unknown },
        });

        expect(email.subject).toBe('Nouvelle connexion à votre compte Cadenway');
        expect(email.text).not.toContain('null');
      });
    });

    describe('Suppression du compte', () => {
      it('dates the deletion from deleteAt and counts its delay', () => {
        const email: RenderedEmail = secure(DETAILS['deletion-scheduled'], {
          occurredAt: new Date('2026-11-09T15:30:00.000Z'),
        });

        expect(email.subject).toBe('La suppression de votre compte est programmée');
        expect(preheaderOf(email.html)).toBe(
          'Votre compte sera supprimé le 9 décembre 2026. Vous pouvez encore annuler.',
        );
        expect(visibleTextOf(email.html)).toContain('Suppression programmée le 9 décembre');
        expect(email.html).toContain('<strong>30 jours</strong>');
        expect(email.html).toContain(`href="${WEB_APP_URL}/account"`);
        expect(email.text).toBe(
          [
            'SUPPRESSION PROGRAMMÉE LE 9 DÉCEMBRE',
            '',
            'Comme demandé, votre compte et vos données personnelles seront supprimés définitivement dans 30 jours. Jusque-là, une connexion suffit pour annuler.',
            '',
            'Supprimé : Profil, préférences, jetons d’API, sessions',
            'Conservé : Tâches et documents de l’organisation, attribués à « Ancien membre »',
            '',
            `Annuler la suppression : ${WEB_APP_URL}/account`,
            '',
            '--',
            'E-mail de sécurité lié à votre compte : il ne peut pas être désactivé.',
            'Cadenway · 12 rue de la Charité, 69002 Lyon',
            '',
          ].join('\n'),
        );
      });

      it('takes the day of the deletion in the time zone of the account, Paris when unknown', () => {
        const late: SecurityEmailDetails = {
          template: 'deletion-scheduled',
          deleteAt: new Date('2026-12-09T23:30:00.000Z'),
        };

        expect(preheaderOf(secure(late, { timeZone: 'America/New_York' }).html)).toContain(
          'le 9 décembre 2026.',
        );
        expect(preheaderOf(secure(late, { timeZone: 'Mars/Olympus' }).html)).toContain(
          'le 10 décembre 2026.',
        );
      });
    });

    describe('Suppression annulée', () => {
      it('tells that a sign-in cancelled the deletion, and what to do if it was not the person', () => {
        const email: RenderedEmail = secure(DETAILS['deletion-cancelled'], {
          occurredAt: new Date('2026-11-10T08:05:00.000Z'),
        });

        expect(email.subject).toBe('La suppression de votre compte est annulée');
        expect(preheaderOf(email.html)).toBe(
          'Une connexion vient d’annuler la suppression de votre compte, qui reste actif.',
        );
        expect(email.text).toBe(
          [
            'SUPPRESSION ANNULÉE',
            '',
            'Une connexion à votre compte vient d’annuler sa suppression programmée : votre compte reste actif, avec vos données.',
            '',
            'Appareil : Firefox sur Windows',
            'Adresse IP : 192.0.2.14',
            'Date : 10 novembre 2026 à 09:05 (heure de Paris)',
            '',
            'Vous souhaitez toujours supprimer votre compte ? Programmez de nouveau la suppression depuis votre profil.',
            '',
            '---',
            '',
            'Ce n’était pas vous ? Quelqu’un connaît peut-être votre mot de passe : changez-le depuis votre profil, puis vérifiez vos sessions.',
            '',
            `Vérifier mes sessions : ${WEB_APP_URL}/account/security`,
            '',
            '--',
            'E-mail de sécurité lié à votre compte : il ne peut pas être désactivé.',
            'Cadenway · 12 rue de la Charité, 69002 Lyon',
            '',
          ].join('\n'),
        );
      });
    });

    describe('Vérification en deux étapes activée', () => {
      it('writes the e-mail of the mockup with "codes de secours", the device and a link that does not promise the codes', () => {
        const email: RenderedEmail = secure(DETAILS['two-step-enabled'], {
          occurredAt: new Date('2026-11-09T13:21:00.000Z'),
        });

        expect(email.subject).toBe('La vérification en deux étapes est activée');
        expect(preheaderOf(email.html)).toBe(
          'Gardez vos codes de secours en lieu sûr : ils remplacent votre téléphone.',
        );
        expect(email.text).toBe(
          [
            'VÉRIFICATION EN DEUX ÉTAPES ACTIVÉE',
            '',
            'À chaque connexion, Cadenway vous demandera un code de votre application d’authentification, en plus de votre mot de passe.',
            '',
            'Méthode : Application d’authentification',
            'Codes de secours : 10 codes générés',
            'Appareil : Firefox sur Windows',
            'Adresse IP : 192.0.2.14',
            'Activée le : 9 novembre 2026 à 14:21 (heure de Paris)',
            '',
            'Vos codes de secours sont le seul moyen d’accéder au compte si vous perdez votre téléphone. Imprimez-les ou rangez-les dans un gestionnaire de mots de passe : Cadenway ne les affichera plus.',
            '',
            '---',
            '',
            'Ce n’était pas vous ? Quelqu’un a peut-être accès à votre compte. Si vous êtes encore connecté, vérifiez vos sessions et changez votre mot de passe, puis prévenez l’administrateur de votre organisation.',
            '',
            `Gérer la vérification en deux étapes : ${WEB_APP_URL}/account/security`,
            '',
            ...FOOTER,
          ].join('\n'),
        );
        const visible: string = visibleTextOf(email.html);
        expect(visible).toContain('Vérification en deux étapes activée');
        expect(visible).toContain('Codes de secours 10 codes générés');
        expect(visible).toContain('Activée le 9 novembre 2026 à 14:21 (heure de Paris)');
        expect(visible).toContain('Gérer la vérification en deux étapes');
        expect(visible).not.toContain('récupération');
        expect(visible).not.toContain('Voir mes codes');
      });
    });

    describe('Vérification en deux étapes désactivée', () => {
      it('says what was deleted and what to do if it was not the person', () => {
        const email: RenderedEmail = secure(DETAILS['two-step-disabled']);

        expect(email.subject).toBe('La vérification en deux étapes est désactivée');
        expect(preheaderOf(email.html)).toBe(
          'Votre compte n’est protégé que par un mot de passe. Ce n’était pas vous ? Agissez vite.',
        );
        expect(email.text).toBe(
          [
            'VÉRIFICATION EN DEUX ÉTAPES DÉSACTIVÉE',
            '',
            'La vérification en deux étapes de votre compte vient d’être désactivée : votre application d’authentification, vos clés de sécurité et vos codes de secours ont été supprimés, et vos appareils de confiance oubliés. Votre compte n’est protégé que par un mot de passe.',
            '',
            'Appareil : Firefox sur Windows',
            'Adresse IP : 192.0.2.14',
            'Date : 9 novembre 2026 à 14:10 (heure de Paris)',
            '',
            '---',
            '',
            'Ce n’était pas vous ? Quelqu’un a peut-être accès à votre compte. Si vous êtes encore connecté, changez votre mot de passe, réactivez la vérification en deux étapes et vérifiez vos sessions, puis prévenez l’administrateur de votre organisation.',
            '',
            `Gérer la vérification en deux étapes : ${WEB_APP_URL}/account/security`,
            '',
            ...FOOTER,
          ].join('\n'),
        );
      });
    });

    describe('Application d’authentification remplacée', () => {
      it('says the codes of the previous app no longer work and the backup codes still do', () => {
        const email: RenderedEmail = secure(DETAILS['authenticator-app-replaced']);

        expect(email.subject).toBe('Votre application d’authentification a été remplacée');
        expect(preheaderOf(email.html)).toBe(
          'Seule la nouvelle application est acceptée. Ce n’était pas vous ? Agissez vite.',
        );
        expect(email.text).toBe(
          [
            'APPLICATION D’AUTHENTIFICATION REMPLACÉE',
            '',
            'Une nouvelle application d’authentification vient d’être configurée pour votre compte : les codes de l’ancienne ne sont plus acceptés. Vos codes de secours restent valables.',
            '',
            'Appareil : Firefox sur Windows',
            'Adresse IP : 192.0.2.14',
            'Date : 9 novembre 2026 à 14:10 (heure de Paris)',
            '',
            '---',
            '',
            'Ce n’était pas vous ? Quelqu’un a peut-être accès à votre compte. Si vous êtes encore connecté, changez votre mot de passe, reconfigurez votre application et vérifiez vos sessions, puis prévenez l’administrateur de votre organisation.',
            '',
            `Gérer la vérification en deux étapes : ${WEB_APP_URL}/account/security`,
            '',
            ...FOOTER,
          ].join('\n'),
        );
      });
    });

    describe('Nouveaux codes de secours', () => {
      it('counts the backup codes left, as Compte › Sécurité et connexion does', () => {
        const email: RenderedEmail = secure(DETAILS['backup-codes-regenerated']);

        expect(email.subject).toBe('Vos codes de secours ont été renouvelés');
        expect(preheaderOf(email.html)).toBe(
          'Les codes précédents ne fonctionnent plus. Ce n’était pas vous ? Agissez vite.',
        );
        expect(email.text).toBe(
          [
            'NOUVEAUX CODES DE SECOURS',
            '',
            'De nouveaux codes de secours viennent d’être générés pour votre compte : les codes précédents ne fonctionnent plus.',
            '',
            'Codes de secours : 10 codes inutilisés sur 10',
            'Appareil : Firefox sur Windows',
            'Adresse IP : 192.0.2.14',
            'Date : 9 novembre 2026 à 14:10 (heure de Paris)',
            '',
            'Conservez ces codes de secours hors ligne, imprimés ou dans un gestionnaire de mots de passe : chacun ne sert qu’une fois, et Cadenway ne les affichera plus.',
            '',
            '---',
            '',
            'Ce n’était pas vous ? Quelqu’un a peut-être accès à votre compte. Si vous êtes encore connecté, générez de nouveaux codes, changez votre mot de passe et vérifiez vos sessions, puis prévenez l’administrateur de votre organisation.',
            '',
            `Gérer la vérification en deux étapes : ${WEB_APP_URL}/account/security`,
            '',
            ...FOOTER,
          ].join('\n'),
        );
        expect(visibleTextOf(email.html)).toContain('Codes de secours 10 codes inutilisés sur 10');
      });

      it('counts a lone code in the singular', () => {
        const email: RenderedEmail = secure({
          template: 'backup-codes-regenerated',
          backupCodesRemaining: 1,
          client: firefoxOnWindows,
        });

        expect(email.text).toContain('Codes de secours : 1 code inutilisé sur 10');
      });
    });

    describe('Clé de sécurité ajoutée', () => {
      it('names the key that was added and what to do if it was not the person', () => {
        const email: RenderedEmail = secure(DETAILS['security-key-added']);

        expect(email.subject).toBe('Une clé de sécurité a été ajoutée à votre compte');
        expect(preheaderOf(email.html)).toBe(
          'Elle pourra servir dès la prochaine connexion. Ce n’était pas vous ? Agissez vite.',
        );
        expect(email.html).toContain('<strong>YubiKey 5C NFC</strong>');
        expect(email.text).toBe(
          [
            'CLÉ DE SÉCURITÉ AJOUTÉE',
            '',
            'La clé de sécurité YubiKey 5C NFC vient d’être ajoutée à votre compte : elle pourra servir dès la prochaine connexion.',
            '',
            'Appareil : Firefox sur Windows',
            'Adresse IP : 192.0.2.14',
            'Date : 9 novembre 2026 à 14:10 (heure de Paris)',
            '',
            '---',
            '',
            'Ce n’était pas vous ? Quelqu’un a peut-être accès à votre compte. Si vous êtes encore connecté, retirez cette clé, changez votre mot de passe et vérifiez vos sessions, puis prévenez l’administrateur de votre organisation.',
            '',
            `Gérer la vérification en deux étapes : ${WEB_APP_URL}/account/security`,
            '',
            ...FOOTER,
          ].join('\n'),
        );
      });
    });

    describe('Clé de sécurité retirée', () => {
      it('names the key that was removed and what to do if it was not the person', () => {
        const email: RenderedEmail = secure(DETAILS['security-key-removed']);

        expect(email.subject).toBe('Une clé de sécurité a été retirée de votre compte');
        expect(preheaderOf(email.html)).toBe(
          'Elle ne servira plus à vous connecter. Ce n’était pas vous ? Agissez vite.',
        );
        expect(email.text).toBe(
          [
            'CLÉ DE SÉCURITÉ RETIRÉE',
            '',
            'La clé de sécurité YubiKey 5C NFC vient d’être retirée de votre compte : elle ne servira plus à vous connecter.',
            '',
            'Appareil : Firefox sur Windows',
            'Adresse IP : 192.0.2.14',
            'Date : 9 novembre 2026 à 14:10 (heure de Paris)',
            '',
            '---',
            '',
            'Ce n’était pas vous ? Quelqu’un a peut-être accès à votre compte. Si vous êtes encore connecté, changez votre mot de passe et vérifiez vos sessions, puis prévenez l’administrateur de votre organisation.',
            '',
            `Gérer la vérification en deux étapes : ${WEB_APP_URL}/account/security`,
            '',
            ...FOOTER,
          ].join('\n'),
        );
      });
    });

    describe.each<'security-key-added' | 'security-key-removed'>([
      'security-key-added',
      'security-key-removed',
    ])('%s', (template) => {
      it('escapes the name of the key in the HTML part only, and keeps it out of the subject', () => {
        const email: RenderedEmail = secure({
          template,
          securityKeyName: '<img src=x onerror=alert(1)> & "Co"',
          client: firefoxOnWindows,
        });

        expect(email.html).not.toContain('<img src=x');
        expect(email.html).toContain(
          '<strong>&lt;img src&#x3D;x onerror&#x3D;alert(1)&gt; &amp; &quot;Co&quot;</strong>',
        );
        expect(email.text).toContain(
          'La clé de sécurité <img src=x onerror=alert(1)> & "Co" vient',
        );
        expect(email.subject).not.toContain('img');
      });

      it('names no key when the event held no showable name', () => {
        const email: RenderedEmail = secure({
          template,
          securityKeyName: null,
          client: firefoxOnWindows,
        });

        expect(email.text).toMatch(
          /\n\nUne clé de sécurité vient d’être (ajoutée à|retirée de) votre compte/u,
        );
        expect(email.html).not.toContain('<strong></strong>');
        expect(visibleTextOf(email.html)).toMatch(
          /Une clé de sécurité vient d’être (ajoutée à|retirée de) votre compte/u,
        );
      });
    });

    describe('Fournisseur de connexion associé', () => {
      it('names the provider and its account, and what to do if it was not the person', () => {
        const email: RenderedEmail = secure(DETAILS['sign-in-provider-linked']);

        expect(email.subject).toBe('GitHub a été associé à votre compte Cadenway');
        expect(preheaderOf(email.html)).toBe(
          'Il pourra désormais servir à vous connecter. Ce n’était pas vous ? Agissez vite.',
        );
        expect(email.html).toContain('<strong>@cmartin</strong>');
        expect(visibleTextOf(email.html)).toContain(
          'Le compte GitHub @cmartin vient d’être associé à votre compte Cadenway : il pourra désormais servir à vous connecter.',
        );
        expect(email.text).toBe(
          [
            'FOURNISSEUR DE CONNEXION ASSOCIÉ',
            '',
            'Le compte GitHub @cmartin vient d’être associé à votre compte Cadenway : il pourra désormais servir à vous connecter.',
            '',
            'Appareil : Firefox sur Windows',
            'Adresse IP : 192.0.2.14',
            'Date : 9 novembre 2026 à 14:10 (heure de Paris)',
            '',
            '---',
            '',
            'Ce n’était pas vous ? Quelqu’un a peut-être accès à votre compte. Si vous êtes encore connecté, dissociez ce compte, changez votre mot de passe et vérifiez vos sessions, puis prévenez l’administrateur de votre organisation.',
            '',
            `Gérer les fournisseurs de connexion : ${WEB_APP_URL}/account/security`,
            '',
            ...FOOTER,
          ].join('\n'),
        );
      });
    });

    describe('Fournisseur de connexion dissocié', () => {
      it('names the provider and its account, and what to do if it was not the person', () => {
        const email: RenderedEmail = secure(DETAILS['sign-in-provider-unlinked']);

        expect(email.subject).toBe('Google a été dissocié de votre compte Cadenway');
        expect(preheaderOf(email.html)).toBe(
          'Il ne servira plus à vous connecter. Ce n’était pas vous ? Agissez vite.',
        );
        expect(email.text).toBe(
          [
            'FOURNISSEUR DE CONNEXION DISSOCIÉ',
            '',
            'Le compte Google camille.martin@ateliernord.fr vient d’être dissocié de votre compte Cadenway : il ne servira plus à vous connecter.',
            '',
            'Appareil : Firefox sur Windows',
            'Adresse IP : 192.0.2.14',
            'Date : 9 novembre 2026 à 14:10 (heure de Paris)',
            '',
            '---',
            '',
            'Ce n’était pas vous ? Quelqu’un a peut-être accès à votre compte. Si vous êtes encore connecté, changez votre mot de passe et vérifiez vos sessions, puis prévenez l’administrateur de votre organisation.',
            '',
            `Gérer les fournisseurs de connexion : ${WEB_APP_URL}/account/security`,
            '',
            ...FOOTER,
          ].join('\n'),
        );
      });
    });

    describe.each(PROVIDER_TEMPLATES)('%s', (template) => {
      const verb: string = template === 'sign-in-provider-linked' ? 'associé à' : 'dissocié de';

      it('escapes the account label in the HTML part only, and keeps it out of the subject', () => {
        const email: RenderedEmail = secure({
          template,
          provider: 'gitlab',
          accountLabel: '<img src=x onerror=alert(1)> & "Co"',
          client: firefoxOnWindows,
        });

        expect(email.html).not.toContain('<img src=x');
        expect(email.html).toContain(
          '<strong>&lt;img src&#x3D;x onerror&#x3D;alert(1)&gt; &amp; &quot;Co&quot;</strong>',
        );
        expect(email.text).toContain(
          `Le compte GitLab <img src=x onerror=alert(1)> & "Co" vient d’être ${verb} votre compte`,
        );
        expect(email.subject).not.toContain('img');
      });

      it('names no provider account when the event held no showable label', () => {
        const email: RenderedEmail = secure({
          template,
          provider: 'microsoft',
          accountLabel: null,
          client: firefoxOnWindows,
        });

        expect(email.text).toContain(
          `\n\nUn compte Microsoft vient d’être ${verb} votre compte Cadenway`,
        );
        expect(email.html).not.toContain('<strong></strong>');
        expect(visibleTextOf(email.html)).toContain(
          `Un compte Microsoft vient d’être ${verb} votre compte Cadenway`,
        );
      });

      it('names a provider it does not know generically, in the subject and the body', () => {
        const named: RenderedEmail = secure({
          template,
          provider: null,
          accountLabel: '@cmartin',
          client: firefoxOnWindows,
        });
        const unnamed: RenderedEmail = secure({
          template,
          provider: null,
          accountLabel: null,
          client: firefoxOnWindows,
        });

        expect(named.subject).toBe(`Un fournisseur de connexion a été ${verb} votre compte`);
        expect(named.subject.length).toBeLessThanOrEqual(60);
        expect(named.text).toContain(
          `\n\nLe compte @cmartin d’un fournisseur de connexion vient d’être ${verb} votre compte Cadenway`,
        );
        expect(visibleTextOf(unnamed.html)).toContain(
          `Un compte d’un fournisseur de connexion vient d’être ${verb} votre compte Cadenway`,
        );
        expect(unnamed.text).toContain(
          `\n\nUn compte d’un fournisseur de connexion vient d’être ${verb} votre compte Cadenway`,
        );
      });

      it('links to the security page of the account, and nowhere else', () => {
        const email: RenderedEmail = secure(DETAILS[template]);

        expect([...email.html.matchAll(/href="([^"]+)"/gu)].map((match) => match[1])).toEqual([
          `${WEB_APP_URL}/account/security`,
        ]);
      });

      it('dates the change in the time zone of the account, and in Paris when the zone is unknown', () => {
        expect(secure(DETAILS[template], { timeZone: 'America/New_York' }).text).toContain(
          'Date : 9 novembre 2026 à 08:10 (UTC−5)',
        );
        expect(secure(DETAILS[template], { timeZone: 'Mars/Olympus' }).text).toContain(
          'Date : 9 novembre 2026 à 14:10 (heure de Paris)',
        );
      });
    });

    it.each(TWO_STEP_TEMPLATES)(
      'links %s to the two-step verification of the account, and nowhere else',
      (template) => {
        const email: RenderedEmail = secure(DETAILS[template]);

        expect([...email.html.matchAll(/href="([^"]+)"/gu)].map((match) => match[1])).toEqual([
          `${WEB_APP_URL}/account/security`,
        ]);
      },
    );

    it.each(TWO_STEP_TEMPLATES)(
      'dates %s in the time zone of the account, and in Paris when the zone is unknown',
      (template) => {
        const label: string = template === 'two-step-enabled' ? 'Activée le' : 'Date';

        expect(secure(DETAILS[template], { timeZone: 'America/New_York' }).text).toContain(
          `${label} : 9 novembre 2026 à 08:10 (UTC−5)`,
        );
        expect(secure(DETAILS[template], { timeZone: 'Mars/Olympus' }).text).toContain(
          `${label} : 9 novembre 2026 à 14:10 (heure de Paris)`,
        );
      },
    );

    it('dates the rows in the time zone of the account, and in Paris when the zone is unknown', () => {
      const newYork: RenderedEmail = secure(DETAILS['deletion-cancelled'], {
        timeZone: 'America/New_York',
      });
      const unknown: RenderedEmail = secure(DETAILS['deletion-cancelled'], {
        timeZone: 'Mars/Olympus',
      });

      expect(newYork.text).toContain('Date : 9 novembre 2026 à 08:10 (UTC−5)');
      expect(unknown.text).toContain('Date : 9 novembre 2026 à 14:10 (heure de Paris)');
    });

    it('escapes the device and the IP address in the HTML part only', () => {
      const email: RenderedEmail = secure({
        template: 'new-device',
        client: {
          deviceType: 'desktop',
          browser: '<img src=x onerror=alert(1)>',
          os: 'Linux & "Co"',
          osVersion: null,
          ipAddress: '<b>192.0.2.14</b>',
        },
      });

      expect(email.html).not.toContain('<img src=x');
      expect(email.html).not.toContain('<b>192.0.2.14</b>');
      expect(email.html).toContain(
        '&lt;img src&#x3D;x onerror&#x3D;alert(1)&gt; sur Linux &amp; &quot;Co&quot;',
      );
      expect(email.html).toContain('&lt;b&gt;192.0.2.14&lt;/b&gt;');
      expect(email.subject).toBe(
        'Nouvelle connexion depuis <img src=x onerror=alert(1)> sur Linux & "Co"',
      );
      expect(email.text).toContain('Adresse IP : <b>192.0.2.14</b>');
    });

    it('escapes the new address in the HTML part', () => {
      const email: RenderedEmail = secure({
        template: 'email-changed',
        newEmail: '"<b>camille</b>"@ateliernord.fr',
        client: firefoxOnWindows,
      });

      expect(email.html).not.toContain('<b>camille</b>');
      expect(email.html).toContain('&quot;&lt;b&gt;camille&lt;/b&gt;&quot;@ateliernord.fr');
    });

    it('says the address is unknown when the event held no showable one', () => {
      const email: RenderedEmail = secure(
        { template: 'new-device', client: { ...firefoxOnWindows, ipAddress: null } },
        { occurredAt: new Date('2026-11-09T07:42:00.000Z') },
      );

      expect(email.text).toContain('Adresse IP : Adresse inconnue');
      expect(preheaderOf(email.html)).toBe(
        '9 novembre à 08:42. Vérifiez vos sessions si ce n’était pas vous.',
      );
    });

    it.each(['fr', 'en'])(
      'keeps the %s preheader of a new sign-in within 90 characters for a full IPv6 address and the longest date',
      (language) => {
        const ipAddress: string = 'ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff';
        const email: RenderedEmail = secure(
          { template: 'new-device', client: { ...firefoxOnWindows, ipAddress } },
          // 30 September at 12:59 in Paris (10:59 UTC): the longest month, day and time.
          { occurredAt: new Date('2026-09-30T10:59:00.000Z'), language },
        );
        const preheader: string = preheaderOf(email.html);

        expect(preheader).toBe(
          language === 'fr'
            ? '30 septembre à 12:59. Vérifiez vos sessions si ce n’était pas vous.'
            : 'September 30 at 12:59 PM. Check your sessions if this wasn’t you.',
        );
        expect(preheader.length).toBeLessThanOrEqual(90);
        expect(preheader).not.toContain(ipAddress);
        expect(email.text).toContain(ipAddress);
      },
    );

    describe('in English', () => {
      /**
       * Constant ENGLISH_FOOTER
       *
       * @description
       * The last lines of the text part of every English security e-mail.
       *
       * @type {readonly string[]}
       */
      const ENGLISH_FOOTER: readonly string[] = [
        '--',
        'Security e-mail about your account: it cannot be turned off.',
        'Cadenway · 12 rue de la Charité, 69002 Lyon',
        '',
      ];

      /**
       * Function secureInEnglish
       *
       * @description
       * Renders a security e-mail for an account whose language is English.
       *
       * @param {SecurityEmailDetails} details - What the template shows.
       * @param {Partial<SecurityEmailMessage>} overrides - Fields of the message to change.
       * @returns {RenderedEmail} The e-mail.
       */
      function secureInEnglish(
        details: SecurityEmailDetails,
        overrides: Partial<SecurityEmailMessage> = {},
      ): RenderedEmail {
        return secure(details, { language: 'en', ...overrides });
      }

      describe.each<SecurityEmailTemplate>([
        'password-reset',
        'password-changed',
        'email-changed',
        'new-device',
        'deletion-scheduled',
        'deletion-cancelled',
        ...TWO_STEP_TEMPLATES,
        ...PROVIDER_TEMPLATES,
      ])('%s', (template) => {
        it('is written in English with the frame of the security e-mails, within the lengths', () => {
          const email: RenderedEmail = secureInEnglish(DETAILS[template]);
          const visible: string = visibleTextOf(email.html);

          expect(email.html).toMatch(/<html lang="en"/u);
          expect(visible).toContain('Cadenway Security · always sent');
          for (const part of [visible, email.text]) {
            expect(part).toContain('Security e-mail about your account: it cannot be turned off.');
            expect(part).not.toContain('Sécurité');
            expect(part).not.toContain('vous');
            expect(part).not.toContain('Manage notifications');
          }
          expect(email.subject.length).toBeLessThanOrEqual(60);
          expect(preheaderOf(email.html).length).toBeGreaterThan(0);
          expect(preheaderOf(email.html).length).toBeLessThanOrEqual(90);
          for (const part of [email.subject, email.html, email.text]) {
            expect(part).not.toMatch(/\{\{|\}\}|undefined|null/u);
          }
        });
      });

      it.each(['en-US', 'de-DE', 'es', ''])(
        'falls back on English for the language "%s"',
        (language) => {
          const email: RenderedEmail = secure(DETAILS['password-changed'], { language });

          expect(email.subject).toBe('Your password was changed');
          expect(email.html).toMatch(/<html lang="en"/u);
        },
      );

      it.each(['fr', 'fr-FR', 'fr-CA'])('keeps French for the language "%s"', (language) => {
        const email: RenderedEmail = secure(DETAILS['password-changed'], { language });

        expect(email.subject).toBe('Votre mot de passe a été modifié');
        expect(email.html).toMatch(/<html lang="fr"/u);
      });

      it('writes the reset e-mail with the rows of the device, the IP address and the date', () => {
        const resetUrl: string = `${WEB_APP_URL}/reset#token=${TOKEN}`;
        const email: RenderedEmail = secureInEnglish(DETAILS['password-reset']);

        expect(email.subject).toBe('Reset your Cadenway password');
        expect(preheaderOf(email.html)).toBe(
          'Link valid for 30 minutes. Ignore this e-mail if you didn’t ask for it.',
        );
        expect(visibleTextOf(email.html)).toContain(
          'Device Firefox on Windows IP address 192.0.2.14 Date November 9, 2026 at 2:10 PM (Paris time)',
        );
        expect(email.text).toBe(
          [
            'CHOOSE A NEW PASSWORD',
            '',
            'A password reset was requested for camille.martin@ateliernord.fr. Choose a new password with the button below.',
            '',
            `Choose a new password: ${resetUrl}`,
            '',
            'Device: Firefox on Windows',
            'IP address: 192.0.2.14',
            'Date: November 9, 2026 at 2:10 PM (Paris time)',
            '',
            'The link expires in 30 minutes. Your current password stays valid until you choose a new one.',
            '',
            ...ENGLISH_FOOTER,
          ].join('\n'),
        );
      });

      it('states what happened to the sessions after a password change', () => {
        expect(secureInEnglish(DETAILS['password-changed']).text).toContain(
          'The password of your account was just changed. For your security, your 3 other sessions were closed.',
        );
        expect(secureInEnglish(passwordChangedFromSession).text).toContain(
          'The password of your account was just changed. Your other sessions stay open.',
        );
      });

      it('names the browser of a new sign-in in the subject, and dates it on 12 hours', () => {
        const email: RenderedEmail = secureInEnglish(DETAILS['new-device'], {
          occurredAt: new Date('2026-11-09T07:42:00.000Z'),
        });

        expect(email.subject).toBe('New sign-in from Safari on iOS');
        expect(preheaderOf(email.html)).toBe(
          'November 9 at 8:42 AM. Check your sessions if this wasn’t you.',
        );
        expect(email.text).toBe(
          [
            'NEW SIGN-IN DETECTED',
            '',
            'Your account was just used on a device we didn’t recognize.',
            '',
            'Device: Safari on iOS 18.1',
            'IP address: 86.247.12.30',
            'Date: November 9, 2026 at 8:42 AM (Paris time)',
            '',
            'If this was you, there’s nothing to do. Otherwise, close this session and change your password.',
            '',
            `Check my sessions: ${WEB_APP_URL}/account/security`,
            '',
            ...ENGLISH_FOOTER,
          ].join('\n'),
        );
        expect(
          secureInEnglish({
            template: 'new-device',
            client: { ...firefoxOnWindows, browser: null, ipAddress: null },
          }).subject,
        ).toBe('New sign-in to your Cadenway account');
      });

      it('dates the deletion from deleteAt and counts its delay', () => {
        const email: RenderedEmail = secureInEnglish(DETAILS['deletion-scheduled'], {
          occurredAt: new Date('2026-11-09T15:30:00.000Z'),
        });

        expect(email.subject).toBe('The deletion of your account is scheduled');
        expect(preheaderOf(email.html)).toBe(
          'Your account will be deleted on December 9, 2026. You can still cancel.',
        );
        expect(email.html).toContain('<strong>30 days</strong>');
        expect(email.text).toBe(
          [
            'DELETION SCHEDULED FOR DECEMBER 9',
            '',
            'As requested, your account and your personal data will be permanently deleted in 30 days. Until then, signing in is enough to cancel.',
            '',
            'Deleted: Profile, preferences, API tokens, sessions',
            'Kept: Tasks and documents of the organization, attributed to “Former member”',
            '',
            `Cancel the deletion: ${WEB_APP_URL}/account`,
            '',
            ...ENGLISH_FOOTER,
          ].join('\n'),
        );
      });

      it('counts the backup codes as the web application does', () => {
        expect(secureInEnglish(DETAILS['two-step-enabled']).text).toContain(
          'Backup codes: 10 codes generated',
        );
        expect(secureInEnglish(DETAILS['backup-codes-regenerated']).text).toContain(
          'Backup codes: 10 unused codes out of 10',
        );
        expect(secureInEnglish(DETAILS['two-step-enabled']).text).toContain(
          'Turned on: November 9, 2026 at 2:10 PM (Paris time)',
        );
      });

      it('names the security key when it is showable, and no key otherwise', () => {
        expect(secureInEnglish(DETAILS['security-key-added']).text).toContain(
          '\n\nThe security key YubiKey 5C NFC was just added to your account: it can be used from your next sign-in.',
        );
        expect(
          secureInEnglish({
            template: 'security-key-removed',
            securityKeyName: null,
            client: firefoxOnWindows,
          }).text,
        ).toContain(
          '\n\nA security key was just removed from your account: it can no longer be used to sign in.',
        );
      });

      it('writes the link of a sign-in provider with its account and the rows', () => {
        const email: RenderedEmail = secureInEnglish(DETAILS['sign-in-provider-linked'], {
          timeZone: 'America/New_York',
        });

        expect(email.subject).toBe('GitHub was linked to your Cadenway account');
        expect(preheaderOf(email.html)).toBe(
          'It can be used to sign in from now on. Wasn’t this you? Act quickly.',
        );
        expect(email.html).toContain('<strong>@cmartin</strong>');
        expect(email.text).toBe(
          [
            'SIGN-IN PROVIDER LINKED',
            '',
            'The GitHub account @cmartin was just linked to your Cadenway account: from now on, it can be used to sign in.',
            '',
            'Device: Firefox on Windows',
            'IP address: 192.0.2.14',
            'Date: November 9, 2026 at 8:10 AM (UTC−5)',
            '',
            '---',
            '',
            'Wasn’t this you? Someone may have access to your account. If you are still signed in, unlink this account, change your password and check your sessions, then let the administrator of your organization know.',
            '',
            `Manage sign-in providers: ${WEB_APP_URL}/account/security`,
            '',
            ...ENGLISH_FOOTER,
          ].join('\n'),
        );
      });

      it('writes the removal of a sign-in provider with its account and the rows', () => {
        const email: RenderedEmail = secureInEnglish(DETAILS['sign-in-provider-unlinked']);

        expect(email.subject).toBe('Google was unlinked from your Cadenway account');
        expect(preheaderOf(email.html)).toBe(
          'It can no longer be used to sign in. Wasn’t this you? Act quickly.',
        );
        expect(email.text).toBe(
          [
            'SIGN-IN PROVIDER UNLINKED',
            '',
            'The Google account camille.martin@ateliernord.fr was just unlinked from your Cadenway account: it can no longer be used to sign in.',
            '',
            'Device: Firefox on Windows',
            'IP address: 192.0.2.14',
            'Date: November 9, 2026 at 2:10 PM (Paris time)',
            '',
            '---',
            '',
            'Wasn’t this you? Someone may have access to your account. If you are still signed in, change your password and check your sessions, then let the administrator of your organization know.',
            '',
            `Manage sign-in providers: ${WEB_APP_URL}/account/security`,
            '',
            ...ENGLISH_FOOTER,
          ].join('\n'),
        );
      });

      it('names a sign-in provider it does not know generically, and no account without a label', () => {
        const linked: RenderedEmail = secureInEnglish({
          template: 'sign-in-provider-linked',
          provider: null,
          accountLabel: null,
          client: firefoxOnWindows,
        });
        const unlinked: RenderedEmail = secureInEnglish({
          template: 'sign-in-provider-unlinked',
          provider: 'gitlab',
          accountLabel: null,
          client: firefoxOnWindows,
        });

        expect(linked.subject).toBe('A sign-in provider was linked to your Cadenway account');
        expect(linked.text).toContain(
          '\n\nA sign-in provider account was just linked to your Cadenway account',
        );
        expect(unlinked.subject).toBe('GitLab was unlinked from your Cadenway account');
        expect(unlinked.text).toContain(
          '\n\nA GitLab account was just unlinked from your Cadenway account',
        );
        expect(
          secureInEnglish({
            template: 'sign-in-provider-unlinked',
            provider: null,
            accountLabel: '@cmartin',
            client: firefoxOnWindows,
          }).subject,
        ).toBe('A sign-in provider was unlinked from your Cadenway account');
      });

      it('says the address is unknown when the event held no showable one', () => {
        const email: RenderedEmail = secureInEnglish({
          template: 'deletion-cancelled',
          client: { ...firefoxOnWindows, ipAddress: null },
        });

        expect(email.text).toContain('IP address: Unknown address');
      });
    });
  });

  describe('Invitation', () => {
    const invitationId: string = '01938f71-5d0b-7c3e-9a51-2f0c4b8d7e10';

    /**
     * Function invite
     *
     * @description
     * Renders the invitation of the mockup: Hugo Durand invites to join Atelier Nord (18 members)
     * as Membre, until 16 November 2026, in French unless told otherwise.
     *
     * @param {Partial<InvitationEmailMessage>} overrides - Fields to change.
     * @returns {RenderedEmail} The e-mail.
     */
    function invite(overrides: Partial<InvitationEmailMessage> = {}): RenderedEmail {
      return renderer.renderInvitationEmail({
        invitationId,
        inviterName: 'Hugo Durand',
        organizationName: 'Atelier Nord',
        memberCount: 18,
        role: 'member',
        expiresAt: new Date('2026-11-16T09:15:00.000Z'),
        language: 'fr',
        ...overrides,
      });
    }

    it('writes the subject and the preheader of the mockup, within 60 and 90 characters', () => {
      const email: RenderedEmail = invite();

      expect(email.subject).toBe('Hugo Durand vous invite à rejoindre Atelier Nord');
      expect(email.subject.length).toBeLessThanOrEqual(60);
      expect(preheaderOf(email.html)).toBe(
        'Rôle proposé : Membre. L’invitation expire le 16 novembre 2026.',
      );
      expect(preheaderOf(email.html).length).toBeLessThanOrEqual(90);
    });

    it('writes the text part as the plain-text version of the mockup, without the personal message nor the space count', () => {
      expect(invite().text).toBe(
        [
          'Atelier Nord · 18 membres',
          '',
          'Hugo Durand vous invite à rejoindre l’organisation Atelier Nord sur Cadenway, avec le rôle Membre.',
          '',
          `Rejoindre Atelier Nord : ${WEB_APP_URL}/invite/${invitationId}`,
          '',
          'L’invitation expire le 16 novembre 2026. Vous ne connaissez pas Hugo ? Ignorez cet e-mail.',
          '',
          '--',
          'Vous recevez cet e-mail car un membre d’Atelier Nord a invité votre adresse.',
          'Cadenway · 12 rue de la Charité, 69002 Lyon',
          '',
        ].join('\n'),
      );
    });

    it('shows the header, the body, the button, the expiry note and the footer in the HTML part', () => {
      const email: RenderedEmail = invite();
      const visible: string = visibleTextOf(email.html);

      expect(visible).toContain('HD → AN Atelier Nord 18 membres');
      // The names and the role are bold, as in the mockup.
      expect(visible).toContain(
        'Hugo Durand vous invite à rejoindre l’organisation Atelier Nord sur Cadenway, avec le rôle Membre',
      );
      expect(email.html).toContain('<strong>Hugo Durand</strong>');
      expect(email.html).toContain('<strong>Membre</strong>.');
      expect(visible).toContain('Rejoindre Atelier Nord');
      expect(email.html).toContain(`href="${WEB_APP_URL}/invite/${invitationId}"`);
      expect(visible).toContain(
        'L’invitation expire le 16 novembre 2026. Vous ne connaissez pas Hugo ? Ignorez cet e-mail.',
      );
      expect(visible).toContain(
        'Vous recevez cet e-mail car un membre d’Atelier Nord a invité votre adresse.',
      );
      expect(visible).toContain('Cadenway · 12 rue de la Charité, 69002 Lyon');
      expect(visible).not.toContain('espaces');
      expect(visible).not.toContain('message personnel');
      expect(email.html).toMatch(/<html lang="fr"/u);
    });

    it.each<[InvitationEmailMessage['role'], string]>([
      ['admin', 'Administrateur'],
      ['member', 'Membre'],
      ['guest', 'Invité'],
    ])('proposes the role %s as "%s" in the preheader and the body', (role, label) => {
      const email: RenderedEmail = invite({ role });

      expect(preheaderOf(email.html)).toBe(
        `Rôle proposé : ${label}. L’invitation expire le 16 novembre 2026.`,
      );
      expect(email.text).toContain(`avec le rôle ${label}.`);
    });

    it('dates the expiry in Paris, the first of the month as "1er"', () => {
      const email: RenderedEmail = invite({ expiresAt: new Date('2026-11-30T23:30:00.000Z') });

      expect(email.text).toContain('L’invitation expire le 1er décembre 2026.');
      expect(preheaderOf(email.html)).toContain('expire le 1er décembre 2026.');
    });

    it('escapes the names of the inviter and of the organization in the HTML part only', () => {
      const email: RenderedEmail = invite({
        inviterName: 'Hugo <img src=x onerror=alert(1)>',
        organizationName: 'Atelier "Nord" & <b>Fils</b>',
      });

      expect(email.html).not.toContain('<img src=x');
      expect(email.html).not.toContain('<b>Fils</b>');
      expect(email.html).toContain('Hugo &lt;img src&#x3D;x onerror&#x3D;alert(1)&gt;');
      expect(email.html).toContain('Atelier &quot;Nord&quot; &amp; &lt;b&gt;Fils&lt;/b&gt;');
      expect(email.subject).toBe(
        'Hugo <img src=x onerror=alert(1)> vous invite à rejoindre Atelier "Nord" & <b>Fils</b>',
      );
      expect(email.text).toContain('Rejoindre Atelier "Nord" & <b>Fils</b> : ');
    });

    it('elides the footer before a vowel only, and counts a lone member in the singular', () => {
      const email: RenderedEmail = invite({ organizationName: 'Studio Pivot', memberCount: 1 });

      expect(email.text).toContain('Studio Pivot · 1 membre\n');
      expect(email.text).toContain(
        'Vous recevez cet e-mail car un membre de Studio Pivot a invité votre adresse.',
      );
    });

    it('leaves no variable unrendered', () => {
      const email: RenderedEmail = invite();

      for (const part of [email.subject, email.html, email.text]) {
        expect(part).not.toMatch(/\{\{|\}\}/u);
        expect(part).not.toContain('undefined');
      }
    });

    it('writes the invitation in English for an organization whose language is not French', () => {
      const email: RenderedEmail = invite({ language: 'en' });
      const visible: string = visibleTextOf(email.html);

      expect(email.html).toMatch(/<html lang="en"/u);
      expect(email.subject).toBe('Hugo Durand invited you to join Atelier Nord');
      expect(preheaderOf(email.html)).toBe(
        'Proposed role: Member. The invitation expires on November 16, 2026.',
      );
      expect(email.text).toBe(
        [
          'Atelier Nord · 18 members',
          '',
          'Hugo Durand invited you to join the Atelier Nord organization on Cadenway, with the Member role.',
          '',
          `Join Atelier Nord: ${WEB_APP_URL}/invite/${invitationId}`,
          '',
          'The invitation expires on November 16, 2026. Don’t know Hugo? Ignore this e-mail.',
          '',
          '--',
          'You are receiving this e-mail because a member of Atelier Nord invited your address.',
          'Cadenway · 12 rue de la Charité, 69002 Lyon',
          '',
        ].join('\n'),
      );
      expect(visible).toContain('HD → AN Atelier Nord 18 members');
      expect(visible).toContain('Join Atelier Nord');
      expect(email.html).toContain('<strong>Member</strong> role.');
      expect(email.html).toContain(`href="${WEB_APP_URL}/invite/${invitationId}"`);
      for (const part of [email.subject, email.html, email.text]) {
        expect(part).not.toMatch(/\{\{|\}\}|undefined/u);
      }
    });

    it.each<[InvitationEmailMessage['role'], string]>([
      ['admin', 'Administrator'],
      ['member', 'Member'],
      ['guest', 'Guest'],
    ])('proposes the role %s as "%s" in English', (role, label) => {
      const email: RenderedEmail = invite({ role, language: 'en-GB' });

      expect(preheaderOf(email.html)).toBe(
        `Proposed role: ${label}. The invitation expires on November 16, 2026.`,
      );
      expect(email.text).toContain(`with the ${label} role.`);
    });

    it.each([
      ['de', 'en'],
      ['es-ES', 'en'],
      ['', 'en'],
      ['fr', 'fr'],
      ['fr-CA', 'fr'],
    ])('writes the e-mail of an organization in "%s" in "%s"', (language, locale) => {
      expect(invite({ language }).html).toMatch(new RegExp(`<html lang="${locale}"`, 'u'));
    });
  });

  describe('sales request', () => {
    /** The request of Atelier Nord from the contract example, with every optional member given. */
    const atelierNord = {
      organizationId: '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f',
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
      teamSize: 1_200,
      message: 'We plan to roll out Sprint 14 to <b>every</b> team.\nCan we talk?',
      contactEmail: 'achats@ateliernord.fr',
      requesterEmail: 'camille.martin@ateliernord.fr',
      replyTo: 'achats@ateliernord.fr',
    } as const;

    it('lists every member of the request in English, in both parts', () => {
      const email = renderer.renderSalesRequest(atelierNord);

      expect(email.subject).toBe('New sales request for the enterprise plan');
      expect(email.subject.length).toBeLessThanOrEqual(60);
      expect(email.html).toContain('lang="en"');
      for (const line of [
        'Reply to this e-mail to answer achats@ateliernord.fr.',
        'Organization: 019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f',
        'Current plan: team',
        'Requested plan: enterprise',
        'Seats billed: 25',
        'Seats in use: 18',
        'Expected team size: 1,200',
        'Contact address: achats@ateliernord.fr',
        'Account address: camille.martin@ateliernord.fr',
        'Requested by: user 019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b30',
        'Submitted at: 2026-11-24 10:15 UTC',
        'Sales request: 019a7005-6f7a-7b8c-9d0e-1f2a3b4c5d60',
        'Event: 019a7005-6f7a-7b8c-9d0e-1f2a3b4c5d61, version 1, occurred at 2026-11-24T10:15:00.000Z',
        'We plan to roll out Sprint 14 to <b>every</b> team.\nCan we talk?',
      ]) {
        expect(email.text).toContain(line);
      }
      expect(visibleTextOf(email.html)).toContain('1,200');
      expect(email.html).not.toContain('{{');
      expect(email.text).not.toContain('{{');
    });

    it('escapes the message of the requester in the HTML part', () => {
      const email = renderer.renderSalesRequest(atelierNord);

      expect(email.html).not.toContain('<b>every</b>');
      expect(email.html).toContain('&lt;b&gt;every&lt;/b&gt;');
    });

    it('reads "Not given" for the members the requester left out', () => {
      const email = renderer.renderSalesRequest({
        ...atelierNord,
        seatQuantity: null,
        teamSize: null,
        message: null,
        contactEmail: null,
        replyTo: 'camille.martin@ateliernord.fr',
      });

      expect(email.text).toContain('Seats billed: No paid subscription');
      expect(email.text).toContain('Expected team size: Not given');
      expect(email.text).toContain('Contact address: Not given');
      expect(email.text).toMatch(/Message:\r?\nNot given/u);
      expect(email.text).toContain('Reply to this e-mail to answer camille.martin@ateliernord.fr.');
    });

    it('says so when the request carries no address to answer', () => {
      const email = renderer.renderSalesRequest({
        ...atelierNord,
        contactEmail: null,
        requesterEmail: null,
        replyTo: null,
      });

      expect(email.text).toContain('The request carries no address to answer.');
      expect(email.text).not.toContain('Reply to this e-mail');
    });
  });

  describe('loading', () => {
    let folder: string;

    beforeAll(async () => {
      folder = await mkdtemp(join(tmpdir(), 'cadenway-email-templates-'));
    });

    afterAll(async () => {
      await rm(folder, { recursive: true, force: true });
    });

    it('refuses to start when the templates were not compiled', async () => {
      await expect(
        HandlebarsEmailRenderer.load(WEB_APP_URL, () =>
          createRequire(import.meta.url)(join(folder, 'missing.mjs')),
        ),
      ).rejects.toThrow(/not compiled/u);
    });

    it('refuses to start when a template is missing from the compiled module', async () => {
      const file: string = join(folder, 'partial.mjs');
      await writeFile(file, 'export const emailTemplates = { "sign-in": {} };\n', 'utf8');

      await expect(
        HandlebarsEmailRenderer.load(WEB_APP_URL, () => createRequire(import.meta.url)(file)),
      ).rejects.toThrow('The compiled e-mail templates lack the template "email-verification".');
    });
  });
});
