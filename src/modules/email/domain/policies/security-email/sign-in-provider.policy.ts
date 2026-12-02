import type { SignInProvider } from '../../value-objects/security-email/sign-in-provider.value-object.js';

/**
 * Constant SIGN_IN_PROVIDERS
 *
 * @description
 * The providers the `SignInProvider` schema of identity-service names today ("`google`, `github`,
 * `microsoft` or `gitlab` today", `asyncapi/identity-service.yaml`).
 *
 * @type {readonly SignInProvider[]}
 */
const SIGN_IN_PROVIDERS: readonly SignInProvider[] = ['google', 'github', 'microsoft', 'gitlab'];

/**
 * Constant USERNAME_PATTERN
 *
 * @description
 * What the username of a provider account may look like to be shown: `@`, a letter or a digit, then
 * up to 63 letters, digits, dots, hyphens or underscores, the signs GitHub and GitLab allow in a
 * username ("@cmartin", "@camille_martin").
 *
 * @type {RegExp}
 */
const USERNAME_PATTERN: RegExp = /^@[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/u;

/**
 * Constant ADDRESS_PATTERN
 *
 * @description
 * What the address of a provider account may look like to be shown: a plain local part of up to 64
 * letters, digits, dots, hyphens, underscores, plus or percent signs, then a domain of labels of
 * letters, digits and inner hyphens ("camille.martin@ateliernord.fr"). No quoted local part, no
 * space, no sign a mail client could read as markup.
 *
 * @type {RegExp}
 */
const ADDRESS_PATTERN: RegExp =
  /^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/u;

/**
 * Constant MAX_ADDRESS_LENGTH
 *
 * @description
 * The longest address shown, the `maxLength` of `SignInProviderAccountLabel`.
 *
 * @type {number}
 */
const MAX_ADDRESS_LENGTH: number = 254;

/**
 * Constant DOMAIN_LIKE
 *
 * @description
 * A letter or a digit, a dot and a letter: what a domain name looks like ("aide.example"), which a
 * mail client may turn into a link (`client-text.policy`).
 *
 * @type {RegExp}
 */
const DOMAIN_LIKE: RegExp = /[\p{L}\p{N}]\.\p{L}/u;

/**
 * Constant MAX_USERNAME_DIGITS
 *
 * @description
 * Digits a username may hold, as many as a device name or the name of a security key: too few for a
 * phone number.
 *
 * @type {number}
 */
const MAX_USERNAME_DIGITS: number = 4;

/**
 * Function knownSignInProvider
 *
 * @description
 * The provider of a link as an e-mail names it, or `null` for a provider this version does not
 * know, which the e-mail names generically ("a consumer names an unknown provider generically",
 * `SignInProvider` of the contract).
 *
 * @param {string} provider - `provider` of the event.
 * @returns {SignInProvider | null} The provider, or `null`.
 */
export function knownSignInProvider(provider: string): SignInProvider | null {
  return SIGN_IN_PROVIDERS.find((candidate) => candidate === provider) ?? null;
}

/**
 * Function shownProviderAccountLabel
 *
 * @description
 * The provider account as the e-mail of a link may show it (`accountLabel` of
 * `user.sign-in-provider-linked.v1` and `user.sign-in-provider-unlinked.v1`: "its address for
 * Google and Microsoft, its username prefixed with `@` for GitHub and GitLab"), or `null` to name
 * no account. Whoever holds a session of the account chooses which provider account is linked, so
 * the text reaches a genuine e-mail of Cadenway only when it looks like what it claims to be:
 *
 * - an address the provider gives for its account, shown as the notice of a changed address shows
 *   the new address, since its domain names who manages the provider account;
 * - a username that follows the rules of a device name (`client-text.policy`): no domain, four
 *   digits at most, so that no link and no phone number slips in.
 *
 * @param {string | null} label - The label, already cleaned of controls and format characters
 * (`greetingName`), or `null` when the event has none.
 * @returns {string | null} The label, or `null`.
 */
export function shownProviderAccountLabel(label: string | null): string | null {
  if (label === null) {
    return null;
  }
  if (label.startsWith('@')) {
    return USERNAME_PATTERN.test(label) &&
      !DOMAIN_LIKE.test(label) &&
      label.replace(/[^0-9]/gu, '').length <= MAX_USERNAME_DIGITS
      ? label
      : null;
  }
  return label.length <= MAX_ADDRESS_LENGTH && ADDRESS_PATTERN.test(label) ? label : null;
}
