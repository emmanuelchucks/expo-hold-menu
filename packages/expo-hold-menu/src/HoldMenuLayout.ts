/** The reaction bar's cells across the room the screen gives it: how many fit, their pitch, and the end insets. */
export interface HoldMenuRow {
  count: number;
  pitch: number;
  inset: number;
}

/**
 * The Web twin of `HoldMenuLayout.row` in `HoldMenuPlacement.swift` and `HoldMenuPlacement.kt` (the placement
 * tests hold all three to the same answers). Fits `count` cells of `cell` across `room`, `inset` in from each end.
 * Short of room, the ends close in to `minInset`, then the cells narrow to `minCell` (the platform's least touch
 * target), and only then are cells left out.
 */
export function row(
  count: number,
  room: number,
  cell: number,
  minCell: number,
  inset: number,
  minInset: number,
): HoldMenuRow {
  const span = Math.max(0, room - 2 * minInset);
  const fits = Math.min(count, Math.max(1, Math.trunc((span + 1e-6) / minCell)));
  const pitch = fits > 0 ? Math.min(cell, Math.max(minCell, span / fits)) : cell;
  return { count: fits, pitch, inset: Math.min(inset, (room - fits * pitch) / 2) };
}
