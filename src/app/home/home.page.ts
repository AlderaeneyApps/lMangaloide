import type { OnDestroy } from '@angular/core';
import {
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  linkedSignal,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import type { Gesture, GestureDetail, RadioGroupCustomEvent } from '@ionic/angular';
import {
  GestureController,
  IonActionSheet,
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonItem,
  IonPopover,
  IonRadio,
  IonRadioGroup,
  IonSearchbar,
  IonTitle,
  IonToast,
  IonToolbar,
  NavController,
  Platform,
} from '@ionic/angular';
import { TranslocoPipe } from '@jsverse/transloco';
import { addIcons } from 'ionicons';
import { close, libraryOutline, search, settingsOutline, shareOutline } from 'ionicons/icons';
import type { Subscription } from 'rxjs';

import type { Comic } from '../models/comic.model';
import { TAP_MAX_MS, isTap } from '../reader/gestures';
import { ComicsService } from '../services/comics.service';
import { LanguageService } from '../services/language.service';
import { LibraryService } from '../services/library.service';
import { LibraryTileComponent } from '../shared/library-tile/library-tile.component';
import { completesSwipeBack, startsSwipeBack } from '../shared/swipe-back';

import type { LibraryMatches } from './library-folders';
import { filterContents, folderContents, isInside, libraryCollator, searchLibrary } from './library-folders';

/** Where the search looks: in the folder shown, or in the whole library. */
type SearchScope = 'folder' | 'library';

/**
 * The library, browsed folder by folder like the folder it is stored in:
 * inside a subfolder, a tile leads back up, then come its subfolders and
 * its comics, each in alphabetical order. On iOS a swipe from the left edge
 * goes up a folder, like going back a page. The search narrows down the folder
 * shown, without looking inside its subfolders, or finds names anywhere in the
 * library, as the user chooses.
 */
@Component({
  selector: 'app-home',
  templateUrl: 'home.page.html',
  styleUrls: ['home.page.scss'],
  imports: [
    IonHeader,
    IonToolbar,
    IonTitle,
    IonToast,
    IonButtons,
    IonActionSheet,
    IonButton,
    IonSearchbar,
    IonPopover,
    IonRadioGroup,
    IonRadio,
    IonItem,
    IonContent,
    IonIcon,
    TranslocoPipe,
    LibraryTileComponent,
  ],
})
export class HomePage implements OnDestroy {
  private readonly comicsService = inject(ComicsService);
  private readonly library = inject(LibraryService);
  private readonly language = inject(LanguageService);
  private readonly platform = inject(Platform);
  private readonly nav = inject(NavController);
  private readonly gestures = inject(GestureController);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly content = viewChild(IonContent);
  private readonly searchbar = viewChild(IonSearchbar);
  private readonly contentElement = viewChild(IonContent, { read: ElementRef<HTMLElement> });

  private readonly comics = signal<Comic[]>([]);
  /** Folder names from the library folder down to the one shown. */
  protected readonly path = signal<string[]>([]);
  protected readonly loaded = signal(false);
  protected readonly covers = signal<ReadonlyMap<number, string>>(new Map());
  protected readonly isEmpty = computed(() => this.loaded() && this.comics().length === 0);
  protected readonly isIos = !this.library.needsFolder;
  protected readonly folderName = computed(() => this.path().at(-1) ?? null);
  private readonly collator = computed(() => libraryCollator(this.language.current()));
  protected readonly contents = computed(() => folderContents(this.comics(), this.path(), this.collator()));
  /** What is typed in the search bar; null while it is closed. Going to another folder closes it. */
  protected readonly search = linkedSignal<string[], string | null>({ source: this.path, computation: () => null });
  protected readonly isSearching = computed(() => this.search() !== null);
  /** Kept for the next searches until the app is closed. */
  protected readonly searchScope = signal<SearchScope>('folder');
  protected readonly searchLabel = computed(() =>
    this.searchScope() === 'library' ? 'home.search.openGeneral' : 'home.search.open',
  );
  /** Whether results from the whole library are shown. Until something is typed, the folder stays. */
  protected readonly searchesLibrary = computed(() => this.searchScope() === 'library' && !!this.search()?.trim());
  /** What matches the search, or the whole folder without one. Folders are given by their path. */
  protected readonly shown = computed<LibraryMatches>(() => {
    const term = this.search() ?? '';
    if (this.searchesLibrary()) {
      return searchLibrary(this.comics(), term, this.collator());
    }
    const { folders, comics } = filterContents(this.contents(), term);
    return { folders: folders.map((name) => [...this.path(), name]), comics };
  });
  protected readonly noMatches = computed(
    () => !!this.search()?.trim() && this.shown().folders.length === 0 && this.shown().comics.length === 0,
  );

  protected readonly selectedComic = signal<Comic | null>(null);
  protected readonly shareFailed = signal(false);
  private press?: { x: number; y: number; timer: ReturnType<typeof setTimeout> };
  private suppressClick = false;
  private readonly requestedCovers = new Set<number>();
  /** Bumped on every reload, so covers asked for before it are dropped. */
  private generation = 0;
  private backButton?: Subscription;
  private folderSwipe?: Gesture;
  /** When the finger last moved during a swipe back. */
  private lastSwipeMove = 0;

  constructor() {
    addIcons({ close, libraryOutline, search, settingsOutline, shareOutline });

    // Load the library now, and again whenever a scan ends or the folder changes.
    effect(() => {
      if (!this.library.isScanning()) {
        untracked(() => void this.reload());
      }
    });

    // Only the covers of the comics on screen are loaded.
    effect(() => {
      const { comics } = this.contents();
      untracked(() => this.loadMissingCovers(comics));
    });

    // Those found across the library wait for a pause in the typing: the first letters match most of it.
    effect((onCleanup) => {
      if (this.searchesLibrary()) {
        const { comics } = this.shown();
        const timer = setTimeout(() => this.loadMissingCovers(comics), 250);
        onCleanup(() => clearTimeout(timer));
      }
    });

    // Ready to type as soon as the search bar shows.
    effect(() => {
      const searchbar = this.searchbar();
      // setFocus() does nothing until the input is rendered, which getInputElement() waits for.
      void searchbar?.getInputElement().then(() => searchbar.setFocus());
    });
  }

  /** Android's back button closes the search, then goes up a folder, before it leaves the app. */
  ionViewDidEnter(): void {
    this.backButton = this.platform.backButton.subscribeWithPriority(10, (next) => {
      if (this.isSearching()) {
        this.toggleSearch();
      } else if (this.path().length > 0) {
        this.up();
      } else {
        next();
      }
    });
  }

  ionViewWillLeave(): void {
    this.cancelPress();
    this.selectedComic.set(null);
    this.backButton?.unsubscribe();
    this.folderSwipe?.enable(false);
  }

  /** iOS's swipe back from the left edge goes up a folder; at the top it does nothing. */
  ionViewWillEnter(): void {
    if (!this.platform.is('ios')) {
      return;
    }
    this.folderSwipe ??= this.gestures.create({
      el: this.host.nativeElement,
      gestureName: 'folder-swipe-back',
      gesturePriority: 100,
      direction: 'x',
      threshold: 10,
      canStart: (detail) => this.path().length > 0 && startsSwipeBack(detail.startX),
      onMove: (detail) => this.followSwipe(detail),
      onEnd: (detail) => void this.endSwipe(detail),
    });
    this.folderSwipe.enable(true);
  }

  ngOnDestroy(): void {
    this.cancelPress();
    this.folderSwipe?.destroy();
  }

  /** Goes to the folder at `path`. */
  protected open(path: string[]): void {
    this.path.set([...path]);
    void this.content()?.scrollToTop();
  }

  /** Opens the search bar, or closes it and shows the whole folder again. */
  protected toggleSearch(): void {
    this.search.update((term) => (term === null ? '' : null));
  }

  protected onSearch(term: string | null | undefined): void {
    this.search.set(term ?? '');
    void this.content()?.scrollToTop();
  }

  protected onSearchScopeChange(event: RadioGroupCustomEvent<SearchScope>): void {
    this.searchScope.set(event.detail.value);
    void this.content()?.scrollToTop();
  }

  /** The folder that holds the one or the comic at `path`, or null in the library folder itself. */
  protected locationOf(path: readonly string[]): string | null {
    return path.slice(0, -1).join(' / ') || null;
  }

  protected startPress(event: PointerEvent, comic: Comic): void {
    this.cancelPress();
    if (event.isPrimary === false || event.button !== 0) {
      return;
    }
    this.suppressClick = false;
    this.press = {
      x: event.clientX,
      y: event.clientY,
      timer: setTimeout(() => {
        this.press = undefined;
        this.suppressClick = true;
        this.selectedComic.set(comic);
      }, TAP_MAX_MS),
    };
  }

  protected movePress(event: PointerEvent): void {
    if (this.press && !isTap(this.press, { x: event.clientX, y: event.clientY }, 0)) {
      this.cancelPress();
      this.suppressClick = true;
    }
  }

  protected cancelPress(): void {
    clearTimeout(this.press?.timer);
    this.press = undefined;
  }

  protected async onSheetDismiss(role?: string): Promise<void> {
    const comic = this.selectedComic();
    this.selectedComic.set(null);
    if (role === 'share' && comic) {
      try {
        await this.library.shareArchive(comic.filePath);
      } catch {
        this.shareFailed.set(true);
      }
    }
  }

  protected read(comic: Comic, event: MouseEvent): void {
    // Releasing a long press can synthesize a click. Keyboard activation has no pointer clicks.
    if (this.selectedComic() || (this.suppressClick && event.detail > 0)) {
      return;
    }
    void this.nav.navigateForward(['/reader', comic.id]);
  }

  protected up(): void {
    this.path.update((path) => path.slice(0, -1));
    void this.content()?.scrollToTop();
  }

  /** The folder follows the finger off to the right. */
  private followSwipe(detail: GestureDetail): void {
    this.lastSwipeMove = detail.currentTime;
    const element = this.contentElement()?.nativeElement;
    if (element) {
      element.style.transform = `translateX(${Math.max(0, detail.deltaX)}px)`;
    }
  }

  /**
   * Let go past half the screen, or flicked: the folder slides away and its
   * parent slides in. Otherwise it springs back.
   */
  private async endSwipe(detail: GestureDetail): Promise<void> {
    const element = this.contentElement()?.nativeElement;
    if (!element) {
      return;
    }
    const width = element.clientWidth;
    const from = Math.max(0, detail.deltaX);
    // Ionic keeps the speed of the last movement; a finger that stopped before
    // letting go isn't flicking.
    const velocity = detail.currentTime - this.lastSwipeMove > 100 ? 0 : detail.velocityX;
    const goesBack = completesSwipeBack(detail.deltaX, velocity, width);
    const easing = 'cubic-bezier(0.32, 0.72, 0, 1)';
    await element
      .animate([{ transform: `translateX(${from}px)` }, { transform: `translateX(${goesBack ? width : 0}px)` }], {
        duration: 200,
        easing,
      })
      .finished.catch(() => undefined);
    element.style.transform = '';
    if (goesBack) {
      this.up();
      element.animate(
        [
          { transform: 'translateX(-30%)', opacity: 0.6 },
          { transform: 'none', opacity: 1 },
        ],
        {
          duration: 250,
          easing,
        },
      );
    }
  }

  private async reload(): Promise<void> {
    try {
      const comics = await this.comicsService.getAll();
      this.generation++;
      this.requestedCovers.clear();
      this.covers.set(new Map());
      this.comics.set(comics);
      // Stay in the folder shown, or the closest one above it that still has comics.
      let path = this.path();
      while (path.length > 0 && !comics.some((comic) => isInside(comic.relativePath, path))) {
        path = path.slice(0, -1);
      }
      this.path.set(path);
    } catch (error) {
      console.error('Could not load the library', error);
    } finally {
      this.loaded.set(true);
    }
  }

  private loadMissingCovers(comics: readonly Comic[]): void {
    const missing = comics.map((comic) => comic.id).filter((id) => !this.requestedCovers.has(id));
    if (missing.length > 0) {
      void this.loadCovers(missing);
    }
  }

  private async loadCovers(ids: number[]): Promise<void> {
    const generation = this.generation;
    ids.forEach((id) => this.requestedCovers.add(id));
    try {
      const found = await this.comicsService.getCovers(ids);
      if (generation === this.generation) {
        this.covers.update((covers) => new Map([...covers, ...found]));
      }
    } catch (error) {
      console.error('Could not load the covers', error);
    }
  }
}
