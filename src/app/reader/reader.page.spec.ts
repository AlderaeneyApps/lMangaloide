import { signal } from '@angular/core';
import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Share } from '@capacitor/share';
import { Platform } from '@ionic/angular';
import { TranslocoTestingModule } from '@jsverse/transloco';

import type { Comic } from '../models/comic.model';
import { DEFAULT_SETTINGS, ReaderMode, ReadingDirection } from '../models/settings.model';
import { COMIC_LIBRARY } from '../native/comic-library';
import { ComicsService } from '../services/comics.service';
import { SettingsService } from '../services/settings.service';

import { DOUBLE_TAP_MS, TAP_MAX_MS } from './gestures';
import { ReaderPage } from './reader.page';

vi.mock('@capacitor/share', () => ({ Share: { share: vi.fn() } }));

const comic: Comic = {
  id: 7,
  fileName: 'Berserk Vol 2.cbz',
  filePath: 'loc:Berserk Vol 2.cbz',
  relativePath: 'Berserk Vol 2.cbz',
  position: 0,
  lastViewedPage: 4,
  createdAt: '',
  updatedAt: '',
};

describe('ReaderPage', () => {
  let fixture: ComponentFixture<ReaderPage>;
  const plugin = {
    openComic: vi.fn(async () => ({ pageCount: 10 })),
    getPage: vi.fn(async ({ index }: { index: number }) => ({ path: `/cache/reader/${index}.jpg` })),
    closeComic: vi.fn(async () => undefined),
  };
  const comics = {
    getById: vi.fn(async (): Promise<Comic | null> => comic),
    setLastViewedPage: vi.fn(async () => undefined),
  };
  const readingDirection = signal(DEFAULT_SETTINGS.readingDirection);
  const ignoreNotch = signal(false);
  const settings = { readerMode: signal(ReaderMode.Paginated), readingDirection, ignoreNotch };

  async function create(mode: ReaderMode): Promise<void> {
    settings.readerMode.set(mode);
    await TestBed.configureTestingModule({
      imports: [
        ReaderPage,
        TranslocoTestingModule.forRoot({
          langs: {
            en: { reader: { pageNumber: 'Page {{current}}', shareImage: 'Share image' }, common: { cancel: 'Cancel' } },
          },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
        }),
      ],
      providers: [
        provideRouter([]),
        { provide: COMIC_LIBRARY, useValue: plugin },
        { provide: ComicsService, useValue: comics },
        { provide: SettingsService, useValue: settings },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(ReaderPage);
    fixture.componentRef.setInput('id', '7');
    await settle();
  }

  async function settle(): Promise<void> {
    for (let round = 0; round < 3; round++) {
      fixture.detectChanges();
      await fixture.whenStable();
    }
    fixture.detectChanges();
  }

  const query = (testId: string): HTMLElement | null =>
    fixture.nativeElement.querySelector(`[data-testid="${testId}"]`);
  const pageNumber = () => query('page-number')?.textContent?.trim();

  /** Presses and lifts a finger on the reader, as pointer events, like a touch screen does. */
  function press(testId: string, fromX: number, toX = fromX): void {
    const element = query(testId)!;
    Object.defineProperty(element, 'clientWidth', { value: 300, configurable: true });
    element.dispatchEvent(new MouseEvent('pointerdown', { clientX: fromX, clientY: 200, bubbles: true }));
    element.dispatchEvent(new MouseEvent('pointerup', { clientX: toX, clientY: 200, bubbles: true }));
  }

  function touch(element: HTMLElement, type: string, ...xs: number[]): boolean {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'touches', { value: xs.map((clientX) => ({ clientX, clientY: 200 })) });
    element.dispatchEvent(event);
    return event.defaultPrevented;
  }

  const waitForDoubleTap = () => new Promise((resolve) => setTimeout(resolve, DOUBLE_TAP_MS + 20));

  /** A single tap acts once the wait for a second tap is over. */
  async function tap(x: number, testId = 'pager'): Promise<void> {
    press(testId, x);
    await waitForDoubleTap();
    await settle();
  }

  async function doubleTap(x: number, testId = 'pager'): Promise<void> {
    press(testId, x);
    press(testId, x + 5);
    await waitForDoubleTap();
    await settle();
  }

  async function swipe(fromX: number, toX: number): Promise<void> {
    press('pager', fromX, toX);
    await settle();
  }

  const zoomOf = (testId: string) => query(testId)!.style.getPropertyValue('--zoom') || '1';
  const top = () => fixture.nativeElement.querySelector('.controls.top') as HTMLElement;
  const bottom = () => fixture.nativeElement.querySelector('.controls.bottom') as HTMLElement;

  /** Turns the phone: gives the reading area a new width and tells the reader about it. */
  const resizeCallbacks = new Map<Element, () => void>();
  async function turnPhone(testId: string, width: number): Promise<void> {
    Object.defineProperty(query(testId)!, 'clientWidth', { value: width, configurable: true });
    resizeCallbacks.get(query(testId)!)!();
    await settle();
  }

  beforeEach(() => {
    vi.clearAllMocks();
    readingDirection.set(DEFAULT_SETTINGS.readingDirection);
    ignoreNotch.set(false);
    // Simulate a visible page adjacent to the current one.
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(private callback: (entries: Partial<IntersectionObserverEntry>[]) => void) {}
        observe(target: HTMLElement): void {
          if (target.dataset['index'] === '5') {
            this.callback([{ target, isIntersecting: true }]);
          }
        }
        disconnect = vi.fn();
      },
    );
    // Nor a ResizeObserver: turnPhone() stands in for it.
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(private readonly callback: () => void) {}
        observe(element: Element): void {
          resizeCallbacks.set(element, this.callback);
        }
        unobserve = vi.fn();
        disconnect = vi.fn();
      },
    );
  });

  afterEach(() => vi.unstubAllGlobals());

  describe('page by page', () => {
    it('shares only the displayed image after turning a page', async () => {
      await create(ReaderMode.Paginated);
      await swipe(250, 50);
      expect(pageNumber()).toBe('6 / 10');
      query('share-page')!.click();
      expect(Share.share).toHaveBeenCalledWith({ files: ['file:///cache/reader/5.jpg'] });
    });

    it('skips opening when the lookup finishes after leaving', async () => {
      let finish!: () => void;
      comics.getById.mockImplementationOnce(() => new Promise<Comic>((resolve) => (finish = () => resolve(comic))));
      await create(ReaderMode.Paginated);
      fixture.destroy();
      finish();
      await Promise.resolve();
      expect(plugin.openComic).not.toHaveBeenCalled();
    });

    it('releases a late native open without requesting pages', async () => {
      let finish!: () => void;
      plugin.openComic.mockImplementationOnce(
        () => new Promise<{ pageCount: number }>((resolve) => (finish = () => resolve({ pageCount: 10 }))),
      );
      await create(ReaderMode.Paginated);
      fixture.destroy();
      await Promise.resolve();
      expect(plugin.closeComic).not.toHaveBeenCalled();
      finish();
      await vi.waitFor(() => expect(plugin.closeComic).toHaveBeenCalledTimes(1));
      expect(plugin.getPage).not.toHaveBeenCalled();
    });

    it('opens at the last page viewed, with the pages around it ready', async () => {
      await create(ReaderMode.Paginated);

      expect(plugin.openComic).toHaveBeenCalledWith({ location: 'loc:Berserk Vol 2.cbz' });
      expect(pageNumber()).toBe('5 / 10');
      expect(query('pager')!.querySelector('img')!.getAttribute('src')).toBe('/cache/reader/4.jpg');
      expect(plugin.getPage.mock.calls.map(([options]) => options.index).sort()).toEqual([2, 3, 4, 5, 6]);
    });

    it('turns forward with the right side when reading right to left', async () => {
      await create(ReaderMode.Paginated);
      expect(fixture.nativeElement.querySelector('.slider').dir).toBe('ltr');
      await tap(280);
      expect(pageNumber()).toBe('6 / 10');
      await tap(20);
      expect(pageNumber()).toBe('5 / 10');
    });

    it('turns forward with the left side when reading left to right', async () => {
      readingDirection.set(ReadingDirection.LeftToRight);
      await create(ReaderMode.Paginated);
      expect(fixture.nativeElement.querySelector('.slider').dir).toBe('rtl');
      await tap(20);
      expect(pageNumber()).toBe('6 / 10');
      await tap(280);
      expect(pageNumber()).toBe('5 / 10');
    });

    it('shows and hides the controls with a tap in the middle', async () => {
      await create(ReaderMode.Paginated);
      expect(bottom().classList).not.toContain('hidden');
      await tap(150);
      expect(bottom().classList).toContain('hidden');
      expect(pageNumber()).toBe('5 / 10');
    });

    it('zooms in with a double tap, without turning the page or hiding the controls', async () => {
      await create(ReaderMode.Paginated);
      await doubleTap(20);

      expect(zoomOf('pager')).toBe('2.5');
      expect(query('pager')!.classList).toContain('zoomed');
      expect(pageNumber()).toBe('5 / 10');
      expect(bottom().classList).not.toContain('hidden');

      await doubleTap(150);
      expect(zoomOf('pager')).toBe('1');
      expect(query('pager')!.classList).not.toContain('zoomed');
    });

    it('pans instead of turning on a swipe while zoomed', async () => {
      await create(ReaderMode.Paginated);
      await swipe(250, 100);
      expect(pageNumber()).toBe('6 / 10');

      await doubleTap(150);
      await swipe(250, 100);
      expect(pageNumber()).toBe('6 / 10');
    });

    it("leaves a swipe from the left edge to iOS's back gesture", async () => {
      await create(ReaderMode.Paginated);
      const platform = TestBed.inject(Platform);
      const isIos = vi.spyOn(platform, 'is').mockImplementation((name) => name === 'ios');

      await swipe(10, 200);
      expect(pageNumber()).toBe('5 / 10');
      await swipe(100, 290);
      expect(pageNumber()).toBe('4 / 10');

      isIos.mockReturnValue(false);
      await swipe(10, 200);
      expect(pageNumber()).toBe('3 / 10');
    });

    it('shows the next page whole after turning while zoomed', async () => {
      await create(ReaderMode.Paginated);
      await doubleTap(150);
      await tap(280);
      expect(pageNumber()).toBe('6 / 10');
      expect(zoomOf('pager')).toBe('1');
    });

    it('shows the same page whole after turning the phone while zoomed', async () => {
      await create(ReaderMode.Paginated);
      await doubleTap(150);
      await turnPhone('pager', 800);
      expect(pageNumber()).toBe('5 / 10');
      expect(zoomOf('pager')).toBe('1');
    });

    it('treats two taps far apart as two single taps', async () => {
      await create(ReaderMode.Paginated);
      press('pager', 280);
      await tap(150);
      expect(pageNumber()).toBe('6 / 10');
      expect(bottom().classList).toContain('hidden');
      expect(zoomOf('pager')).toBe('1');
    });

    it('saves the last page viewed when leaving, and closes the comic', async () => {
      await create(ReaderMode.Paginated);
      await tap(280);
      await tap(280);

      fixture.componentInstance.ionViewWillLeave();
      await settle();

      expect(comics.setLastViewedPage).toHaveBeenCalledWith(7, 6);
      expect(plugin.closeComic).toHaveBeenCalledWith({ location: 'loc:Berserk Vol 2.cbz' });
    });

    it("doesn't save when the page didn't change", async () => {
      await create(ReaderMode.Paginated);
      fixture.componentInstance.ionViewWillLeave();
      await settle();
      expect(comics.setLastViewedPage).not.toHaveBeenCalled();
    });

    it('starts at the last page when the saved one is past the end', async () => {
      comics.getById.mockResolvedValueOnce({ ...comic, lastViewedPage: 99 });
      await create(ReaderMode.Paginated);
      expect(pageNumber()).toBe('10 / 10');
    });
  });

  describe('infinite scroll', () => {
    afterEach(() => document.querySelectorAll('ion-action-sheet').forEach((popover) => popover.remove()));

    async function openSheet() {
      await create(ReaderMode.InfiniteScroll);
      expect(query('share-page')).toBeNull();
      const page = query('scroller')!.querySelector('[data-index="5"]')!;
      page.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
      await vi.waitFor(
        () => {
          fixture.detectChanges();
          expect(document.querySelector('ion-action-sheet')?.isOpen).toBe(true);
        },
        { timeout: 2000 },
      );
      page.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
      expect(Share.share).not.toHaveBeenCalled();
      return document.querySelector('ion-action-sheet')!;
    }

    it('closes the sheet without sharing on cancel', async () => {
      const sheet = await openSheet();
      sheet.querySelector<HTMLElement>('.action-sheet-cancel')!.click();
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(sheet.isOpen).toBe(false);
      });
      expect(Share.share).not.toHaveBeenCalled();
    });

    it('shares the page held down, even when another page is current', async () => {
      const sheet = await openSheet();
      expect(sheet.header).toBe('Page 6');
      expect(sheet.mode).toBe('ios');
      expect(sheet.textContent).toContain('Share image');
      expect(sheet.textContent).toContain('Cancel');
      sheet.querySelector<HTMLElement>('.action-sheet-button')!.click();
      await vi.waitFor(() => expect(Share.share).toHaveBeenCalled());
      expect(Share.share).toHaveBeenCalledWith({ files: ['file:///cache/reader/5.jpg'] });
      expect(pageNumber()).toBe('5 / 10');
      expect(top().classList).toContain('hidden');
    });

    it('cancels the page menu when dragging', async () => {
      await create(ReaderMode.InfiniteScroll);
      const page = query('scroller')!.querySelector('[data-index="5"]')!;
      page.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
      page.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientY: 50 }));
      await new Promise((resolve) => setTimeout(resolve, TAP_MAX_MS + 20));
      await settle();
      expect(fixture.nativeElement.querySelector('ion-action-sheet').isOpen).toBe(false);
    });

    it('lays out every page and opens at the last page viewed', async () => {
      await create(ReaderMode.InfiniteScroll);
      expect(query('scroller')!.querySelectorAll('.page')).toHaveLength(10);
      expect(pageNumber()).toBe('5 / 10');
    });

    it('opens with the controls hidden until a tap', async () => {
      await create(ReaderMode.InfiniteScroll);
      expect(top().classList).toContain('hidden');
      expect(bottom().classList).toContain('hidden');

      await tap(150, 'scroller');
      expect(top().classList).not.toContain('hidden');
      expect(bottom().classList).not.toContain('hidden');
    });

    it('keeps the controls hidden while the comic loads', async () => {
      plugin.openComic.mockReturnValueOnce(new Promise(() => undefined));
      await create(ReaderMode.InfiniteScroll);
      expect(query('scroller')).toBeNull();
      expect(top().classList).toContain('hidden');
    });

    it('shows the top bar when the comic cannot be opened', async () => {
      plugin.openComic.mockRejectedValueOnce(new Error('gone'));
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      await create(ReaderMode.InfiniteScroll);
      expect(top().classList).not.toContain('hidden');
    });

    it('zooms the pages with a double tap and toggles the controls with a single one', async () => {
      await create(ReaderMode.InfiniteScroll);
      await doubleTap(150, 'scroller');
      expect(zoomOf('scroller')).toBe('2.5');
      expect(bottom().classList).toContain('hidden');

      await tap(150, 'scroller');
      expect(bottom().classList).not.toContain('hidden');

      await doubleTap(150, 'scroller');
      expect(zoomOf('scroller')).toBe('1');
    });
  });

  it('keeps the spot being read in the middle when the phone is turned in infinite scroll', async () => {
    await create(ReaderMode.InfiniteScroll);
    const scroller = query('scroller')!;
    // Pages 1.5 times as tall as the screen is wide, one after the other.
    scroller.querySelectorAll<HTMLElement>('.page').forEach((page, index) => {
      Object.defineProperty(page, 'offsetHeight', { get: () => scroller.clientWidth * 1.5 });
      Object.defineProperty(page, 'offsetTop', { get: () => index * scroller.clientWidth * 1.5 });
    });
    Object.defineProperty(scroller, 'clientHeight', { get: () => (scroller.clientWidth === 400 ? 800 : 400) });

    await turnPhone('scroller', 400);
    // The middle of the screen is halfway down the fourth page.
    scroller.scrollTop = 3.5 * 600 - 400;
    await turnPhone('scroller', 400);
    await turnPhone('scroller', 800);
    expect(scroller.scrollTop).toBe(3.5 * 1200 - 200);

    await turnPhone('scroller', 400);
    expect(scroller.scrollTop).toBe(3.5 * 600 - 400);
  });

  describe.each([
    [ReaderMode.Paginated, 'pager'],
    [ReaderMode.InfiniteScroll, 'scroller'],
  ])('pinch in %s', (mode, testId) => {
    it('follows the moving midpoint, limits magnification and resumes single-finger scrolling', async () => {
      await create(mode);
      const viewport = query(testId)!;
      viewport.scrollTop = 500;
      expect(touch(viewport, 'touchstart', 100)).toBe(false);
      touch(viewport, 'touchstart', 100, 200);
      expect(touch(viewport, 'touchmove', 60, 260)).toBe(true);
      expect(zoomOf(testId)).toBe('2');
      expect(viewport.scrollLeft).toBe(140);
      expect(viewport.scrollTop).toBe(1200);
      touch(viewport, 'touchend', 60);
      expect(touch(viewport, 'touchmove', 70)).toBe(false);
      touch(viewport, 'touchstart', 130, 170);
      touch(viewport, 'touchmove', 50, 250);
      expect(zoomOf(testId)).toBe('5');
      touch(viewport, 'touchmove', 145, 155);
      expect(zoomOf(testId)).toBe('1');
      touch(viewport, 'touchcancel');
      expect(touch(viewport, 'touchmove', 100, 200)).toBe(false);
      expect(zoomOf(testId)).toBe('1');
    });

    it('cancels pending taps and does not turn a page or toggle controls on release', async () => {
      await create(mode);
      const viewport = query(testId)!;
      const hidden = top().classList.contains('hidden');
      const page = pageNumber();
      press(testId, 280);
      viewport.dispatchEvent(new MouseEvent('pointerdown', { clientX: 150, clientY: 200 }));
      touch(viewport, 'touchstart', 150, 200);
      touch(viewport, 'touchmove', 150, 225);
      touch(viewport, 'touchend', 150);
      viewport.dispatchEvent(new MouseEvent('pointerup', { clientX: 150, clientY: 200 }));
      touch(viewport, 'touchend');
      await waitForDoubleTap();
      await settle();
      expect(pageNumber()).toBe(page);
      expect(top().classList.contains('hidden')).toBe(hidden);
      expect(zoomOf(testId)).toBe('1.5');
      await doubleTap(150, testId);
      expect(zoomOf(testId)).toBe('1');
    });
  });

  it.each([
    [ReaderMode.Paginated, 'pager'],
    [ReaderMode.InfiniteScroll, 'scroller'],
  ])('lets pages go behind the notch only when chosen in Settings (%s)', async (mode, testId) => {
    await create(mode);
    expect(query(testId)!.classList).not.toContain('ignore-notch');
    ignoreNotch.set(true);
    await settle();
    expect(query(testId)!.classList).toContain('ignore-notch');
  });

  it('explains when the comic cannot be opened', async () => {
    plugin.openComic.mockRejectedValueOnce(new Error('gone'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await create(ReaderMode.Paginated);
    expect(query('reader-error')).not.toBeNull();
  });
});
