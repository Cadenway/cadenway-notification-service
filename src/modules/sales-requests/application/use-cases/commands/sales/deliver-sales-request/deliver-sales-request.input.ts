/** One bounded attempt of the e-mail of a recorded sales request. */
export interface DeliverSalesRequestInput {
  // #region Properties
  /** Id of the delivery, from the job. */
  readonly deliveryId: string;

  /** Organization of the delivery, the one the service recorded with the job. */
  readonly organizationId: string;

  /** Whether the queue gives up when this attempt fails. */
  readonly lastAttempt: boolean;

  /** Signal of the job lease and of the shutdown. */
  readonly signal: AbortSignal;
  // #endregion
}
