/**
 * What the intake of a crossing did: `staged` its first discovery job, or found the crossing
 * already staged by its twin of the other event version (`duplicate`).
 */
export type RequestQuotaAlertOutput = 'staged' | 'duplicate';
