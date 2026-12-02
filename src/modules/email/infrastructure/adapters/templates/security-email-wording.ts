import type { SecurityEmailClient } from '../../../application/models/security-email/security-email-client.model.js';
import type { SecurityEmailMessage } from '../../../application/models/security-email/security-email-message.model.js';
import type { PasswordChangeMethod } from '../../../domain/value-objects/security-email/password-change-method.value-object.js';
import type { SignInProvider } from '../../../domain/value-objects/security-email/sign-in-provider.value-object.js';
import type { EmailLocale } from './email-locale.js';

/**
 * Type SecurityEmailContext
 *
 * @description
 * The values of a security template, worded in the language of the e-mail: in French as the
 * "Compte et sécurité" e-mails of the Emails artboard say them, or in English. Plain text: the
 * HTML part escapes them, the subject and the text part do not.
 *
 * @type {Readonly<Record<string, string | number>>}
 */
export type SecurityEmailContext = Readonly<Record<string, string | number>>;

/**
 * Constant PARIS
 *
 * @description
 * Time zone of the mockup ("heure de Paris") and of every example account, used when the time
 * zone of the event is unknown to the runtime.
 *
 * @type {string}
 */
const PARIS: string = 'Europe/Paris';

/**
 * Constant DAY_MS
 *
 * @description
 * One day, in milliseconds.
 *
 * @type {number}
 */
const DAY_MS: number = 86_400_000;

/**
 * Interface DeviceTypeLabel
 *
 * @description
 * How a row names a device type alone ("Mobile") and after a browser ("Firefox sur un mobile").
 */
interface DeviceTypeLabel {
  // #region Properties
  /**
   * Property alone
   *
   * @description
   * The device type when nothing else is known: "Computer", "Ordinateur".
   *
   * @type {string}
   * @readonly
   */
  readonly alone: string;

  /**
   * Property after
   *
   * @description
   * The device type after a browser: "a computer", "un ordinateur".
   *
   * @type {string}
   * @readonly
   */
  readonly after: string;
  // #endregion
}

/**
 * Interface SecurityWords
 *
 * @description
 * The words of the values of a security template in one language.
 */
interface SecurityWords {
  // #region Properties
  /**
   * Property deviceTypes
   *
   * @description
   * The device types of the contract. Any other type, `unknown` included, has no label. A map, so
   * that no key of `Object.prototype` reads as a type.
   *
   * @type {ReadonlyMap<string, DeviceTypeLabel>}
   * @readonly
   */
  readonly deviceTypes: ReadonlyMap<string, DeviceTypeLabel>;

  /**
   * Property on
   *
   * @description
   * The word between a browser and its system: "on", "sur".
   *
   * @type {string}
   * @readonly
   */
  readonly on: string;

  /**
   * Property unknownBrowser
   *
   * @description
   * A browser identity-service could not read.
   *
   * @type {string}
   * @readonly
   */
  readonly unknownBrowser: string;

  /**
   * Property unknownDevice
   *
   * @description
   * A device of which nothing is known.
   *
   * @type {string}
   * @readonly
   */
  readonly unknownDevice: string;

  /**
   * Property unknownIpAddress
   *
   * @description
   * What the row of the IP address says when the event holds no showable address.
   *
   * @type {string}
   * @readonly
   */
  readonly unknownIpAddress: string;
  // #endregion
}

/**
 * Constant WORDS
 *
 * @description
 * The words of the values of the security templates, by language.
 *
 * @type {Readonly<Record<EmailLocale, SecurityWords>>}
 */
const WORDS: Readonly<Record<EmailLocale, SecurityWords>> = {
  en: {
    deviceTypes: new Map<string, DeviceTypeLabel>([
      ['desktop', { alone: 'Computer', after: 'a computer' }],
      ['mobile', { alone: 'Phone', after: 'a phone' }],
      ['tablet', { alone: 'Tablet', after: 'a tablet' }],
    ]),
    on: 'on',
    unknownBrowser: 'Unknown browser',
    unknownDevice: 'Unknown device',
    unknownIpAddress: 'Unknown address',
  },
  fr: {
    deviceTypes: new Map<string, DeviceTypeLabel>([
      ['desktop', { alone: 'Ordinateur', after: 'un ordinateur' }],
      ['mobile', { alone: 'Mobile', after: 'un mobile' }],
      ['tablet', { alone: 'Tablette', after: 'une tablette' }],
    ]),
    on: 'sur',
    unknownBrowser: 'Navigateur inconnu',
    unknownDevice: 'Appareil inconnu',
    unknownIpAddress: 'Adresse inconnue',
  },
};

/**
 * Constant BACKUP_CODE_COUNT
 *
 * @description
 * Backup codes a setup or a regeneration gives, the most an account holds (`backupCodesRemaining`
 * of `user.two-step-verification-changed.v1`, "7 codes inutilisés sur 10" of Compte › Sécurité et
 * connexion).
 *
 * @type {number}
 */
const BACKUP_CODE_COUNT: number = 10;

/**
 * Constant PROVIDER_NAMES
 *
 * @description
 * The name of each sign-in provider, as the sign-in screen and "Fournisseurs de connexion" write
 * it, the same in both languages.
 *
 * @type {Readonly<Record<SignInProvider, string>>}
 */
const PROVIDER_NAMES: Readonly<Record<SignInProvider, string>> = {
  google: 'Google',
  github: 'GitHub',
  microsoft: 'Microsoft',
  gitlab: 'GitLab',
};

/**
 * Interface ZonedParts
 *
 * @description
 * The parts of an instant in a time zone, in the language of the e-mail.
 */
interface ZonedParts {
  // #region Properties
  /**
   * Property day
   *
   * @description
   * Day of the month, "1er" for the first in French: "9", "1er".
   *
   * @type {string}
   * @readonly
   */
  readonly day: string;

  /**
   * Property month
   *
   * @description
   * Name of the month: "November", "novembre".
   *
   * @type {string}
   * @readonly
   */
  readonly month: string;

  /**
   * Property year
   *
   * @description
   * Year: "2026".
   *
   * @type {string}
   * @readonly
   */
  readonly year: string;

  /**
   * Property time
   *
   * @description
   * Hours and minutes: "8:42 AM" in English, "08:42" on 24 hours in French.
   *
   * @type {string}
   * @readonly
   */
  readonly time: string;

  /**
   * Property zone
   *
   * @description
   * The time zone as the e-mail names it: "Paris time" or "heure de Paris" for Paris, as the
   * mockup, else the offset at that instant ("UTC−5", "UTC").
   *
   * @type {string}
   * @readonly
   */
  readonly zone: string;
  // #endregion
}

/**
 * Function canonicalZone
 *
 * @description
 * The canonical name of a time zone the runtime knows, or Paris for an unknown one: the contract
 * gives a free IANA name of at most 64 characters, and an e-mail is never held back for it.
 *
 * @param {string} timeZone - Time zone of the event.
 * @returns {string} A time zone the runtime formats.
 */
function canonicalZone(timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('fr-FR', { timeZone }).resolvedOptions().timeZone;
  } catch {
    return PARIS;
  }
}

/**
 * Function zonedParts
 *
 * @description
 * The parts of an instant in a time zone, Paris when the zone is unknown, in the language of the
 * e-mail.
 *
 * @param {Date} instant - The instant.
 * @param {string} timeZone - Time zone of the event.
 * @param {EmailLocale} locale - Language of the e-mail.
 * @returns {ZonedParts} Its parts.
 */
function zonedParts(instant: Date, timeZone: string, locale: EmailLocale): ZonedParts {
  const zone: string = canonicalZone(timeZone);
  const parts: readonly Intl.DateTimeFormatPart[] = new Intl.DateTimeFormat(
    locale === 'fr' ? 'fr-FR' : 'en-US',
    {
      timeZone: zone,
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      hour: locale === 'fr' ? '2-digit' : 'numeric',
      minute: '2-digit',
      hourCycle: locale === 'fr' ? 'h23' : 'h12',
    },
  ).formatToParts(instant);
  const part = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((candidate) => candidate.type === type)?.value ?? '';
  // The offset as French writes it in both languages, "UTC−5": English would write "GMT-5".
  const offset: string =
    new Intl.DateTimeFormat('fr-FR', { timeZone: zone, timeZoneName: 'shortOffset' })
      .formatToParts(instant)
      .find((candidate) => candidate.type === 'timeZoneName')?.value ?? '';
  const paris: string = locale === 'fr' ? 'heure de Paris' : 'Paris time';
  return {
    day: locale === 'fr' && part('day') === '1' ? '1er' : part('day'),
    month: part('month'),
    year: part('year'),
    time:
      locale === 'fr'
        ? `${part('hour')}:${part('minute')}`
        : `${part('hour')}:${part('minute')} ${part('dayPeriod')}`,
    zone: zone === PARIS ? paris : offset === 'UTC+0' ? 'UTC' : offset,
  };
}

/**
 * Function dateTimeLabel
 *
 * @description
 * The row "Date" of a security e-mail, in the time zone of the account, with the zone named as the
 * mockup does for Paris and by its offset elsewhere: "November 9, 2026 at 2:07 PM (Paris time)",
 * "9 novembre 2026 à 14:07 (heure de Paris)", "9 novembre 2026 à 08:07 (UTC−5)".
 *
 * @param {Date} instant - The instant.
 * @param {string} timeZone - Time zone of the account; Paris when unknown.
 * @param {EmailLocale} locale - Language of the e-mail.
 * @returns {string} The date, time and zone.
 */
export function dateTimeLabel(instant: Date, timeZone: string, locale: EmailLocale): string {
  const parts: ZonedParts = zonedParts(instant, timeZone, locale);
  return locale === 'fr'
    ? `${parts.day} ${parts.month} ${parts.year} à ${parts.time} (${parts.zone})`
    : `${parts.month} ${parts.day}, ${parts.year} at ${parts.time} (${parts.zone})`;
}

/**
 * Function shortDateTimeLabel
 *
 * @description
 * The date of the preheader of "Nouvelle connexion", without the year: "November 9 at 8:42 AM",
 * "9 novembre à 08:42".
 *
 * @param {Date} instant - The instant.
 * @param {string} timeZone - Time zone of the account; Paris when unknown.
 * @param {EmailLocale} locale - Language of the e-mail.
 * @returns {string} The day, month and time.
 */
export function shortDateTimeLabel(instant: Date, timeZone: string, locale: EmailLocale): string {
  const parts: ZonedParts = zonedParts(instant, timeZone, locale);
  return locale === 'fr'
    ? `${parts.day} ${parts.month} à ${parts.time}`
    : `${parts.month} ${parts.day} at ${parts.time}`;
}

/**
 * Function dayLabel
 *
 * @description
 * A day in the time zone of the account: "December 9, 2026", "9 décembre 2026", "1er janvier 2027".
 *
 * @param {Date} instant - The instant.
 * @param {string} timeZone - Time zone of the account; Paris when unknown.
 * @param {EmailLocale} locale - Language of the e-mail.
 * @returns {string} The day, month and year.
 */
export function dayLabel(instant: Date, timeZone: string, locale: EmailLocale): string {
  const parts: ZonedParts = zonedParts(instant, timeZone, locale);
  return locale === 'fr'
    ? `${parts.day} ${parts.month} ${parts.year}`
    : `${parts.month} ${parts.day}, ${parts.year}`;
}

/**
 * Function dayMonthLabel
 *
 * @description
 * A day without its year, as the heading of "Suppression du compte" says it: "December 9",
 * "9 décembre".
 *
 * @param {Date} instant - The instant.
 * @param {string} timeZone - Time zone of the account; Paris when unknown.
 * @param {EmailLocale} locale - Language of the e-mail.
 * @returns {string} The day and month.
 */
export function dayMonthLabel(instant: Date, timeZone: string, locale: EmailLocale): string {
  const parts: ZonedParts = zonedParts(instant, timeZone, locale);
  return locale === 'fr' ? `${parts.day} ${parts.month}` : `${parts.month} ${parts.day}`;
}

/**
 * Function delayLabel
 *
 * @description
 * How long until the deletion, in whole days and at least one: "30 days", "1 day", "30 jours".
 *
 * @param {Date} from - When the deletion was scheduled.
 * @param {Date} to - When the account will be deleted.
 * @param {EmailLocale} locale - Language of the e-mail.
 * @returns {string} The delay and its noun.
 */
export function delayLabel(from: Date, to: Date, locale: EmailLocale): string {
  const days: number = Math.max(1, Math.round((to.getTime() - from.getTime()) / DAY_MS));
  if (locale === 'fr') {
    return `${String(days)} ${days === 1 ? 'jour' : 'jours'}`;
  }
  return `${String(days)} ${days === 1 ? 'day' : 'days'}`;
}

/**
 * Function operatingSystemOf
 *
 * @description
 * The operating system with its version when the event tells it: "Windows", "iOS 18.1".
 *
 * @param {string} os - Name of the operating system.
 * @param {string | null} version - Its version, or `null`.
 * @returns {string} The name and version.
 */
function operatingSystemOf(os: string, version: string | null): string {
  return version === null ? os : `${os} ${version}`;
}

/**
 * Function deviceLabel
 *
 * @description
 * The row of the device: the browser on the operating system, as "Firefox sur Windows 11" in the
 * mockup ("Firefox on Windows 11" in English), without the version of the browser the mockup does
 * not show. When identity-service could not read a part of the `User-Agent`, the row says what is
 * known: "Firefox on a phone", "Unknown browser on Windows", "Tablet", or "Unknown device".
 *
 * @param {SecurityEmailClient} client - The browser of the event.
 * @param {EmailLocale} locale - Language of the e-mail.
 * @returns {string} The device.
 */
export function deviceLabel(client: SecurityEmailClient, locale: EmailLocale): string {
  const words: SecurityWords = WORDS[locale];
  const type: DeviceTypeLabel | undefined = words.deviceTypes.get(client.deviceType);
  if (client.browser !== null && client.os !== null) {
    return `${client.browser} ${words.on} ${operatingSystemOf(client.os, client.osVersion)}`;
  }
  if (client.browser !== null) {
    return type === undefined ? client.browser : `${client.browser} ${words.on} ${type.after}`;
  }
  if (client.os !== null) {
    return `${words.unknownBrowser} ${words.on} ${operatingSystemOf(client.os, client.osVersion)}`;
  }
  return type?.alone ?? words.unknownDevice;
}

/**
 * Function subjectDevice
 *
 * @description
 * The device of the subject of "Nouvelle connexion depuis Safari sur iPhone": the browser and the
 * operating system without versions, or empty when either is unknown, in which case the template
 * falls back on a subject without device.
 *
 * @param {SecurityEmailClient} client - The browser of the event.
 * @param {EmailLocale} locale - Language of the e-mail.
 * @returns {string} "Safari on iOS", "Safari sur iOS", or empty.
 */
export function subjectDevice(client: SecurityEmailClient, locale: EmailLocale): string {
  return client.browser !== null && client.os !== null
    ? `${client.browser} ${WORDS[locale].on} ${client.os}`
    : '';
}

/**
 * Function closedSessionsLabel
 *
 * @description
 * What the "Mot de passe modifié" e-mail says of the closed sessions, after "For your security, "
 * or "Par sécurité, ", from what actually happened instead of the mockup's fixed "vos 3 autres
 * sessions ont été fermées" (decision 3 of the account security brief): a change keeps every
 * session, a reset closes the other sessions unless the person unticked "Fermer mes autres
 * sessions". Empty when none was closed, in which case the template says the other sessions stay
 * open, the wording of the reset screen.
 *
 * @param {PasswordChangeMethod} method - How the password changed.
 * @param {number} closedSessionCount - Sessions the change closed.
 * @param {EmailLocale} locale - Language of the e-mail.
 * @returns {string} The closed sessions, or empty.
 */
export function closedSessionsLabel(
  method: PasswordChangeMethod,
  closedSessionCount: number,
  locale: EmailLocale,
): string {
  if (method === 'change' || closedSessionCount < 1) {
    return '';
  }
  if (locale === 'fr') {
    return closedSessionCount === 1
      ? 'votre autre session a été fermée'
      : `vos ${String(closedSessionCount)} autres sessions ont été fermées`;
  }
  return closedSessionCount === 1
    ? 'your other session was closed'
    : `your ${String(closedSessionCount)} other sessions were closed`;
}

/**
 * Function generatedCodesLabel
 *
 * @description
 * The row of the backup codes of "Vérification en deux étapes activée", from the backup codes the
 * event counts: "10 codes generated", or "10 codes générés" as the mockup says it, singular below
 * two in French as French counts, and for one in English.
 *
 * @param {number} count - Backup codes not used yet (`backupCodesRemaining`).
 * @param {EmailLocale} locale - Language of the e-mail.
 * @returns {string} The count and its words.
 */
export function generatedCodesLabel(count: number, locale: EmailLocale): string {
  if (locale === 'fr') {
    return count < 2 ? `${String(count)} code généré` : `${String(count)} codes générés`;
  }
  return count === 1 ? '1 code generated' : `${String(count)} codes generated`;
}

/**
 * Function unusedCodesLabel
 *
 * @description
 * The row of the backup codes of the regenerated codes, the wording of the row "Backup codes" of
 * Account › Security and sign-in: "7 unused codes out of 10", "7 codes inutilisés sur 10".
 *
 * @param {number} count - Backup codes not used yet (`backupCodesRemaining`).
 * @param {EmailLocale} locale - Language of the e-mail.
 * @returns {string} The count, its words and the total.
 */
export function unusedCodesLabel(count: number, locale: EmailLocale): string {
  if (locale === 'fr') {
    const codes: string = count < 2 ? 'code inutilisé' : 'codes inutilisés';
    return `${String(count)} ${codes} sur ${String(BACKUP_CODE_COUNT)}`;
  }
  const codes: string = count === 1 ? 'unused code' : 'unused codes';
  return `${String(count)} ${codes} out of ${String(BACKUP_CODE_COUNT)}`;
}

/**
 * Function clientValues
 *
 * @description
 * The values of the rows of the device, the IP address and the date.
 *
 * @param {SecurityEmailClient} client - The browser of the event.
 * @param {Date} occurredAt - When the fact happened.
 * @param {string} timeZone - Time zone of the account.
 * @param {EmailLocale} locale - Language of the e-mail.
 * @returns {SecurityEmailContext} The three values.
 */
function clientValues(
  client: SecurityEmailClient,
  occurredAt: Date,
  timeZone: string,
  locale: EmailLocale,
): SecurityEmailContext {
  return {
    deviceLabel: deviceLabel(client, locale),
    ipAddress: client.ipAddress ?? WORDS[locale].unknownIpAddress,
    dateLabel: dateTimeLabel(occurredAt, timeZone, locale),
  };
}

/**
 * Function securityEmailContext
 *
 * @description
 * Words a security message for its template, in the language of the e-mail. The links point to
 * the web application: the reset page with the token in the fragment (`/reset#token=…`, so that no
 * server receives or logs it), the forgotten-password page (`/forgot`), the sessions and the
 * two-step verification (`/account/security`, Compte › Sécurité et connexion) and the profile
 * (`/account`), the paths of the Emails artboard and of the contracts. The two-step e-mails link
 * to `/account/security` only: the backup codes are shown once, when they are generated, so no
 * link promises to show them again. An empty `securityKeyName` makes the key e-mails name no key.
 * The e-mails of a sign-in provider link to `/account/security` too, where "Fournisseurs de
 * connexion" lists the links; an empty `providerName` names the provider generically and an empty
 * `accountLabel` names no provider account.
 *
 * @param {SecurityEmailMessage} message - What the e-mail says.
 * @param {EmailLocale} locale - Language of the e-mail.
 * @param {string} webAppUrl - Origin of the web application, without a trailing slash.
 * @returns {SecurityEmailContext} The values of the template.
 */
export function securityEmailContext(
  message: SecurityEmailMessage,
  locale: EmailLocale,
  webAppUrl: string,
): SecurityEmailContext {
  const details: SecurityEmailMessage['details'] = message.details;
  const sessionsUrl: string = `${webAppUrl}/account/security`;
  const rows = (client: SecurityEmailClient): SecurityEmailContext =>
    clientValues(client, message.occurredAt, message.timeZone, locale);
  switch (details.template) {
    case 'password-reset':
      return {
        ...rows(details.client),
        recipientEmail: message.recipientEmail,
        resetUrl: `${webAppUrl}/reset#token=${encodeURIComponent(details.token.reveal())}`,
        validityMinutes: message.validityMinutes,
      };
    case 'password-changed':
      return {
        ...rows(details.client),
        sessionsClosed: closedSessionsLabel(details.method, details.closedSessionCount, locale),
        secureAccountUrl: `${webAppUrl}/forgot`,
      };
    case 'email-changed':
      return {
        ...rows(details.client),
        newEmail: details.newEmail,
        sessionsUrl,
      };
    case 'new-device':
      return {
        ...rows(details.client),
        subjectDevice: subjectDevice(details.client, locale),
        shortDateLabel: shortDateTimeLabel(message.occurredAt, message.timeZone, locale),
        sessionsUrl,
      };
    case 'deletion-scheduled': {
      const deleteDayMonth: string = dayMonthLabel(details.deleteAt, message.timeZone, locale);
      return {
        deleteDate: dayLabel(details.deleteAt, message.timeZone, locale),
        deleteDayMonth,
        deleteDayMonthUpper: deleteDayMonth.toLocaleUpperCase(locale === 'fr' ? 'fr-FR' : 'en-US'),
        delayLabel: delayLabel(message.occurredAt, details.deleteAt, locale),
        cancelUrl: `${webAppUrl}/account`,
      };
    }
    case 'deletion-cancelled':
      return {
        ...rows(details.client),
        sessionsUrl,
      };
    case 'two-step-enabled':
      return {
        ...rows(details.client),
        backupCodesLabel: generatedCodesLabel(details.backupCodesRemaining, locale),
        securityUrl: sessionsUrl,
      };
    case 'backup-codes-regenerated':
      return {
        ...rows(details.client),
        backupCodesLabel: unusedCodesLabel(details.backupCodesRemaining, locale),
        securityUrl: sessionsUrl,
      };
    case 'two-step-disabled':
    case 'authenticator-app-replaced':
      return {
        ...rows(details.client),
        securityUrl: sessionsUrl,
      };
    case 'security-key-added':
    case 'security-key-removed':
      return {
        ...rows(details.client),
        securityKeyName: details.securityKeyName ?? '',
        securityUrl: sessionsUrl,
      };
    case 'sign-in-provider-linked':
    case 'sign-in-provider-unlinked':
      return {
        ...rows(details.client),
        providerName: details.provider === null ? '' : PROVIDER_NAMES[details.provider],
        accountLabel: details.accountLabel ?? '',
        securityUrl: sessionsUrl,
      };
  }
}
