/**
 * What an e-mail of the deletion of an organization says to its owner: the scheduling (name,
 * deletion date and the delay from the scheduling), the cancellation (the name when known) or
 * the final deletion (name), in the language and time zone of the owner's account.
 */
export type OrganizationDeletionEmailMessage = {
  /** BCP 47 tag of the owner's account. */
  readonly language: string;

  /** IANA time zone of the owner's account; Paris when the runtime does not know it. */
  readonly timeZone: string;
} & (
  | {
      readonly kind: 'scheduled';
      readonly organizationName: string;
      readonly scheduledAt: Date;
      readonly deleteAt: Date;
    }
  | { readonly kind: 'cancelled'; readonly organizationName: string | null }
  | { readonly kind: 'deleted'; readonly organizationName: string }
);
