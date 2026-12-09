import { createRequire } from 'node:module';
import type { CodeEmailMessage } from '../../../application/models/code-email/code-email-message.model.js';
import type { EmailRenderer } from '../../../application/ports/outbound/templates/code-email/email-renderer.port.js';
import type { RenderedEmail } from '../../../application/models/code-email/rendered-email.model.js';
import type { InvitationEmailMessage } from '../../../application/models/invitation-email/invitation-email-message.model.js';
import type { InvitationEmailRenderer } from '../../../application/ports/outbound/templates/invitation-email/invitation-email-renderer.port.js';
import type { SecurityEmailMessage } from '../../../application/models/security-email/security-email-message.model.js';
import type { SecurityEmailRenderer } from '../../../application/ports/outbound/templates/security-email/security-email-renderer.port.js';
import type { ActivityNoticeRenderer } from '../../../application/ports/outbound/templates/activity-notice/activity-notice-renderer.port.js';
import type { QuotaAlertEmailMessage } from '../../../application/models/quota-alert/quota-alert-email-message.model.js';
import type { QuotaAlertRenderer } from '../../../application/ports/outbound/templates/quota-alert/quota-alert-renderer.port.js';
import type { SalesRequestEmailMessage } from '../../../application/models/sales-request/sales-request-email-message.model.js';
import type { SalesRequestRenderer } from '../../../application/ports/outbound/templates/sales-request/sales-request-renderer.port.js';
import type { OrganizationDeletionEmailMessage } from '../../../application/models/organization-deletion/organization-deletion-email-message.model.js';
import type { OrganizationDeletionRenderer } from '../../../application/ports/outbound/templates/organization-deletion/organization-deletion-renderer.port.js';
import type { CodeEmailTemplate } from '../../../domain/value-objects/code-email/code-email-template.value-object.js';
import type { SecurityEmailTemplate } from '../../../domain/value-objects/security-email/security-email-template.value-object.js';
import { emailLocaleOf, type EmailLocale } from './email-locale.js';
import { invitationEmailContext } from './invitation-email-wording.js';
import {
  dayLabel,
  dayMonthLabel,
  delayLabel,
  securityEmailContext,
} from './security-email-wording.js';

/**
 * Type CompiledTemplate
 *
 * @description
 * A template precompiled by `scripts/build-email-templates.mjs` and turned into a function by the
 * Handlebars runtime. Strict: a value missing from the context throws.
 *
 * @type {(context: Readonly<Record<string, unknown>>) => string}
 */
type CompiledTemplate = (context: Readonly<Record<string, unknown>>) => string;

/**
 * Interface HandlebarsRuntime
 *
 * @description
 * The part of `handlebars/runtime` this adapter uses. The runtime ships without usable type
 * declarations (its `runtime.d.ts` exports nothing), hence this local description.
 */
interface HandlebarsRuntime {
  // #region Methods
  /**
   * Method create
   *
   * @description
   * An isolated environment, so no helper or partial registered elsewhere reaches the e-mails.
   *
   * @returns {HandlebarsRuntime} A new environment.
   */
  create(): HandlebarsRuntime;

  /**
   * Method template
   *
   * @description
   * Turns a precompiled specification into a template function. Throws when the specification was
   * precompiled by another major version of Handlebars.
   *
   * @param {unknown} specification - The precompiled specification.
   * @returns {CompiledTemplate} The template function.
   */
  template(specification: unknown): CompiledTemplate;
  // #endregion
}

/**
 * Interface CompiledEmail
 *
 * @description
 * The three precompiled parts of one template.
 */
interface CompiledEmail {
  // #region Properties
  /**
   * Property subject
   *
   * @description
   * Subject, plain text.
   *
   * @type {CompiledTemplate}
   * @readonly
   */
  readonly subject: CompiledTemplate;

  /**
   * Property html
   *
   * @description
   * HTML part compiled from MJML, values HTML-escaped.
   *
   * @type {CompiledTemplate}
   * @readonly
   */
  readonly html: CompiledTemplate;

  /**
   * Property text
   *
   * @description
   * Plain-text part.
   *
   * @type {CompiledTemplate}
   * @readonly
   */
  readonly text: CompiledTemplate;
  // #endregion
}

/**
 * Type TranslatedTemplate
 *
 * @description
 * A template written as files in each language: an English source (`html.mjml`, `text.hbs`,
 * `subject.hbs`) and its French translation (`html.fr.mjml`, `text.fr.hbs`, `subject.fr.hbs`),
 * compiled as `<name>` and `<name>.fr`.
 *
 * @type {CodeEmailTemplate | 'invitation' | SecurityEmailTemplate | OrganizationDeletionTemplate}
 */
type TranslatedTemplate =
  CodeEmailTemplate | 'invitation' | SecurityEmailTemplate | OrganizationDeletionTemplate;

/** The e-mails of the deletion of an organization to its owner, one per step. */
type OrganizationDeletionTemplate =
  'organization-deletion-scheduled' | 'organization-deletion-cancelled' | 'organization-deleted';

/**
 * Type TemplateName
 *
 * @description
 * The name of a compiled template: a template folder, or the French translation of a translated
 * one. The activity notice and the quota alert take their wording from the renderer instead.
 *
 * @type {TranslatedTemplate | `${TranslatedTemplate}.fr` | 'activity-notice' | 'quota-alert' | 'sales-request'}
 */
type TemplateName =
  | TranslatedTemplate
  | `${TranslatedTemplate}.fr`
  | 'activity-notice'
  | 'quota-alert'
  | 'sales-request';

/**
 * Constant TRANSLATED_TEMPLATES
 *
 * @description
 * The templates written in English with a French translation.
 *
 * @type {readonly TranslatedTemplate[]}
 */
const TRANSLATED_TEMPLATES: readonly TranslatedTemplate[] = [
  'email-verification',
  'sign-in',
  'email-change',
  'reauthentication',
  'invitation',
  'password-reset',
  'password-changed',
  'email-changed',
  'new-device',
  'deletion-scheduled',
  'deletion-cancelled',
  'two-step-enabled',
  'two-step-disabled',
  'authenticator-app-replaced',
  'backup-codes-regenerated',
  'security-key-added',
  'security-key-removed',
  'sign-in-provider-linked',
  'sign-in-provider-unlinked',
  'organization-deletion-scheduled',
  'organization-deletion-cancelled',
  'organization-deleted',
];

/**
 * Constant TEMPLATES
 *
 * @description
 * The templates the service needs, translations included; the start-up fails when the generated
 * module lacks one.
 *
 * @type {readonly TemplateName[]}
 */
const TEMPLATES: readonly TemplateName[] = [
  ...TRANSLATED_TEMPLATES,
  ...TRANSLATED_TEMPLATES.map((name: TranslatedTemplate): TemplateName => `${name}.fr`),
  'activity-notice',
  'quota-alert',
  'sales-request',
];

/** Text a template shows for a member of a sales request that is `null`. */
const NOT_GIVEN: string = 'Not given';

/**
 * Constant PARTS
 *
 * @description
 * The precompiled parts of every template.
 *
 * @type {readonly (keyof CompiledEmail)[]}
 */
const PARTS: readonly (keyof CompiledEmail)[] = ['subject', 'html', 'text'];

/**
 * Function loadGeneratedTemplates
 *
 * @description
 * Loads the precompiled templates copied next to this adapter by the Nest compiler.
 *
 * @returns {unknown} The module to validate before creating template functions.
 */
function loadGeneratedTemplates(): unknown {
  return createRequire(import.meta.url)('./generated/email-templates.js');
}

/**
 * Function isRecord
 *
 * @description
 * Whether a loaded value is a plain object, to read the generated module without trusting it.
 *
 * @param {unknown} value - The value.
 * @returns {boolean} Whether it is a non-null object.
 */
function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null;
}

/**
 * Names the UTC calendar month of a monthly allowance and the first day of the next month, when
 * Billing starts counting again from zero: `December 2026` and `January 1, 2027` in English,
 * the French form puts the day first, with a lowercase month name.
 */
function quotaPeriod(
  locale: EmailLocale,
  start: Date,
): { readonly month: string; readonly reset: string } {
  const month = new Intl.DateTimeFormat(locale, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  const next = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
  return {
    month: month.format(start),
    reset:
      locale === 'en'
        ? new Intl.DateTimeFormat('en', {
            month: 'long',
            day: 'numeric',
            year: 'numeric',
            timeZone: 'UTC',
          }).format(next)
        : `1er ${month.format(next)}`,
  };
}

/**
 * Class HandlebarsEmailRenderer
 *
 * @description
 * Renders the e-mails with the templates compiled at build time (cw-email-templates): MJML was
 * compiled to HTML and every part precompiled by Handlebars, so only `handlebars/runtime` runs
 * here. Templates are strict: a value missing from the context throws instead of leaving a gap in
 * the e-mail. The HTML part escapes the values it receives, such as the name of the recipient; the
 * subject and the text part are plain text.
 *
 * Every e-mail to a person is written in English, with a French translation used only when the
 * language tag of the message is French (`fr`, `fr-*`, `emailLocaleOf`). The French copy is the
 * one of the Emails artboard of the mockup, adapted to a 6-digit code for the code e-mails; the
 * e-mails the artboard lacks (the address-change code, the notice to the previous address, the
 * cancelled deletion, the changes of the two-step verification but its activation, the links of the
 * sign-in providers) are new copy in its style; the English copy is the source of both. The sales
 * e-mail is English only.
 */
export class HandlebarsEmailRenderer
  implements
    EmailRenderer,
    InvitationEmailRenderer,
    SecurityEmailRenderer,
    ActivityNoticeRenderer,
    QuotaAlertRenderer,
    SalesRequestRenderer,
    OrganizationDeletionRenderer
{
  // #region Properties
  /**
   * Property templates
   *
   * @description
   * The compiled templates, by name.
   *
   * @type {ReadonlyMap<TemplateName, CompiledEmail>}
   * @readonly
   */
  private readonly templates: ReadonlyMap<TemplateName, CompiledEmail>;

  /**
   * Property webAppUrl
   *
   * @description
   * Origin of the web application, for the links of the templates.
   *
   * @type {string}
   * @readonly
   */
  private readonly webAppUrl: string;
  // #endregion

  // #region Constructor
  /**
   * Constructor
   *
   * @description
   * Keeps templates already loaded by `load`.
   *
   * @param {ReadonlyMap<TemplateName, CompiledEmail>} templates - The compiled templates.
   * @param {string} webAppUrl - Origin of the web application, without a trailing slash.
   * @constructor
   */
  private constructor(templates: ReadonlyMap<TemplateName, CompiledEmail>, webAppUrl: string) {
    this.templates = templates;
    this.webAppUrl = webAppUrl;
  }
  // #endregion

  // #region Methods
  /**
   * Method load
   *
   * @description
   * Loads the generated module and turns each part into a template function, once, at start-up.
   *
   * @param {string} webAppUrl - Origin of the web application, without a trailing slash.
   * @param {() => unknown} loadTemplates - Loads the generated module. Tests can supply a loader.
   * @returns {Promise<HandlebarsEmailRenderer>} The renderer.
   * @throws {Error} When the module is missing (the templates were not compiled: run
   * `pnpm build`), or lacks a template or a part.
   */
  public static async load(
    webAppUrl: string,
    loadTemplates: () => unknown = loadGeneratedTemplates,
  ): Promise<HandlebarsEmailRenderer> {
    const runtime: HandlebarsRuntime = (
      createRequire(import.meta.url)('handlebars/runtime') as HandlebarsRuntime
    ).create();
    let loaded: unknown;
    try {
      loaded = await loadTemplates();
    } catch (error) {
      throw new Error(
        'The e-mail templates are not compiled: run `pnpm build` (or node scripts/build-email-templates.mjs).',
        { cause: error },
      );
    }
    const specifications: unknown = isRecord(loaded) ? loaded.emailTemplates : undefined;
    const templates: Map<TemplateName, CompiledEmail> = new Map<TemplateName, CompiledEmail>();
    for (const name of TEMPLATES) {
      const parts: unknown = isRecord(specifications) ? specifications[name] : undefined;
      if (!isRecord(parts) || PARTS.some((part) => !isRecord(parts[part]))) {
        throw new Error(`The compiled e-mail templates lack the template "${name}".`);
      }
      templates.set(name, {
        subject: runtime.template(parts.subject),
        html: runtime.template(parts.html),
        text: runtime.template(parts.text),
      });
    }
    return new HandlebarsEmailRenderer(templates, webAppUrl);
  }

  /**
   * Method renderCodeEmail
   *
   * @description
   * Renders a code e-mail in the language of the message: French for a French tag, English
   * otherwise. The code appears once in each part, grouped as `482 913`; the sign-in subject shows
   * it too, as the mockup does.
   *
   * @param {CodeEmailMessage} message - What the e-mail says.
   * @returns {RenderedEmail} The subject and the two parts.
   * @throws {Error} When the template is not loaded or a value is missing.
   */
  public renderCodeEmail(message: CodeEmailMessage): RenderedEmail {
    return this.renderTranslated(message.template, emailLocaleOf(message.language), {
      recipientName: message.recipientName,
      code: message.code.display(),
      validityMinutes: message.validityMinutes,
      webAppUrl: this.webAppUrl,
    });
  }

  /**
   * Method renderInvitationEmail
   *
   * @description
   * Renders the "Invitation" e-mail of the mockup in the language of the message (French for a
   * French tag, English otherwise): the inviter and the organization in the subject, the proposed
   * role and the expiry date in the preheader, the button to
   * `<web application>/invite/<invitationId>`. The names are escaped in the HTML part.
   *
   * @param {InvitationEmailMessage} message - What the e-mail says.
   * @returns {RenderedEmail} The subject and the two parts.
   * @throws {Error} When the template is not loaded or a value is missing.
   */
  public renderInvitationEmail(message: InvitationEmailMessage): RenderedEmail {
    const locale: EmailLocale = emailLocaleOf(message.language);
    return this.renderTranslated('invitation', locale, {
      ...invitationEmailContext(message, locale, this.webAppUrl),
    });
  }

  /**
   * Method renderSecurityEmail
   *
   * @description
   * Renders a security e-mail of the "Account and security" group in the language of the message
   * (French for a French tag, English otherwise): the template of its details, the rows "Device",
   * "IP address" and "Date" in the time zone of the account (Paris when unknown), the reset link
   * with its token in the fragment, the name of a security key. The values are escaped in the HTML
   * part.
   *
   * @param {SecurityEmailMessage} message - What the e-mail says.
   * @returns {RenderedEmail} The subject and the two parts.
   * @throws {Error} When the template is not loaded or a value is missing.
   */
  public renderSecurityEmail(message: SecurityEmailMessage): RenderedEmail {
    const locale: EmailLocale = emailLocaleOf(message.language);
    return this.renderTranslated(message.details.template, locale, {
      ...securityEmailContext(message, locale, this.webAppUrl),
    });
  }

  /**
   * Uses only a localized count and links to authenticated app pages. The copy is English, with the
   * French translation for an account whose language is French only.
   */
  public renderActivityNotice(language: string, count: number): RenderedEmail {
    const locale: EmailLocale = emailLocaleOf(language);
    const displayCount = new Intl.NumberFormat(locale).format(count);
    const wording =
      locale === 'en'
        ? {
            title: 'Your Cadenway activity',
            preview: `${displayCount} new ${count === 1 ? 'activity' : 'activities'} in Cadenway.`,
            openLabel: 'Open Cadenway',
            preferencesLabel: 'Manage notifications',
          }
        : {
            title: 'Votre activité Cadenway',
            preview: `${displayCount} ${count === 1 ? 'nouvelle activité' : 'nouvelles activités'} dans Cadenway.`,
            openLabel: 'Ouvrir Cadenway',
            preferencesLabel: 'Gérer mes notifications',
          };
    return this.render('activity-notice', {
      ...wording,
      language: locale,
      appUrl: `${this.webAppUrl}/home`,
      preferencesUrl: `${this.webAppUrl}/account/notifications`,
    });
  }

  /**
   * Renders the quota alert, with a short preheader apart from the reading and the link to
   * Organization › Quotas. The copy is English, with the French translation for an account whose language is French only. The
   * French seat and storage copy is the one this service always sent. The monthly allowances of
   * API calls and automation runs name the measured UTC month and the first day of the next one,
   * when the allowance starts again from zero.
   */
  public renderQuotaAlert({
    metric,
    thresholdPercent,
    used,
    limit,
    periodStart,
    language,
  }: QuotaAlertEmailMessage): RenderedEmail {
    const locale: EmailLocale = emailLocaleOf(language);
    if (metric === 'api-calls' || metric === 'automation-runs') {
      return this.renderMonthlyQuotaAlert(
        metric,
        thresholdPercent,
        used,
        limit,
        periodStart,
        locale,
      );
    }
    const storage = metric === 'storage';
    const format = new Intl.NumberFormat(locale === 'fr' ? 'fr-FR' : 'en');
    const percent = format.format(thresholdPercent);
    const usage = `${format.format(used)} ${locale === 'fr' ? 'sur' : 'of'} ${format.format(limit)}`;
    return this.renderQuota(
      locale,
      locale === 'fr'
        ? {
            title: storage ? 'Stockage presque plein' : 'Limite de sièges proche',
            preheader: storage
              ? `Stockage : ${usage} octets utilisés.`
              : `Sièges : ${usage} utilisés.`,
            summary: `${storage ? 'Le stockage' : 'Le nombre de sièges utilisés'} a atteint le seuil de ${percent} % pour votre organisation (${usage} ${storage ? 'octets' : 'sièges'}).`,
          }
        : {
            title: storage ? 'Storage almost full' : 'Seat limit almost reached',
            preheader: storage ? `Storage: ${usage} bytes used.` : `Seats: ${usage} in use.`,
            summary: `${storage ? 'Storage' : 'The number of seats in use'} has reached the ${percent}% threshold for your organization (${usage} ${storage ? 'bytes' : 'seats'}).`,
          },
    );
  }

  /**
   * Method renderSalesRequest
   *
   * @description
   * Renders the English e-mail to the sales team with every member of the request: a member that
   * is `null` reads "Not given", a missing seat quantity "No paid subscription", and the time is in
   * UTC. The requester's values, the message above all, are escaped in the HTML part.
   *
   * @param {SalesRequestEmailMessage} message - The request.
   * @returns {RenderedEmail} The subject and the two parts.
   * @throws {Error} When the template is not loaded or a value is missing.
   */
  public renderSalesRequest(message: SalesRequestEmailMessage): RenderedEmail {
    const format = new Intl.NumberFormat('en-US');
    return this.render('sales-request', {
      organizationId: message.organizationId,
      eventId: message.eventId,
      eventVersion: String(message.eventVersion),
      occurredAt: message.submittedAt.toISOString(),
      salesRequestId: message.salesRequestId,
      requesterType: message.requesterType,
      requesterId: message.requesterId,
      submittedAt: `${message.submittedAt.toISOString().slice(0, 16).replace('T', ' ')} UTC`,
      plan: message.plan,
      currentPlan: message.currentPlan,
      seatQuantity:
        message.seatQuantity === null
          ? 'No paid subscription'
          : format.format(message.seatQuantity),
      seatsInUse: format.format(message.seatsInUse),
      teamSize: message.teamSize === null ? NOT_GIVEN : format.format(message.teamSize),
      message: message.message ?? NOT_GIVEN,
      contactEmail: message.contactEmail ?? NOT_GIVEN,
      requesterEmail: message.requesterEmail ?? NOT_GIVEN,
      replyLine:
        message.replyTo === null
          ? 'The request carries no address to answer.'
          : `Reply to this e-mail to answer ${message.replyTo}.`,
    });
  }

  /**
   * Method renderOrganizationDeletion
   *
   * @description
   * Renders an e-mail of the deletion of an organization to its owner, new copy in the style of
   * "Account deletion" of the Emails artboard, in English or, for a French account, in French:
   * the scheduling with the day of the deletion in the owner's time zone, the delay and the
   * "Cancel deletion" button to the organization picker (`/organizations`); the cancellation,
   * which names the organization when its scheduling was seen; the final deletion. The name is
   * escaped in the HTML part.
   *
   * @param {OrganizationDeletionEmailMessage} message - What the e-mail says.
   * @returns {RenderedEmail} The subject and the two parts.
   * @throws {Error} When the template is not loaded or a value is missing.
   */
  public renderOrganizationDeletion(message: OrganizationDeletionEmailMessage): RenderedEmail {
    const locale: EmailLocale = emailLocaleOf(message.language);
    const organizationsUrl = `${this.webAppUrl}/organizations`;
    switch (message.kind) {
      case 'scheduled': {
        const deleteDayMonth = dayMonthLabel(message.deleteAt, message.timeZone, locale);
        return this.renderTranslated('organization-deletion-scheduled', locale, {
          organizationName: message.organizationName,
          deleteDate: dayLabel(message.deleteAt, message.timeZone, locale),
          deleteDayMonth,
          deleteDayMonthUpper: deleteDayMonth.toLocaleUpperCase(
            locale === 'fr' ? 'fr-FR' : 'en-US',
          ),
          delayLabel: delayLabel(message.scheduledAt, message.deleteAt, locale),
          cancelUrl: organizationsUrl,
        });
      }
      case 'cancelled': {
        const name = message.organizationName;
        const organizationLabel =
          locale === 'fr'
            ? name === null
              ? 'votre organisation'
              : `l’organisation « ${name} »`
            : name === null
              ? 'your organization'
              : `the organization “${name}”`;
        return this.renderTranslated('organization-deletion-cancelled', locale, {
          organizationLabel,
          organizationsUrl,
        });
      }
      case 'deleted':
        return this.renderTranslated('organization-deleted', locale, {
          organizationName: message.organizationName,
          organizationsUrl,
        });
    }
  }

  /**
   * Renders a monthly allowance alert. A crossing without its month, which the contract does not
   * allow for these metrics, still renders, without the month and the reset date.
   */
  private renderMonthlyQuotaAlert(
    metric: 'api-calls' | 'automation-runs',
    thresholdPercent: number,
    used: number,
    limit: number,
    periodStart: string | null,
    locale: EmailLocale,
  ): RenderedEmail {
    const number = new Intl.NumberFormat(locale);
    const start = periodStart === null ? null : new Date(periodStart);
    const period =
      start === null || Number.isNaN(start.getTime()) ? null : quotaPeriod(locale, start);
    const percent = number.format(thresholdPercent);
    const apiCalls = metric === 'api-calls';
    if (locale === 'en') {
      const usage = `${number.format(used)} of ${number.format(limit)}`;
      const label = apiCalls ? 'API calls' : 'automation runs';
      return this.renderQuota(locale, {
        title: apiCalls
          ? 'Monthly API calls almost used up'
          : 'Monthly automation runs almost used up',
        preheader: `${apiCalls ? 'API calls' : 'Automation runs'}: ${usage} used ${
          period === null ? 'this month' : `in ${period.month}`
        }.`,
        summary: `Your organization has passed ${percent}% of its ${label} for ${
          period?.month ?? 'this month'
        }: ${usage} used.${period === null ? '' : ` The allowance resets on ${period.reset}.`}`,
      });
    }
    const usage = `${number.format(used)} sur ${number.format(limit)}`;
    const usedWord = apiCalls ? 'utilisés' : 'utilisées';
    const label = apiCalls ? 'appels d’API' : 'exécutions d’automatisations';
    const ofMonth =
      period === null
        ? 'ce mois-ci'
        : `${/^[aeiou]/u.test(period.month) ? 'd’' : 'de '}${period.month}`;
    return this.renderQuota(locale, {
      title: apiCalls
        ? 'Appels d’API du mois presque épuisés'
        : 'Exécutions d’automatisations du mois presque épuisées',
      preheader: `${apiCalls ? 'Appels d’API' : 'Automatisations'} : ${usage} ${
        apiCalls ? 'utilisés' : 'exécutions'
      } ${period === null ? 'ce mois-ci' : `en ${period.month}`}.`,
      summary: `Votre organisation a dépassé ${percent} % de ses ${label} ${ofMonth} : ${usage} ${usedWord}.${
        period === null ? '' : ` Le quota repart de zéro le ${period.reset}.`
      }`,
    });
  }

  /**
   * Renders the quota alert template: its title as subject, a short preheader, the reading and the
   * links to Organization › Quotas and to the notification settings, in the given language.
   */
  private renderQuota(
    locale: EmailLocale,
    wording: { readonly title: string; readonly preheader: string; readonly summary: string },
  ): RenderedEmail {
    return this.render('quota-alert', {
      ...wording,
      language: locale,
      openLabel: locale === 'fr' ? 'Gérer les quotas' : 'Manage quotas',
      appUrl: `${this.webAppUrl}/org/quotas`,
      preferencesUrl: `${this.webAppUrl}/account/notifications`,
      preferencesLabel: locale === 'fr' ? 'Gérer mes notifications' : 'Manage notifications',
    });
  }

  /**
   * Method renderTranslated
   *
   * @description
   * Renders a translated template in a language: its English source, or its French translation.
   *
   * @param {TranslatedTemplate} name - The template.
   * @param {EmailLocale} locale - The language of the e-mail.
   * @param {Readonly<Record<string, unknown>>} context - Its values, worded in that language.
   * @returns {RenderedEmail} The subject and the two parts.
   * @throws {Error} When the template is not loaded or a value is missing.
   */
  private renderTranslated(
    name: TranslatedTemplate,
    locale: EmailLocale,
    context: Readonly<Record<string, unknown>>,
  ): RenderedEmail {
    return this.render(locale === 'fr' ? `${name}.fr` : name, context);
  }

  /**
   * Method render
   *
   * @description
   * Renders the three parts of a loaded template with one context.
   *
   * @param {TemplateName} name - The template.
   * @param {Readonly<Record<string, unknown>>} context - Its values.
   * @returns {RenderedEmail} The subject and the two parts.
   * @throws {Error} When the template is not loaded or a value is missing.
   */
  private render(name: TemplateName, context: Readonly<Record<string, unknown>>): RenderedEmail {
    const template: CompiledEmail | undefined = this.templates.get(name);
    if (template === undefined) {
      throw new Error(`The e-mail template "${name}" is not loaded.`);
    }
    return {
      subject: template.subject(context),
      html: template.html(context),
      text: template.text(context),
    };
  }
  // #endregion
}
