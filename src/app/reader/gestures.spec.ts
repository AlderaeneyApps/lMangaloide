import { isDoubleTap, isTap, zoomScroll } from './gestures';

describe('zoom', () => {
  it('keeps the point under the finger in place when zooming in', () => {
    // A tap 100px from the edge of an unscrolled page, zoomed 2.5×: that spot is now 250px in.
    expect(zoomScroll(0, 100, 1, 2.5)).toBe(150);
    expect(zoomScroll(40, 100, 1, 2)).toBe(180);
  });

  it('keeps the point under the finger in place when zooming out', () => {
    expect(zoomScroll(150, 100, 2.5, 1)).toBe(0);
    expect(zoomScroll(1000, 200, 2, 1)).toBe(400);
  });

  it("doesn't scroll past the start", () => {
    expect(zoomScroll(0, 300, 2, 1)).toBe(0);
  });

  it('tells a tap from a drag or a long press', () => {
    expect(isTap({ x: 100, y: 100 }, { x: 104, y: 103 }, 120)).toBe(true);
    expect(isTap({ x: 100, y: 100 }, { x: 160, y: 100 }, 120)).toBe(false);
    expect(isTap({ x: 100, y: 100 }, { x: 100, y: 100 }, 900)).toBe(false);
  });

  it('only counts taps close together as a double tap', () => {
    expect(isDoubleTap({ x: 100, y: 100 }, { x: 120, y: 110 })).toBe(true);
    expect(isDoubleTap({ x: 100, y: 100 }, { x: 200, y: 100 })).toBe(false);
  });
});
