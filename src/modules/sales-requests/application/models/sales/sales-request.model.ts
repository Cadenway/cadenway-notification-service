/**
 * Interface SalesRequest
 *
 * @description
 * One Enterprise sales request of billing-service, as `sales-request.submitted.v1` carries it,
 * kept until its e-mail succeeded or definitively failed. The addresses and the message are
 * personal data: never logged, never in a job payload.
 */
export interface SalesRequest {
  // #region Properties
  /** Id of the event, unique per organization. */
  readonly eventId: string;

  /** `version` of the event: the version of the request, which never changes once recorded. */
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
  // #endregion
}
