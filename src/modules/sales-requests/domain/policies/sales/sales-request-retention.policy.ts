/**
 * Interface SalesRequestRetention
 *
 * @description
 * How long a recorded sales request, with its addresses and message, stays in this service.
 */
export interface SalesRequestRetention {
  // #region Properties
  /**
   * Days a request is kept after its delivery succeeded or definitively failed, then erased. The
   * contract of `sales-request.submitted.v1` sets 30 days and forbids erasing a request while its
   * delivery is pending or retried.
   */
  readonly erasedAfterOutcomeDays: number;
  // #endregion
}

/** The retention of the sales requests, from the contract of `sales-request.submitted.v1`. */
export const salesRequestRetention: SalesRequestRetention = {
  erasedAfterOutcomeDays: 30,
};
