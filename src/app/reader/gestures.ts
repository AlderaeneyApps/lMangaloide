/** How much a double tap magnifies the page. */
export const ZOOM = 2.5;
export const MAX_ZOOM = 5;

/**
 * How long the reader waits after a tap for a second one. A single tap acts
 * only once this has passed, so it isn't mistaken for half of a double tap.
 */
export const DOUBLE_TAP_MS = 250;

/** How far, in pixels, a finger can drift during a tap before it counts as a drag. */
const TAP_SLOP = 10;
/** A press held longer than this isn't a tap. */
export const TAP_MAX_MS = 500;

/** How far apart, in pixels, two taps can land and still be a double tap. */
const DOUBLE_TAP_DISTANCE = 40;

export interface TapPoint {
  x: number;
  y: number;
}

/** Whether a press that lifted at `end` after `duration` ms was a tap, not a drag or a long press. */
export function isTap(start: TapPoint, end: TapPoint, duration: number): boolean {
  return duration <= TAP_MAX_MS && Math.hypot(end.x - start.x, end.y - start.y) <= TAP_SLOP;
}

/** Whether a tap that came soon after another one lands close enough to be a double tap. */
export function isDoubleTap(first: TapPoint, second: TapPoint): boolean {
  return Math.hypot(second.x - first.x, second.y - first.y) <= DOUBLE_TAP_DISTANCE;
}

/**
 * Where to scroll after zooming from one level to another, so the point under
 * the finger (at `point` from the edge of the screen) stays under it.
 */
export function zoomScroll(scroll: number, point: number, from: number, to: number, destination = point): number {
  return Math.max(0, ((scroll + point) * to) / from - destination);
}

/** The distance and midpoint of two fingers in viewport coordinates. */
export function measurePinch(touches: TouchList, container: HTMLElement): TapPoint & { distance: number } {
  const first = touches[0];
  const second = touches[1];
  const bounds = container.getBoundingClientRect();
  return {
    distance: Math.hypot(first.clientX - second.clientX, first.clientY - second.clientY),
    x: (first.clientX + second.clientX) / 2 - bounds.left,
    y: (first.clientY + second.clientY) / 2 - bounds.top,
  };
}
