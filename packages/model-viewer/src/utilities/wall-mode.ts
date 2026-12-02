export type WallMode = 'solid'|'hidden';

/** `solid` for any value other than `hidden`. */
export function normalizeWallMode(value: string|null|undefined): WallMode {
  return value === 'hidden' ? 'hidden' : 'solid';
}
