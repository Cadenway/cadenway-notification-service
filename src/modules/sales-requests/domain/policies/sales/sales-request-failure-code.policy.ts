/**
 * What a failure code may contain: letters, digits and a few separators, 64 characters at most,
 * the check constraint of `sales_request_emails.failure_code`. No `@`, `<` or `:` can pass, so no
 * address and no SMTP reply text is ever kept (contract of `sales-request.submitted.v1`: nobody
 * logs its payload).
 */
const SAFE_FAILURE_CODE: RegExp = /^[A-Za-z0-9_., -]{1,64}$/u;

/** Reads a string property of an unknown error without trusting its type. */
function stringProperty(error: unknown, name: string): string | undefined {
  if (typeof error !== 'object' || error === null || !(name in error)) return undefined;
  const value: unknown = (error as Readonly<Record<string, unknown>>)[name];
  return typeof value === 'string' ? value : undefined;
}

/**
 * Reduces a failed attempt to a code an operator can read: the `diagnostic` of the error when it
 * holds SMTP codes only (`EmailNotSentError` of the Email module), else the error class, else
 * `unknown`. Never the message of the error, which may quote the recipient.
 */
export function salesRequestFailureCode(error: unknown): string {
  for (const candidate of [stringProperty(error, 'diagnostic'), stringProperty(error, 'name')]) {
    if (candidate !== undefined && SAFE_FAILURE_CODE.test(candidate)) return candidate;
  }
  return 'unknown';
}
