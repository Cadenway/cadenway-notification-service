import type { InvitationEmailMessage } from '../../../application/models/invitation-email/invitation-email-message.model.js';
import type { InvitationRole } from '../../../domain/value-objects/invitation-email/invitation-role.value-object.js';
import type { EmailLocale } from './email-locale.js';

/**
 * Interface InvitationEmailContext
 *
 * @description
 * The values of the "invitation" template, worded in the language of the e-mail: in French as the
 * "Invitation" e-mail of the Emails artboard of the mockup says them, or in English. Plain text: the
 * HTML part escapes them, the subject and the text part do not.
 */
export interface InvitationEmailContext {
  // #region Properties
  /**
   * Property inviterName
   *
   * @description
   * Full name of the inviter: "Hugo Durand".
   *
   * @type {string}
   * @readonly
   */
  readonly inviterName: string;

  /**
   * Property inviterFirstName
   *
   * @description
   * First word of the name of the inviter, for "Vous ne connaissez pas Hugo ?".
   *
   * @type {string}
   * @readonly
   */
  readonly inviterFirstName: string;

  /**
   * Property inviterInitials
   *
   * @description
   * Initials of the inviter in the header: "HD".
   *
   * @type {string}
   * @readonly
   */
  readonly inviterInitials: string;

  /**
   * Property organizationName
   *
   * @description
   * Name of the organization: "Atelier Nord".
   *
   * @type {string}
   * @readonly
   */
  readonly organizationName: string;

  /**
   * Property organizationInitials
   *
   * @description
   * Initials of the organization in the header: "AN".
   *
   * @type {string}
   * @readonly
   */
  readonly organizationInitials: string;

  /**
   * Property ofOrganization
   *
   * @description
   * The organization after "un membre" in French: "d’Atelier Nord", "de Studio Nord"; the name alone
   * in English.
   *
   * @type {string}
   * @readonly
   */
  readonly ofOrganization: string;

  /**
   * Property memberCountLabel
   *
   * @description
   * The member count of the header: "18 members", "1 member", "18 membres".
   *
   * @type {string}
   * @readonly
   */
  readonly memberCountLabel: string;

  /**
   * Property roleLabel
   *
   * @description
   * The proposed role: "Administrator", "Member" or "Guest", "Administrateur", "Membre" or
   * "Invité" in French.
   *
   * @type {string}
   * @readonly
   */
  readonly roleLabel: string;

  /**
   * Property expiryDate
   *
   * @description
   * The day the invitation expires, in Paris: "November 16, 2026", "16 novembre 2026".
   *
   * @type {string}
   * @readonly
   */
  readonly expiryDate: string;

  /**
   * Property invitationUrl
   *
   * @description
   * Target of the "Rejoindre" button: `<web application>/invite/<invitationId>`.
   *
   * @type {string}
   * @readonly
   */
  readonly invitationUrl: string;
  // #endregion
}

/**
 * Constant ROLE_LABELS
 *
 * @description
 * The names of the roles an invitation proposes, in each language: the English names of the role
 * select of the web application (Organization › Members), and the French ones of the mockup
 * (Organisation › Membres) and of the "Rôle proposé : Membre." of the "Invitation" e-mail.
 *
 * @type {Readonly<Record<EmailLocale, Readonly<Record<InvitationRole, string>>>>}
 */
const ROLE_LABELS: Readonly<Record<EmailLocale, Readonly<Record<InvitationRole, string>>>> = {
  en: { admin: 'Administrator', member: 'Member', guest: 'Guest' },
  fr: { admin: 'Administrateur', member: 'Membre', guest: 'Invité' },
};

/**
 * Constant TIME_ZONE
 *
 * @description
 * Time zone of the dates of the e-mail. The invitee may have no account, so no time zone of their
 * own: the e-mail uses Paris, the time zone of the mockup ("heure de Paris") and of every example
 * account.
 *
 * @type {string}
 */
const TIME_ZONE: string = 'Europe/Paris';

/**
 * Constant DATE_PARTS
 *
 * @description
 * Formats the day, month and year of an instant in Paris, in French: "16 novembre 2026".
 *
 * @type {Intl.DateTimeFormat}
 */
const DATE_PARTS: Intl.DateTimeFormat = new Intl.DateTimeFormat('fr-FR', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: TIME_ZONE,
});

/**
 * Constant ENGLISH_DATE
 *
 * @description
 * Formats the day, month and year of an instant in Paris, in English: "November 16, 2026".
 *
 * @type {Intl.DateTimeFormat}
 */
const ENGLISH_DATE: Intl.DateTimeFormat = new Intl.DateTimeFormat('en-US', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: TIME_ZONE,
});

/**
 * Constant COUNTS
 *
 * @description
 * Formats a whole number in each language: "1,200" in English, "1 200" in French, with the narrow
 * no-break space between thousands.
 *
 * @type {Readonly<Record<EmailLocale, Intl.NumberFormat>>}
 */
const COUNTS: Readonly<Record<EmailLocale, Intl.NumberFormat>> = {
  en: new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }),
  fr: new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }),
};

/**
 * Constant ELIDING
 *
 * @description
 * First letters before which "de" is elided to "d’": the vowels and "y", with or without accent.
 * A name starting with "h" keeps "de", since the e-mail cannot tell a mute "h" from an aspirated
 * one.
 *
 * @type {RegExp}
 */
const ELIDING: RegExp = /^[aàâäeéèêëiîïoôöuùûüyÿæœ]/iu;

/**
 * Function wordsOf
 *
 * @description
 * The words of a name, split on spaces.
 *
 * @param {string} name - The name.
 * @returns {readonly string[]} Its words, without empty ones.
 */
function wordsOf(name: string): readonly string[] {
  return name.split(/\s+/u).filter((word) => word !== '');
}

/**
 * Function frenchDate
 *
 * @description
 * The day of an instant in Paris, in French, with "1er" for the first of the month as French
 * writes it: "16 novembre 2026", "1er décembre 2026".
 *
 * @param {Date} instant - The instant.
 * @returns {string} The day, month and year.
 */
export function frenchDate(instant: Date): string {
  const parts: readonly Intl.DateTimeFormatPart[] = DATE_PARTS.formatToParts(instant);
  return parts
    .map((part) => (part.type === 'day' && part.value === '1' ? '1er' : part.value))
    .join('');
}

/**
 * Function initialsOf
 *
 * @description
 * The initials of a name as the mockup computes them for an organization without a logo: the
 * first letter of its first two words, in capitals ("Atelier Nord" gives "AN", "Lumen" gives "L").
 *
 * @param {string} name - The name.
 * @returns {string} Its initials, empty for an empty name.
 */
export function initialsOf(name: string): string {
  return wordsOf(name)
    .slice(0, 2)
    .map((word) => (Array.from(word)[0] ?? '').toLocaleUpperCase('fr-FR'))
    .join('');
}

/**
 * Function firstNameOf
 *
 * @description
 * The first word of a full name, as the mockup says "Vous ne connaissez pas Hugo ?" for Hugo
 * Durand.
 *
 * @param {string} name - The full name.
 * @returns {string} Its first word, or the name itself when it has none.
 */
export function firstNameOf(name: string): string {
  return wordsOf(name)[0] ?? name;
}

/**
 * Function ofOrganization
 *
 * @description
 * The organization introduced by "de", elided before a vowel as French requires: "d’Atelier Nord"
 * (the footer of the mockup), "de Studio Nord".
 *
 * @param {string} name - Name of the organization.
 * @returns {string} "d’" or "de " followed by the name.
 */
export function ofOrganization(name: string): string {
  return ELIDING.test(name) ? `d’${name}` : `de ${name}`;
}

/**
 * Function memberCountLabel
 *
 * @description
 * The member count of the header of the e-mail: "18 members", "1 member", or "18 membres",
 * "1 membre" in French. The space count of the mockup ("· 6 espaces") is left out: the event does
 * not carry it.
 *
 * @param {number} count - Members that take a seat.
 * @param {EmailLocale} locale - Language of the e-mail.
 * @returns {string} The count and its noun.
 */
export function memberCountLabel(count: number, locale: EmailLocale): string {
  const noun: string =
    locale === 'fr' ? (count === 1 ? 'membre' : 'membres') : count === 1 ? 'member' : 'members';
  return `${COUNTS[locale].format(count)} ${noun}`;
}

/**
 * Function roleLabel
 *
 * @description
 * The name of a proposed role in the language of the e-mail.
 *
 * @param {InvitationRole} role - The role.
 * @param {EmailLocale} locale - Language of the e-mail.
 * @returns {string} Its label.
 */
export function roleLabel(role: InvitationRole, locale: EmailLocale): string {
  return ROLE_LABELS[locale][role];
}

/**
 * Function expiryDateLabel
 *
 * @description
 * The day an invitation expires, in Paris, in the language of the e-mail: "November 16, 2026" in
 * English, "16 novembre 2026" ("1er décembre 2026") in French.
 *
 * @param {Date} instant - When the invitation expires.
 * @param {EmailLocale} locale - Language of the e-mail.
 * @returns {string} The day, month and year.
 */
export function expiryDateLabel(instant: Date, locale: EmailLocale): string {
  return locale === 'fr' ? frenchDate(instant) : ENGLISH_DATE.format(instant);
}

/**
 * Function invitationEmailContext
 *
 * @description
 * Words an invitation message for the "invitation" template, in the language of the e-mail.
 *
 * @param {InvitationEmailMessage} message - What the e-mail says.
 * @param {EmailLocale} locale - Language of the e-mail.
 * @param {string} webAppUrl - Origin of the web application, without a trailing slash.
 * @returns {InvitationEmailContext} The values of the template.
 */
export function invitationEmailContext(
  message: InvitationEmailMessage,
  locale: EmailLocale,
  webAppUrl: string,
): InvitationEmailContext {
  return {
    inviterName: message.inviterName,
    inviterFirstName: firstNameOf(message.inviterName),
    inviterInitials: initialsOf(message.inviterName),
    organizationName: message.organizationName,
    organizationInitials: initialsOf(message.organizationName),
    ofOrganization:
      locale === 'fr' ? ofOrganization(message.organizationName) : message.organizationName,
    memberCountLabel: memberCountLabel(message.memberCount, locale),
    roleLabel: roleLabel(message.role, locale),
    expiryDate: expiryDateLabel(message.expiresAt, locale),
    invitationUrl: `${webAppUrl}/invite/${encodeURIComponent(message.invitationId)}`,
  };
}
