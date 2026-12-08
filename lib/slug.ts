/** Branch slug for a repair's pull request, shared by the client and the API. */
export const repairSlug = (repairId: string) => repairId.replace(/^repair:/, "").replace(/[^a-z0-9]+/gi, "-").slice(0, 30);
