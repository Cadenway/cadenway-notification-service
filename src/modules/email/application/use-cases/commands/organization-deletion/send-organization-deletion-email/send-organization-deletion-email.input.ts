/** One e-mail of the deletion of an organization, to the current verified address of its owner. */
export type SendOrganizationDeletionEmailInput = {
  /** Stable id of the send (the job), from which the `Message-ID` derives across retries. */
  readonly sendId: string;

  /** Current verified address of the owner. Personal data, never logged. */
  readonly address: string;

  /** BCP 47 tag of the owner's account. */
  readonly language: string;

  /** IANA time zone of the owner's account. */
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
