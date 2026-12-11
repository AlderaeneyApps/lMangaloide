/**
 * How far from the left edge, in pixels, a swipe must start to be the iOS back
 * gesture. The same as Ionic's own swipe back between pages.
 */
export const SWIPE_BACK_EDGE = 50;

/** Whether a press that started at `x` is in the edge strip that iOS swipes back from. */
export function startsSwipeBack(x: number): boolean {
  return x <= SWIPE_BACK_EDGE;
}

/**
 * Whether a back swipe that ended `deltaX` pixels in, at `velocityX`, goes
 * back or springs back: past half the screen, or flicked forward, like iOS.
 */
export function completesSwipeBack(deltaX: number, velocityX: number, width: number): boolean {
  return velocityX >= 0 && (velocityX > 0.2 || deltaX > width / 2);
}
