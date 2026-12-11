import type { OnDestroy } from '@angular/core';
import { Component, ElementRef, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import type { Gesture, GestureDetail } from '@ionic/angular';
import {
  GestureController,
  IonContent,
  IonHeader,
  IonIcon,
  IonTitle,
  IonToolbar,
  NavController,
  Platform,
} from '@ionic/angular';
import { TranslocoPipe } from '@jsverse/transloco';
import { addIcons } from 'ionicons';
import { libraryOutline } from 'ionicons/icons';
import type { Subscription } from 'rxjs';

import type { Comic } from '../models/comic.model';
import { ComicsService } from '../services/comics.service';
import { LanguageService } from '../services/language.service';
import { LibraryService } from '../services/library.service';
import { LibraryTileComponent } from '../shared/library-tile/library-tile.component';
import { completesSwipeBack, startsSwipeBack } from '../shared/swipe-back';

import { folderContents, isInside, libraryCollator } from './library-folders';

/**
 * The library, browsed folder by folder like the folder it is stored in:
 * inside a subfolder, a tile leads back up, then come its subfolders and
 * its comics, each in alphabetical order. On iOS a swipe from the left edge
 * goes up a folder, like going back a page.
 */
@Component({
  selector: 'app-home',
  templateUrl: 'home.page.html',
  styleUrls: ['home.page.scss'],
  imports: [IonHeader, IonToolbar, IonTitle, IonContent, IonIcon, TranslocoPipe, LibraryTileComponent],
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
  private readonly contentElement = viewChild(IonContent, { read: ElementRef<HTMLElement> });

  private readonly comics = signal<Comic[]>([]);
  /** Folder names from the library folder down to the one shown. */
  protected readonly path = signal<string[]>([]);
  protected readonly loaded = signal(false);
  protected readonly covers = signal<ReadonlyMap<number, string>>(new Map());
  protected readonly isEmpty = computed(() => this.loaded() && this.comics().length === 0);
  protected readonly isIos = !this.library.needsFolder;
  protected readonly folderName = computed(() => this.path().at(-1) ?? null);
  protected readonly contents = computed(() =>
    folderContents(this.comics(), this.path(), libraryCollator(this.language.current())),
  );

  private readonly requestedCovers = new Set<number>();
  /** Bumped on every reload, so covers asked for before it are dropped. */
  private generation = 0;
  private backButton?: Subscription;
  private folderSwipe?: Gesture;
  /** When the finger last moved during a swipe back. */
  private lastSwipeMove = 0;

  constructor() {
    addIcons({ libraryOutline });

    // Load the library now, and again whenever a scan ends or the folder changes.
    effect(() => {
      if (!this.library.isScanning()) {
        untracked(() => void this.reload());
      }
    });

    // Only the covers of the comics on screen are loaded.
    effect(() => {
      const missing = this.contents()
        .comics.map((comic) => comic.id)
        .filter((id) => !this.requestedCovers.has(id));
      if (missing.length > 0) {
        untracked(() => void this.loadCovers(missing));
      }
    });
  }

  /** Android's back button goes up a folder before it leaves the app. */
  ionViewDidEnter(): void {
    this.backButton = this.platform.backButton.subscribeWithPriority(10, (next) => {
      if (this.path().length > 0) {
        this.up();
      } else {
        next();
      }
    });
  }

  ionViewWillLeave(): void {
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
    this.folderSwipe?.destroy();
  }

  protected open(folder: string): void {
    this.path.update((path) => [...path, folder]);
    void this.content()?.scrollToTop();
  }

  protected read(comic: Comic): void {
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
      element.animate([{ transform: 'translateX(-30%)', opacity: 0.6 }, { transform: 'none', opacity: 1 }], {
        duration: 250,
        easing,
      });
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
