/**
 * Type CodeEmailTemplate
 *
 * @description
 * The templates of the code e-mails this service sends, named after their purpose: the
 * "Confirmation de l’adresse" and "Code de connexion" e-mails of the Emails artboard of the
 * mockup, and the codes that confirm a new address or the identity of a signed-in person.
 */
export type CodeEmailTemplate =
  'email-verification' | 'sign-in' | 'email-change' | 'reauthentication';
