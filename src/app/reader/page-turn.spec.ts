import { ReadingDirection } from '../models/settings.model';

import { pageStep, swipeSide, tapZone } from './page-turn';

describe('page turning', () => {
  it('splits the screen in thirds', () => {
    expect(tapZone(10, 300)).toBe('left');
    expect(tapZone(150, 300)).toBe('center');
    expect(tapZone(290, 300)).toBe('right');
  });

  it('reads right to left by default: the right side goes forward', () => {
    expect(pageStep('right', ReadingDirection.RightToLeft)).toBe(1);
    expect(pageStep('left', ReadingDirection.RightToLeft)).toBe(-1);
  });

  it('inverts the sides when reading left to right', () => {
    expect(pageStep('left', ReadingDirection.LeftToRight)).toBe(1);
    expect(pageStep('right', ReadingDirection.LeftToRight)).toBe(-1);
  });

  it('treats a swipe to the left as the right side, and the other way round', () => {
    expect(swipeSide(-120, 10)).toBe('right');
    expect(swipeSide(120, -10)).toBe('left');
  });

  it('ignores short or mostly vertical movements', () => {
    expect(swipeSide(-20, 0)).toBeNull();
    expect(swipeSide(-80, 100)).toBeNull();
  });
});
