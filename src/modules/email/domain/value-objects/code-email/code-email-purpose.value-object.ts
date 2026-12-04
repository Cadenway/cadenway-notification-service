/**
 * Type CodeEmailPurpose
 *
 * @description
 * What a code proves: ownership of an address at sign-up or address change, identity at sign-in,
 * or identity confirmation in an existing session.
 */
export type CodeEmailPurpose =
  'email-verification' | 'sign-in' | 'email-change' | 'reauthentication';
