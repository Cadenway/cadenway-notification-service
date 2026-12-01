/** One recorded Enterprise sales request to hand to the sales mailbox. */
export interface SendSalesRequestEmailInput {
  // #region Properties
  /** Stable delivery id, from which the SMTP Message-ID derives across retries. */
  readonly deliveryId: string;

  /** Server-configured mailbox of the sales team (`SALES_CONTACT_EMAIL`). */
  readonly salesAddress: string;

  /** Address the sales team answers to (`Reply-To`), or `null` for none. */
  readonly replyTo: string | null;

  /** Tenant that asks. */
  readonly organizationId: string;

  /** Id of the `sales-request.submitted.v1` event, for tracing the e-mail back to it. */
  readonly eventId: string;

  /** `version` of the event. */
  readonly eventVersion: number;

  /** Id of the request at billing-service. */
  readonly salesRequestId: string;

  /** Kind of the actor of the event. */
  readonly requesterType: string;

  /** Id of the actor of the event. */
  readonly requesterId: string;

  /** When billing-service recorded the request. */
  readonly submittedAt: Date;

  /** Plan the organization asks about. */
  readonly plan: string;

  /** Plan the organization is on. */
  readonly currentPlan: string;

  /** Seats billed today; `null` without a paid subscription. */
  readonly seatQuantity: number | null;

  /** Seats in use. */
  readonly seatsInUse: number;

  /** Expected number of members; `null` when not given. */
  readonly teamSize: number | null;

  /** Free text for the sales team; `null` when not given. */
  readonly message: string | null;

  /** Address the requester gave to answer; `null` when not given. */
  readonly contactEmail: string | null;

  /** Verified address of the requester's account; `null` when the account has none. */
  readonly requesterEmail: string | null;
  // #endregion
}
