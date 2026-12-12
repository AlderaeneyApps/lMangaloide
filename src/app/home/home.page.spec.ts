import { computed, signal } from '@angular/core';
import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import type { GestureConfig } from '@ionic/angular';
import { GestureController, Platform } from '@ionic/angular';
import { TranslocoTestingModule } from '@jsverse/transloco';

import type { Comic } from '../models/comic.model';
import { ComicsService } from '../services/comics.service';
import { LanguageService } from '../services/language.service';
import type { ScanState } from '../services/library.service';
import { LibraryService } from '../services/library.service';

import { HomePage } from './home.page';

const comic = (id: number, relativePath: string): Comic => ({
  id,
  fileName: relativePath.split('/').pop()!,
  filePath: `loc:${relativePath}`,
  relativePath,
  position: id,
  lastViewedPage: 0,
  createdAt: '',
  updatedAt: '',
});

describe('HomePage', () => {
  let fixture: ComponentFixture<HomePage>;
  const state = signal<ScanState>({ phase: 'idle' });
  const library = {
    state,
    needsFolder: false,
    isScanning: computed(() => state().phase === 'listing' || state().phase === 'reading'),
  };
  const comics = {
    getAll: vi.fn(async (): Promise<Comic[]> => []),
    getCovers: vi.fn(async (ids: readonly number[]) => new Map(ids.map((id) => [id, `data:cover${id}`]))),
  };

  /** The swipe back Home sets up, as handed to Ionic's gesture controller. */
  let swipe: GestureConfig | undefined;
  const gesture = { enable: vi.fn(), destroy: vi.fn() };
  const gestures = {
    create: vi.fn((config: GestureConfig) => {
      swipe = config;
      return gesture;
    }),
  };

  async function create(): Promise<void> {
    await TestBed.configureTestingModule({
      imports: [
        HomePage,
        TranslocoTestingModule.forRoot({
          langs: { en: { home: { title: 'Home' }, common: { back: 'Back' } } },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
        }),
      ],
      providers: [
        { provide: ComicsService, useValue: comics },
        { provide: LibraryService, useValue: library },
        { provide: LanguageService, useValue: { current: signal('en') } },
        { provide: GestureController, useValue: gestures },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(HomePage);
    await settle();
  }

  /** Renders until the page is still: loading the library, then its covers, takes a few rounds. */
  async function settle(): Promise<void> {
    for (let round = 0; round < 3; round++) {
      fixture.detectChanges();
      await fixture.whenStable();
    }
    fixture.detectChanges();
  }

  const tiles = (): { kind: string | null; name: string }[] =>
    [...fixture.nativeElement.querySelectorAll('app-library-tile')].map((tile: HTMLElement) => ({
      kind: tile.querySelector('button')!.getAttribute('data-kind'),
      name: tile.querySelector('.name')!.textContent!.trim(),
    }));
  const title = (): string => fixture.nativeElement.querySelector('ion-title').textContent.trim();

  async function clickTile(name: string): Promise<void> {
    const tile = [...fixture.nativeElement.querySelectorAll('app-library-tile')].find(
      (t: HTMLElement) => t.querySelector('.name')!.textContent!.trim() === name,
    ) as HTMLElement;
    tile.querySelector('button')!.click();
    await settle();
  }

  beforeEach(() => {
    vi.clearAllMocks();
    swipe = undefined;
    state.set({ phase: 'idle' });
    comics.getAll.mockResolvedValue([
      comic(1, 'Single.cbz'),
      comic(2, 'Manga/Berserk/Vol 10.cbz'),
      comic(3, 'Manga/Berserk/Vol 2.cbz'),
      comic(4, 'Manga/Akira.cbz'),
      comic(5, 'Comics/Saga.cbz'),
    ]);
  });

  it('starts at the library folder: folders first, then comics', async () => {
    await create();
    expect(title()).toBe('Home');
    expect(tiles()).toEqual([
      { kind: 'folder', name: 'Comics' },
      { kind: 'folder', name: 'Manga' },
      { kind: 'comic', name: 'Single' },
    ]);
  });

  it('goes into folders behind a way back, and back up', async () => {
    await create();
    await clickTile('Manga');
    expect(title()).toBe('Manga');
    expect(tiles()).toEqual([
      { kind: 'back', name: 'Back' },
      { kind: 'folder', name: 'Berserk' },
      { kind: 'comic', name: 'Akira' },
    ]);

    await clickTile('Berserk');
    expect(tiles().map((t) => t.name)).toEqual(['Back', 'Vol 2', 'Vol 10']);

    await clickTile('Back');
    await clickTile('Back');
    expect(title()).toBe('Home');
    expect(tiles()[0]).toEqual({ kind: 'folder', name: 'Comics' });
  });

  describe('swipe back on iOS', () => {
    const detail = (startX: number, deltaX: number, velocityX = 0, currentTime = 1000) =>
      ({ startX, deltaX, velocityX, currentTime }) as Parameters<NonNullable<GestureConfig['canStart']>>[0];

    async function enterOnIos(): Promise<void> {
      await create();
      vi.spyOn(TestBed.inject(Platform), 'is').mockImplementation((name) => name === 'ios');
      // jsdom doesn't animate; the slides end at once.
      HTMLElement.prototype.animate = vi.fn(() => ({ finished: Promise.resolve() }) as unknown as Animation);
      // Nor does it lay out: give the page the width of a phone.
      const content = fixture.nativeElement.querySelector('ion-content') as HTMLElement;
      Object.defineProperty(content, 'clientWidth', { value: 400, configurable: true });
      fixture.componentInstance.ionViewWillEnter();
    }

    it('does nothing in the library folder itself', async () => {
      await enterOnIos();
      expect(swipe!.canStart!(detail(10, 0))).toBe(false);
    });

    it('goes up a folder when swiped from the left edge', async () => {
      await enterOnIos();
      await clickTile('Manga');
      await clickTile('Berserk');
      expect(swipe!.canStart!(detail(10, 0))).toBe(true);
      expect(swipe!.canStart!(detail(200, 0))).toBe(false);

      swipe!.onMove!(detail(10, 150, 0.5, 1000));
      swipe!.onEnd!(detail(10, 160, 0.5, 1020));
      await settle();
      expect(title()).toBe('Manga');
    });

    it('stays in the folder when the swipe is let go early', async () => {
      await enterOnIos();
      await clickTile('Manga');
      swipe!.onEnd!(detail(10, 40, 0.05));
      await settle();
      expect(title()).toBe('Manga');
    });

    it('stays in the folder when the finger stopped before letting go', async () => {
      await enterOnIos();
      await clickTile('Manga');
      swipe!.onMove!(detail(10, 150, 0.6, 1000));
      // Held still for 300ms: Ionic still reports the earlier speed.
      swipe!.onEnd!(detail(10, 150, 0.6, 1300));
      await settle();
      expect(title()).toBe('Manga');
    });

    it("isn't set up on Android, which has its back button", async () => {
      await create();
      fixture.componentInstance.ionViewWillEnter();
      expect(gestures.create).not.toHaveBeenCalled();
    });
  });

  it('only loads the covers of the comics on screen', async () => {
    await create();
    expect(comics.getCovers).toHaveBeenCalledWith([1]);
    expect(fixture.nativeElement.querySelector('img').getAttribute('src')).toBe('data:cover1');

    await clickTile('Manga');
    expect(comics.getCovers).toHaveBeenLastCalledWith([4]);
  });

  it('reloads when a scan ends, staying in the closest folder that still exists', async () => {
    await create();
    await clickTile('Manga');
    await clickTile('Berserk');

    state.set({ phase: 'listing' });
    await settle();
    comics.getAll.mockResolvedValue([comic(1, 'Single.cbz'), comic(4, 'Manga/Akira.cbz')]);
    state.set({ phase: 'done', total: 2, added: 0, removed: 3, damaged: 0 });
    await settle();

    expect(title()).toBe('Manga');
    expect(tiles().map((t) => t.name)).toEqual(['Back', 'Akira']);
  });

  it('explains how to add comics when the library is empty', async () => {
    comics.getAll.mockResolvedValue([]);
    await create();
    expect(fixture.nativeElement.querySelector('[data-testid="library-empty"]')).not.toBeNull();
  });
});
