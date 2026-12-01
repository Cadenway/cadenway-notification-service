/**
 * Interface SalesRequestEmailMessage
 *
 * @description
 * What the e-mail to the sales team says about one Enterprise sales request: the members of
 * `sales-request.submitted.v1`, as billing-service recorded them. The addresses and the message are
 * personal data, never logged.
 */
export interface SalesRequestEmailMessage {
  // #region Properties
  /** Tenant that asks. */
  readonly organizationId: string;

  /** Id of the `sales-request.submitted.v1` event. */
  readonly eventId: string;

  /** `version` of the event. */
  readonly eventVersion: number;

  /** Id of the request at billing-service. */
  readonly salesRequestId: string;

  /** Kind of the actor of the event (`user` for the owner who asked). */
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

  /** Address the sales team answers to, chosen by the caller; `null` for none. */
  readonly replyTo: string | null;
  // #endregion
}
