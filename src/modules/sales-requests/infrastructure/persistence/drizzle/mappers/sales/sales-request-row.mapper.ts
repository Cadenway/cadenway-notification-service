import type { SalesRequest } from '../../../../../application/models/sales/sales-request.model.js';
import type { salesRequestEmails } from '../../schemas/sales/sales-request-emails.schema.js';

/** The row of `sales_request_emails` as Drizzle reads it. */
type SalesRequestRow = typeof salesRequestEmails.$inferSelect;

/** The columns of `sales_request_emails` a request is written to, without the routing ones. */
type SalesRequestValues = Pick<
  typeof salesRequestEmails.$inferInsert,
  | 'eventId'
  | 'eventVersion'
  | 'salesRequestId'
  | 'requesterType'
  | 'requesterId'
  | 'submittedAt'
  | 'plan'
  | 'currentPlan'
  | 'seatQuantity'
  | 'seatsInUse'
  | 'teamSize'
  | 'message'
  | 'contactEmail'
  | 'requesterEmail'
>;

/** Maps a request to the columns of its row. */
export function salesRequestToRow(request: SalesRequest): SalesRequestValues {
  return {
    eventId: request.eventId,
    eventVersion: request.eventVersion,
    salesRequestId: request.salesRequestId,
    requesterType: request.requesterType,
    requesterId: request.requesterId,
    submittedAt: request.submittedAt,
    plan: request.plan,
    currentPlan: request.currentPlan,
    seatQuantity: request.seatQuantity,
    seatsInUse: request.seatsInUse,
    teamSize: request.teamSize,
    message: request.message === null ? null : { text: request.message },
    contactEmail: request.contactEmail,
    requesterEmail: request.requesterEmail,
  };
}

/** Maps a row back to the request it holds. */
export function salesRequestFromRow(row: SalesRequestRow): SalesRequest {
  return {
    eventId: row.eventId,
    eventVersion: row.eventVersion,
    salesRequestId: row.salesRequestId,
    requesterType: row.requesterType,
    requesterId: row.requesterId,
    submittedAt: row.submittedAt,
    plan: row.plan,
    currentPlan: row.currentPlan,
    seatQuantity: row.seatQuantity,
    seatsInUse: row.seatsInUse,
    teamSize: row.teamSize,
    message: row.message?.text ?? null,
    contactEmail: row.contactEmail,
    requesterEmail: row.requesterEmail,
  };
}
