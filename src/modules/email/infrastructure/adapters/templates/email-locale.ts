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
 * Function emailLocaleOf
 *
 * @description
 * The language of an e-mail from the BCP 47 tag its event or its caller gives: French for `fr`
 * and any `fr-*` tag (`fr-FR`, `fr-CA`), whatever its case; English for any other tag, an empty
 * or malformed one included.
 *
 * @param {string} language - BCP 47 tag of the recipient's account, or of the e-mail.
 * @returns {EmailLocale} `fr` for a French tag, else `en`.
 */
export function emailLocaleOf(language: string): EmailLocale {
  return language.trim().toLowerCase().split('-', 1)[0] === 'fr' ? 'fr' : 'en';
}
