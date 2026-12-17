import { computed, signal } from '@angular/core';
import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import type { GestureConfig } from '@ionic/angular';
import { GestureController, NavController, Platform } from '@ionic/angular';
import { TranslocoTestingModule } from '@jsverse/transloco';
import { Subscription } from 'rxjs';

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
    shareArchive: vi.fn(),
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
          langs: {
            en: {
              home: {
                title: 'Home',
                shareArchive: 'Share file',
                search: {
                  open: 'Search',
                  openGeneral: 'Search all',
                  close: 'Close',
                  noMatches: 'No {{term}}',
                  noMatchesGeneral: 'No {{term}} anywhere',
                },
              },
              common: { back: 'Back', cancel: 'Cancel' },
            },
          },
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

  describe('sharing a comic', () => {
    afterEach(() => document.querySelectorAll('ion-action-sheet').forEach((sheet) => sheet.remove()));

    async function holdComic() {
      await create();
      const navigate = vi.spyOn(TestBed.inject(NavController), 'navigateForward').mockResolvedValue(true);
      const tile = fixture.nativeElement.querySelector('[data-testid="tile-comic"] button') as HTMLElement;
      tile.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
      const sheet = document.querySelector('ion-action-sheet')!;
      await vi.waitFor(
        () => {
          fixture.detectChanges();
          expect(sheet.isOpen).toBe(true);
        },
        { timeout: 2000 },
      );
      tile.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
      tile.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
      expect(navigate).not.toHaveBeenCalled();
      expect(library.shareArchive).not.toHaveBeenCalled();
      return { sheet, tile, navigate };
    }

    it('offers the original archive in the same iOS sheet as the reader', async () => {
      const { sheet } = await holdComic();
      expect(sheet.header).toBe('Single.cbz');
      expect(sheet.mode).toBe('ios');
      expect(sheet.textContent).toContain('Share file');
      sheet.querySelector<HTMLElement>('.action-sheet-button')!.click();
      await vi.waitFor(() => expect(library.shareArchive).toHaveBeenCalledWith('loc:Single.cbz'));
    });

    it('cancels without sharing and opens the reader on the next tap', async () => {
      const { sheet, tile, navigate } = await holdComic();
      sheet.querySelector<HTMLElement>('.action-sheet-cancel')!.click();
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(sheet.isOpen).toBe(false);
      });
      expect(library.shareArchive).not.toHaveBeenCalled();
      tile.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
      tile.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
      tile.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
      expect(navigate).toHaveBeenCalledWith(['/reader', 1]);
    });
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

  describe('search', () => {
    const toggle = (): HTMLElement => fixture.nativeElement.querySelector('[data-testid="search-toggle"]');
    /** Ionic hands the label over to the native button inside. */
    const label = () => toggle().shadowRoot!.querySelector('button')!.getAttribute('aria-label');
    const bar = (): HTMLElement | null => fixture.nativeElement.querySelector('[data-testid="search-bar"]');
    const noMatches = (): HTMLElement | null => fixture.nativeElement.querySelector('[data-testid="search-empty"]');
    const names = () => tiles().map((tile) => tile.name);

    async function clickToggle(): Promise<void> {
      toggle().click();
      await settle();
    }

    async function type(value: string): Promise<void> {
      bar()!.dispatchEvent(new CustomEvent('ionInput', { detail: { value } }));
      await settle();
    }

    it('opens a search bar under the header bar, with the whole folder still shown', async () => {
      await create();
      expect(bar()).toBeNull();
      expect(label()).toBe('Search');

      await clickToggle();
      expect(bar()!.closest('ion-toolbar')!.previousElementSibling!.contains(toggle())).toBe(true);
      await vi.waitFor(() => expect(label()).toBe('Close'));
      expect(names()).toEqual(['Comics', 'Manga', 'Single']);
    });

    it('filters the folders and comics of the folder shown, ignoring case', async () => {
      await create();
      await clickToggle();
      await type('MANG');
      expect(names()).toEqual(['Manga']);
      await type('sing');
      expect(names()).toEqual(['Single']);
      expect(noMatches()).toBeNull();
    });

    it('says so when nothing matches, without looking inside subfolders', async () => {
      await create();
      await clickToggle();
      await type('Akira');
      expect(names()).toEqual([]);
      expect(noMatches()!.textContent).toContain('No Akira');
    });

    it('clears the search when closed', async () => {
      await create();
      await clickToggle();
      await type('nothing');
      await clickToggle();
      expect(bar()).toBeNull();
      expect(noMatches()).toBeNull();
      expect(names()).toEqual(['Comics', 'Manga', 'Single']);

      await clickToggle();
      expect(names()).toEqual(['Comics', 'Manga', 'Single']);
    });

    it('closes when going into a folder or back up', async () => {
      await create();
      await clickToggle();
      await type('manga');
      await clickTile('Manga');
      expect(bar()).toBeNull();
      expect(names()).toEqual(['Back', 'Berserk', 'Akira']);

      await clickToggle();
      await type('akira');
      expect(names()).toEqual(['Back', 'Akira']);
      await clickTile('Back');
      expect(bar()).toBeNull();
      expect(names()).toEqual(['Comics', 'Manga', 'Single']);
    });

    it("closes with Android's back button before going up a folder", async () => {
      await create();
      let back: ((next: () => void) => void) | undefined;
      vi.spyOn(TestBed.inject(Platform).backButton, 'subscribeWithPriority').mockImplementation((_, callback) => {
        back = callback as typeof back;
        return new Subscription();
      });
      fixture.componentInstance.ionViewDidEnter();
      const leave = vi.fn();
      await clickTile('Manga');
      await clickToggle();

      back!(leave);
      await settle();
      expect(bar()).toBeNull();
      expect(title()).toBe('Manga');

      back!(leave);
      await settle();
      expect(title()).toBe('Home');
      expect(leave).not.toHaveBeenCalled();
    });

    describe('in the whole library', () => {
      /** The menu, which Ionic moves out of the page while it is open. */
      const menu = () => document.querySelector<HTMLElement & { value: string }>('[data-testid="search-scope"]');
      const locations = () =>
        [...fixture.nativeElement.querySelectorAll('app-library-tile')].map(
          (tile: HTMLElement) => tile.querySelector('.location')?.textContent?.trim() ?? null,
        );

      async function chooseScope(value: string): Promise<void> {
        fixture.nativeElement.querySelector('[data-testid="search-options"]').click();
        await vi.waitFor(() => {
          fixture.detectChanges();
          expect(menu()).not.toBeNull();
        });
        menu()!.dispatchEvent(new CustomEvent('ionChange', { detail: { value } }));
        await settle();
      }

      afterEach(() => document.querySelectorAll('ion-popover').forEach((popover) => popover.remove()));

      it('searches the folder shown unless the menu says otherwise', async () => {
        await create();
        await clickToggle();
        await type('vol');
        expect(names()).toEqual([]);

        await chooseScope('library');
        expect(names()).toEqual(['Vol 2', 'Vol 10']);
        expect(locations()).toEqual(['Manga / Berserk', 'Manga / Berserk']);

        await chooseScope('folder');
        expect(names()).toEqual([]);
      });

      it('finds comics and folders outside the folder shown, and opens them there', async () => {
        await create();
        await clickTile('Comics');
        await clickToggle();
        await chooseScope('library');
        expect(names()).toEqual(['Back', 'Saga']);

        await type('s');
        expect(names()).toEqual(['Berserk', 'Comics', 'Saga', 'Single']);
        expect(locations()).toEqual(['Manga', null, 'Comics', null]);

        await clickTile('Berserk');
        expect(bar()).toBeNull();
        expect(title()).toBe('Berserk');
        expect(names()).toEqual(['Back', 'Vol 2', 'Vol 10']);
        await clickTile('Back');
        expect(title()).toBe('Manga');
      });

      it('loads the covers of what it finds', async () => {
        await create();
        await clickToggle();
        await chooseScope('library');
        await type('akira');
        await vi.waitFor(() => expect(comics.getCovers).toHaveBeenLastCalledWith([4]));
      });

      it('says so when nothing matches anywhere', async () => {
        await create();
        await clickToggle();
        await chooseScope('library');
        await type('xyz');
        expect(noMatches()!.textContent).toContain('No xyz anywhere');
      });
    });

    it('stays open when a scan ends in the same folder', async () => {
      await create();
      await clickToggle();
      await type('single');
      state.set({ phase: 'listing' });
      await settle();
      state.set({ phase: 'done', total: 5, added: 0, removed: 0, damaged: 0 });
      await settle();
      expect(names()).toEqual(['Single']);
    });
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
