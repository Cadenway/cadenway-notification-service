/**
 * Chooses the address the sales team answers to: the address the requester gave to answer, or the
 * verified address of their account when they gave none (contract of `sales-request.submitted.v1`).
 * `null` when the request carries neither, which the contract excludes; the e-mail then carries
 * no `Reply-To`.
 */
export function salesRequestReplyAddress(
  contactEmail: string | null,
  requesterEmail: string | null,
): string | null {
  return contactEmail ?? requesterEmail;
}
