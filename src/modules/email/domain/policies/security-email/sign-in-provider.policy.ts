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
 * What the username of a provider account may look like to be shown: `@`, then the syntax of a
 * GitHub username (letters, digits and hyphens) or of a GitLab one (letters, digits, underscores,
 * hyphens and dots), starting with a letter or a digit and ending with a letter, a digit or an
 * underscore ("@cmartin", "@camille2026", "@camille.martin", "@camille_martin"). ASCII only: no
 * space, no slash, no colon, so no link (`https://…`), no markup and no control, format or
 * bidirectional character passes.
 *
 * @type {RegExp}
 */
const USERNAME_PATTERN: RegExp = /^@[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9_])?$/u;

/**
 * Constant ADDRESS_PATTERN
 *
 * @description
 * What the address of a provider account may look like to be shown: an RFC 5322 dot-atom local
 * part (ASCII letters, digits and ``!#$%&'*+/=?^_`{|}~-``, with dots neither leading, trailing nor
 * doubled, "o'brien", "a+b"), then a domain of labels of letters, digits and inner hyphens
 * ("camille.martin@ateliernord.fr"). No quoted local part, no space, no `<`, `>`, `"` or other
 * sign outside the dot-atom, no control, format, bidirectional or non-ASCII character. The HTML
 * part escapes the signs it keeps (`'`, `&`, `=`, `` ` ``).
 *
 * @type {RegExp}
 */
const ADDRESS_PATTERN: RegExp =
  /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/u;

/**
 * Constant MAX_LOCAL_PART_LENGTH
 *
 * @description
 * The longest local part of an address, 64 characters (RFC 5321).
 *
 * @type {number}
 */
const MAX_LOCAL_PART_LENGTH: number = 64;

/**
 * Constant MAX_LABEL_LENGTH
 *
 * @description
 * The longest label shown, the `maxLength` of `SignInProviderAccountLabel`.
 *
 * @type {number}
 */
const MAX_LABEL_LENGTH: number = 254;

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
 * no account. The contract wants the provider account named whenever the event gives it, so that
 * the person recognizes the account that can now sign in: any label in the syntax of a provider
 * username or of a plain address of up to 254 characters is shown as is, digits and dots included
 * (`@camille2026`, `@camille.martin`). Anything else (a link, markup, spaces, a control, format or
 * bidirectional character, an overlong value) is not repeated in a genuine e-mail of Cadenway: the
 * e-mail then names no provider account. The HTML part escapes the label.
 *
 * @param {string | null} label - The label, already cleaned of controls and format characters
 * (`greetingName`), or `null` when the event has none.
 * @returns {string | null} The label, or `null`.
 */
export function shownProviderAccountLabel(label: string | null): string | null {
  if (label === null || label.length > MAX_LABEL_LENGTH) {
    return null;
  }
  if (USERNAME_PATTERN.test(label)) {
    return label;
  }
  return ADDRESS_PATTERN.test(label) && label.lastIndexOf('@') <= MAX_LOCAL_PART_LENGTH
    ? label
    : null;
}
