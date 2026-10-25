/**
 * Category colour palette – 12 colours chosen for contrast on both dark and light backgrounds.
 * Assigned deterministically by sorted category order.
 */
export const CATEGORY_PALETTE: readonly string[] = [
  '#5B8DEF', // Blue
  '#E06C75', // Rose
  '#98C379', // Green
  '#E5C07B', // Gold
  '#C678DD', // Purple
  '#56B6C2', // Cyan
  '#D19A66', // Orange
  '#BE5046', // Brick
  '#61AFEF', // Sky
  '#E06C9F', // Pink
  '#7EC8A0', // Mint
  '#ABB2BF', // Silver
] as const;

/**
 * Get a deterministic colour for a category by its sorted index.
 */
export function categoryColour(index: number): string {
  return CATEGORY_PALETTE[index % CATEGORY_PALETTE.length]!;
}
