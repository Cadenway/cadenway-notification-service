/**
 * Constant SEND_SIGN_IN_PROVIDER_EMAIL_HANDLER
 *
 * @description
 * Injection token of the `SendSecurityEmailHandler` that works `email.send-sign-in-provider`,
 * beside the one of `email.send-security`, which keeps the class as its token.
 *
 * @type {unique symbol}
 */
export const SEND_SIGN_IN_PROVIDER_EMAIL_HANDLER: unique symbol = Symbol(
  'SendSignInProviderEmailHandler',
);
