import type { SignInProviderEmailTemplate } from './sign-in-provider-email-template.value-object.js';
import type { TwoStepEmailTemplate } from './two-step-email-template.value-object.js';

/**
 * Type SecurityEmailTemplate
 *
 * @description
 * The security e-mails this service sends on the account events of identity-service, one per
 * event (asyncapi/identity-service.yaml of `@cadenway/contracts`):
 *
 * - `password-reset`: "Réinitialisation du mot de passe" of the Emails artboard, on
 *   `password-reset-link.issued.v1`;
 * - `password-changed`: "Mot de passe modifié", on `user.password-changed.v1`;
 * - `email-changed`: the notice to the previous address, on `user.email-changed.v1` (new copy);
 * - `new-device`: "Nouvelle connexion", on `session.opened-on-new-device.v1`;
 * - `deletion-scheduled`: "Suppression du compte", on `user.deletion-scheduled.v1`;
 * - `deletion-cancelled`: the cancellation notice, on `user.deletion-cancelled.v1` (new copy);
 * - the `TwoStepEmailTemplate`s, one per `change` of `user.two-step-verification-changed.v1`;
 * - the `SignInProviderEmailTemplate`s, on `user.sign-in-provider-linked.v1` and
 *   `user.sign-in-provider-unlinked.v1` (new copy).
 *
 * @type {'password-reset' | 'password-changed' | 'email-changed' | 'new-device' | 'deletion-scheduled' | 'deletion-cancelled' | TwoStepEmailTemplate | SignInProviderEmailTemplate}
 */
export type SecurityEmailTemplate =
  | 'password-reset'
  | 'password-changed'
  | 'email-changed'
  | 'new-device'
  | 'deletion-scheduled'
  | 'deletion-cancelled'
  | TwoStepEmailTemplate
  | SignInProviderEmailTemplate;
