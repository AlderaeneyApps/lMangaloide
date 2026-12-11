import { completesSwipeBack, startsSwipeBack } from './swipe-back';

describe('swipe back', () => {
  it('only starts from the strip along the left edge', () => {
    expect(startsSwipeBack(12)).toBe(true);
    expect(startsSwipeBack(50)).toBe(true);
    expect(startsSwipeBack(51)).toBe(false);
  });

  it('goes back past half the screen, or with a flick', () => {
    expect(completesSwipeBack(250, 0, 400)).toBe(true);
    expect(completesSwipeBack(60, 0.5, 400)).toBe(true);
  });

  it('springs back on a short, slow swipe, or one pulled back towards the edge', () => {
    expect(completesSwipeBack(150, 0.05, 400)).toBe(false);
    expect(completesSwipeBack(300, -0.3, 400)).toBe(false);
  });
});
