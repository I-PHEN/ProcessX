/** Which parts a model lights while it ghosts the rest. */
export interface PartFocus {
  /** The part itself: the selection ring and the camera go here. */
  id: string | null;
  has: (partId: string) => boolean;
}

/**
 * Gibbs pointing beats the student's own pick. `litPartIds` is the set a bar button lights (a drum and
 * what sits inside it); it only counts while its part is the one picked, so an old set lights nothing.
 */
export function partFocus(
  highlightedPartId: string | null | undefined,
  selectedPartId: string | null | undefined,
  litPartIds: readonly string[] | null | undefined,
): PartFocus {
  const id = highlightedPartId ?? selectedPartId ?? null;
  const set = id !== null && !highlightedPartId && litPartIds?.includes(id) ? litPartIds : null;
  return { id, has: (partId) => partId === id || Boolean(set?.includes(partId)) };
}
