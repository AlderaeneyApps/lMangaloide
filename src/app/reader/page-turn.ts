import { ReadingDirection } from '../models/settings.model';

/** Where on the page the reader tapped. */
export type TapZone = 'left' | 'center' | 'right';

/** The outer thirds of the screen turn pages; the middle shows or hides the controls. */
export function tapZone(x: number, width: number): TapZone {
  if (x < width / 3) {
    return 'left';
  }
  return x > (width * 2) / 3 ? 'right' : 'center';
}

/**
 * How many pages a tap on one side of the screen moves: +1 forward, -1 back.
 * Right to left (manga, the default) reads forward with the left side; left to
 * right inverts it, so the right side goes forward.
 */
export function pageStep(side: 'left' | 'right', direction: ReadingDirection): 1 | -1 {
  const forwardSide = direction === ReadingDirection.RightToLeft ? 'left' : 'right';
  return side === forwardSide ? 1 : -1;
}

/**
 * Which side a horizontal swipe acts as: dragging the page to the left, like
 * pulling the next sheet in from the right, is a tap on the right side.
 * Null when the movement isn't a clear horizontal swipe.
 */
export function swipeSide(dx: number, dy: number, threshold = 50): 'left' | 'right' | null {
  if (Math.abs(dx) < threshold || Math.abs(dx) < Math.abs(dy) * 1.5) {
    return null;
  }
  return dx < 0 ? 'right' : 'left';
}
