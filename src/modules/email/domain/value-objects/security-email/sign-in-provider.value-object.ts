/**
 * Type SignInProvider
 *
 * @description
 * The social providers an e-mail names: the `SignInProvider` values of the identity-service events
 * known today (`asyncapi/identity-service.yaml` of `@cadenway/contracts`). Later versions of the
 * contract may add providers without a new event version; an e-mail names those generically.
 *
 * @type {'google' | 'github' | 'microsoft' | 'gitlab'}
 */
export type SignInProvider = 'google' | 'github' | 'microsoft' | 'gitlab';
