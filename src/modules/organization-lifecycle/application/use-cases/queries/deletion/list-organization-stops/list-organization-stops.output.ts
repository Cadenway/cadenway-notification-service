/**
 * The pending organizations without a terminal fence, lower-case, ordered by `deleteAt` (epoch
 * milliseconds) then id, after the given stop.
 */
export type ListOrganizationStopsOutput = readonly {
  readonly organizationId: string;
  readonly deleteAt: number;
}[];
