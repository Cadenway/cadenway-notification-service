/**
 * What a failure code may contain: letters, digits and a few separators, 64 characters at most,
 * the check constraint of `sales_request_emails.failure_code`. No `@`, `<` or `:` can pass, so no
 * address and no SMTP reply text is ever kept (contract of `sales-request.submitted.v1`: nobody
 * logs its payload).
 */
const SAFE_FAILURE_CODE: RegExp = /^[A-Za-z0-9_., -]{1,64}$/u;

/**
 * Interface SalesRequestFailure
 *
 * @description
 * What a failed send attempt tells: a code an operator can read, and whether the mail server
 * provably did not take the e-mail, which alone allows sending it again.
 */
export interface SalesRequestFailure {
  // #region Properties
  /** SMTP codes, an error class or `unknown`; never an address or a reply text. */
  readonly code: string;

  /** Whether the server provably refused the e-mail; `false` when it may have taken it. */
  readonly refused: boolean;
  // #endregion
}

/** Reads a string property of an unknown error without trusting its type. */
function stringProperty(error: unknown, name: string): string | undefined {
  if (typeof error !== 'object' || error === null || !(name in error)) return undefined;
  const value: unknown = (error as Readonly<Record<string, unknown>>)[name];
  return typeof value === 'string' ? value : undefined;
}

/**
 * Reads a failed send attempt. The code is the `diagnostic` of the error when it holds SMTP codes
 * only (`EmailNotSentError` of the Email module), else the error class, else `unknown`; never the
 * message of the error, which may quote the recipient. The e-mail is refused only when the error
 * says so (`acceptance: 'refused'`); any other failure may have delivered it (decision of the sales
 * request e-mail: at most once).
 */
export function salesRequestFailure(error: unknown): SalesRequestFailure {
  let code = 'unknown';
  for (const candidate of [stringProperty(error, 'diagnostic'), stringProperty(error, 'name')]) {
    if (candidate !== undefined && SAFE_FAILURE_CODE.test(candidate)) {
      code = candidate;
      break;
    }
  }
  return { code, refused: stringProperty(error, 'acceptance') === 'refused' };
}
