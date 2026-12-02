/**
 * Type EmailLocale
 *
 * @description
 * The languages an e-mail is written in: English, the default, and French.
 *
 * @type {'en' | 'fr'}
 */
export type EmailLocale = 'en' | 'fr';

/**
 * Constant FRENCH_TAG
 *
 * @description
 * A well-formed French BCP 47 tag: the primary subtag `fr`, then any subtags of 1 to 8 letters or
 * digits, each after one hyphen.
 *
 * @type {RegExp}
 */
const FRENCH_TAG: RegExp = /^fr(?:-[a-z0-9]{1,8})*$/iu;

/**
 * Function emailLocaleOf
 *
 * @description
 * The language of an e-mail from the BCP 47 tag its event or its caller gives: French for a
 * well-formed French tag, `fr` followed by subtags of 1 to 8 letters or digits (`fr-FR`, `fr-CA`,
 * `fr-Latn-BE`), whatever its case; English for any other tag, an empty or malformed one included
 * (`fr-`, `fr--CA`, `fr_FR`).
 *
 * @param {string} language - BCP 47 tag of the recipient's account, or of the e-mail.
 * @returns {EmailLocale} `fr` for a French tag, else `en`.
 */
export function emailLocaleOf(language: string): EmailLocale {
  return FRENCH_TAG.test(language.trim()) ? 'fr' : 'en';
}
