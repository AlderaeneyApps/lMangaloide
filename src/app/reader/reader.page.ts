import type { ElementRef, OnDestroy } from '@angular/core';
import {
  Component,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { App } from '@capacitor/app';
import type { PluginListenerHandle } from '@capacitor/core';
import { Capacitor } from '@capacitor/core';
import { Share } from '@capacitor/share';
import { StatusBar } from '@capacitor/status-bar';
import {
  IonActionSheet,
  IonBackButton,
  IonButton,
  IonButtons,
  IonContent,
  IonIcon,
  IonRange,
  IonSpinner,
  IonTitle,
  IonToast,
  IonToolbar,
  Platform,
} from '@ionic/angular';
import type { RangeCustomEvent } from '@ionic/angular';
import { TranslocoPipe } from '@jsverse/transloco';
import { addIcons } from 'ionicons';
import { alertCircleOutline, shareOutline } from 'ionicons/icons';

import type { Comic } from '../models/comic.model';
import { ReaderMode } from '../models/settings.model';
import { COMIC_LIBRARY } from '../native/comic-library';
import { ComicsService } from '../services/comics.service';
import { SettingsService } from '../services/settings.service';
import { comicTitle } from '../shared/library-tile/library-tile.component';
import { startsSwipeBack } from '../shared/swipe-back';

import type { TapPoint } from './gestures';
import { DOUBLE_TAP_MS, MAX_ZOOM, TAP_MAX_MS, ZOOM, isDoubleTap, isTap, measurePinch, zoomScroll } from './gestures';
import { pageStep, swipeSide, tapZone } from './page-turn';

/** How long the reader waits after the last page change before saving it. */
const SAVE_DELAY_MS = 500;
/** Pages read ahead (and behind) in page by page mode, so turning feels instant. */
const PRELOAD = 2;

/**
 * Reads a comic page by page or as one long scroll, as chosen in Settings,
 * and opens it again at the last page viewed. A double tap zooms in on the
 * point tapped, or back out; while zoomed the page pans with the finger.
 */
@Component({
  selector: 'app-reader',
  templateUrl: 'reader.page.html',
  styleUrls: ['reader.page.scss'],
  host: { '(document:keydown)': 'onKeydown($event)' },
  imports: [
    IonContent,
    IonToolbar,
    IonButtons,
    IonBackButton,
    IonTitle,
    IonRange,
    IonSpinner,
    IonIcon,
    IonButton,
    IonActionSheet,
    IonToast,
    TranslocoPipe,
  ],
})
export class ReaderPage implements OnDestroy {
  private readonly plugin = inject(COMIC_LIBRARY);
  private readonly comics = inject(ComicsService);
  private readonly settings = inject(SettingsService);
  private readonly injector = inject(Injector);
  private readonly platform = inject(Platform);
  private readonly scroller = viewChild<ElementRef<HTMLElement>>('scroller');
  private readonly pager = viewChild<ElementRef<HTMLElement>>('pager');

  /** The comic's id, from the route. */
  readonly id = input.required<string>();

  /** Chosen when the comic opens; changing it in Settings applies to the next comic. */
  protected readonly mode = this.settings.readerMode();
  protected readonly ReaderMode = ReaderMode;
  /** Lets pages go behind the notch; the controls always stay clear of it. */
  protected readonly ignoreNotch = this.settings.ignoreNotch;
  protected readonly comic = signal<Comic | null>(null);
  protected readonly title = computed(() => {
    const comic = this.comic();
    return comic ? comicTitle(comic.fileName) : '';
  });
  protected readonly pageCount = signal(0);
  /** Zero-based index of the page being viewed. */
  protected readonly page = signal(0);
  protected readonly pageIndexes = computed(() => Array.from({ length: this.pageCount() }, (_, index) => index));
  /** The WebView displays the converted URL, while the share sheet needs the native file. */
  protected readonly images = signal<ReadonlyMap<number, { url: string; path: string }>>(new Map());
  protected readonly selectedPage = signal<number | null>(null);
  protected readonly shareFailed = signal(false);
  protected readonly sharing = signal(false);
  protected readonly status = signal<'loading' | 'ready' | 'empty' | 'error'>('loading');
  /** Infinite scroll opens with just the pages; a tap brings the controls up. */
  protected readonly controlsVisible = signal(this.mode !== ReaderMode.InfiniteScroll);
  /** The top bar also shows when the comic can't be read, as the way back. */
  protected readonly topBarVisible = computed(
    () => this.controlsVisible() || this.status() === 'empty' || this.status() === 'error',
  );
  /** Magnification from a pinch or double tap. */
  protected readonly zoom = signal(1);
  /** The page slider runs the way the pages turn. */
  protected readonly sliderDirection = computed(() =>
    this.mode === ReaderMode.Paginated && pageStep('left', this.settings.readingDirection()) === 1 ? 'rtl' : 'ltr',
  );

  private readonly requested = new Set<number>();
  private saveTimer?: ReturnType<typeof setTimeout>;
  private savedPage?: number;
  /** Where and when the finger (or mouse button) went down. */
  private longPressTimer?: ReturnType<typeof setTimeout>;
  private press?: { id: number; point: TapPoint; time: number };
  /** A tap waiting to see whether a second one makes it a double tap. */
  private pendingTap?: { point: TapPoint; action: () => void; timer: ReturnType<typeof setTimeout> };
  private pinch?: { distance: number; zoom: number; center: TapPoint };
  private observer?: IntersectionObserver;
  private scrollFrame?: number;
  private resizeObserver?: ResizeObserver;
  /** Width of the reading area when it was last laid out; it changes when the phone is turned. */
  private width = 0;
  /** What was in the middle of the screen: a page and how far down it, from 0 to 1. */
  private anchor = { page: 0, offset: 0 };
  private pauseListener?: Promise<PluginListenerHandle>;
  private closed = false;

  constructor() {
    addIcons({ alertCircleOutline, shareOutline });

    effect(() => {
      const id = Number(this.id());
      untracked(() => void this.open(id));
    });

    // Page by page: keep the pages around the current one ready.
    effect(() => {
      if (this.mode !== ReaderMode.Paginated || this.status() !== 'ready') {
        return;
      }
      const page = this.page();
      untracked(() => {
        for (let index = page - PRELOAD; index <= page + PRELOAD; index++) {
          void this.loadPage(index);
        }
      });
    });

    // Save where the reader is, shortly after they stop turning pages.
    effect(() => {
      const page = this.page();
      if (this.status() === 'ready') {
        untracked(() => this.saveSoon(page));
      }
    });

    effect(() => {
      const visible = this.topBarVisible();
      if (Capacitor.isNativePlatform()) {
        void (visible ? StatusBar.show() : StatusBar.hide()).catch(() => undefined);
      }
    });

    if (Capacitor.isNativePlatform()) {
      this.pauseListener = App.addListener('pause', () => void this.saveNow());
    }
  }

  ionViewWillLeave(): void {
    void this.close();
  }

  ngOnDestroy(): void {
    void this.close();
  }

  // Page by page

  /**
   * Taps and swipes are read from pointer events rather than clicks: iOS
   * turns two quick taps into a single click, which would hide double taps.
   */
  protected onPress(event: PointerEvent): void {
    this.onPressCancel();
    if (event.isPrimary === false || event.button !== 0) {
      return;
    }
    this.press = { id: event.pointerId, point: { x: event.clientX, y: event.clientY }, time: event.timeStamp };
    if (this.mode === ReaderMode.InfiniteScroll) {
      const index = Number((event.target as Element).closest<HTMLElement>('.page')?.dataset['index']);
      if (this.images().has(index)) {
        this.longPressTimer = setTimeout(() => {
          this.onPressCancel();
          this.selectedPage.set(index);
        }, TAP_MAX_MS);
      }
    }
  }

  protected onScrollerMove(event: PointerEvent): void {
    if (this.press && !isTap(this.press.point, { x: event.clientX, y: event.clientY }, 0)) {
      this.onPressCancel();
    }
  }

  protected onPressCancel(): void {
    clearTimeout(this.longPressTimer);
    this.press = undefined;
  }

  protected onSheetDismiss(role?: string): void {
    const index = this.selectedPage();
    this.selectedPage.set(null);
    if (role === 'share' && index !== null) {
      void this.sharePage(index);
    }
  }

  protected async sharePage(index: number): Promise<void> {
    const image = this.images().get(index);
    if (!image || this.sharing()) {
      return;
    }
    this.sharing.set(true);
    try {
      await Share.share({ files: [new URL(image.path, 'file:///').href] });
    } catch (error) {
      if (!(error instanceof Error && error.message === 'Share canceled')) {
        this.shareFailed.set(true);
      }
    } finally {
      this.sharing.set(false);
    }
  }

  protected onPagerRelease(event: PointerEvent): void {
    const press = this.release(event);
    if (!press) {
      return;
    }
    const target = event.currentTarget as HTMLElement;
    const end = { x: event.clientX, y: event.clientY };
    if (isTap(press.point, end, event.timeStamp - press.time)) {
      const zone = tapZone(end.x - target.getBoundingClientRect().left, target.clientWidth);
      this.onTap(end, target, () => (zone === 'center' ? this.toggleControls() : this.turn(zone)));
      return;
    }
    // Zoomed in, a swipe pans the page instead of turning it. On iOS a swipe
    // from the left edge goes back to the library, so it doesn't turn either.
    const backSwipe = this.platform.is('ios') && startsSwipeBack(press.point.x);
    const side = this.zoom() === 1 && !backSwipe ? swipeSide(end.x - press.point.x, end.y - press.point.y) : null;
    if (side) {
      this.turn(side);
    }
  }

  protected onKeydown(event: KeyboardEvent): void {
    if (this.mode !== ReaderMode.Paginated) {
      return;
    }
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      this.turn(event.key === 'ArrowLeft' ? 'left' : 'right');
    }
  }

  /** Turns the page as a tap on that side of the screen does, in the direction chosen in Settings. */
  protected turn(side: 'left' | 'right'): void {
    this.goTo(this.page() + pageStep(side, this.settings.readingDirection()));
  }

  // Infinite scroll

  protected onScrollerRelease(event: PointerEvent): void {
    const press = this.release(event);
    const end = { x: event.clientX, y: event.clientY };
    if (press && isTap(press.point, end, event.timeStamp - press.time)) {
      this.onTap(end, event.currentTarget as HTMLElement, () => this.toggleControls());
    }
  }

  protected onScroll(): void {
    this.onPressCancel();
    if (this.scrollFrame === undefined) {
      this.scrollFrame = requestAnimationFrame(() => {
        this.scrollFrame = undefined;
        // Just turned: the old scroll position means nothing until onResize() moves it.
        if (this.scroller()?.nativeElement.clientWidth === this.width) {
          this.page.set(this.pageInView());
          this.rememberPlace();
        }
      });
    }
  }

  /**
   * Pages wait in placeholders the shape of a typical page. When one above the
   * screen gets its real height, the scroll moves by the difference, so what
   * is on screen stays put. (The browser's own scroll anchoring is off, to
   * work the same everywhere.)
   */
  protected onPageLoaded(event: Event): void {
    const element = (event.target as HTMLElement).parentElement;
    const scroller = this.scroller()?.nativeElement;
    if (!element || !scroller || element.classList.contains('loaded')) {
      return;
    }
    const placeholderHeight = element.offsetWidth * 1.5;
    const wasAbove = element.offsetTop + placeholderHeight <= scroller.scrollTop + 1;
    element.classList.add('loaded');
    if (wasAbove) {
      scroller.scrollTop += element.offsetHeight - placeholderHeight;
    }
    this.rememberPlace();
  }

  // Both modes

  // Touch events let us prevent native scrolling only for a two-finger gesture.
  protected onTouchChange(event: TouchEvent): void {
    this.pinch = undefined;
    if (event.touches.length < 2) {
      return;
    }
    this.onPressCancel();
    clearTimeout(this.pendingTap?.timer);
    this.pendingTap = undefined;
    if (event.cancelable) {
      event.preventDefault();
    }
    if (event.touches.length === 2) {
      const center = measurePinch(event.touches, event.currentTarget as HTMLElement);
      this.pinch = { distance: center.distance, zoom: this.zoom(), center };
    }
  }

  protected onPinch(event: TouchEvent): void {
    const pinch = this.pinch;
    if (!pinch || event.touches.length !== 2) {
      return;
    }
    if (event.cancelable) {
      event.preventDefault();
    }
    const container = event.currentTarget as HTMLElement;
    const center = measurePinch(event.touches, container);
    if (!pinch.distance) {
      this.onTouchChange(event);
      return;
    }
    const from = this.zoom();
    const to = Math.max(1, Math.min(MAX_ZOOM, (pinch.zoom * center.distance) / pinch.distance));
    this.setZoom(
      container,
      to,
      zoomScroll(container.scrollLeft, pinch.center.x, from, to, center.x),
      zoomScroll(container.scrollTop, pinch.center.y, from, to, center.y),
    );
    pinch.center = center;
  }

  /** Moves to a page: from the slider in either mode. */
  protected onSlider(event: RangeCustomEvent): void {
    const index = Number(event.detail.value) - 1;
    if (this.mode === ReaderMode.InfiniteScroll) {
      this.scrollToPage(index);
    }
    this.goTo(index);
  }

  protected toggleControls(): void {
    this.controlsVisible.update((visible) => !visible);
  }

  private goTo(index: number): void {
    if (index >= 0 && index < this.pageCount()) {
      if (this.mode === ReaderMode.Paginated && index !== this.page()) {
        // Each page starts unzoomed, from its top.
        const pager = this.pager()?.nativeElement;
        if (pager) {
          this.pinch = undefined;
          this.setZoom(pager, 1, 0, 0);
        }
      }
      this.page.set(index);
    }
  }

  /**
   * Runs a single tap's action once it's clear no second tap is coming; two
   * taps close together zoom in on that point instead, or back out.
   */
  private onTap(end: TapPoint, container: HTMLElement, single: () => void): void {
    const bounds = container.getBoundingClientRect();
    const point = { x: end.x - bounds.left, y: end.y - bounds.top };
    const pending = this.pendingTap;
    this.pendingTap = undefined;
    if (pending) {
      clearTimeout(pending.timer);
      if (isDoubleTap(pending.point, point)) {
        this.toggleZoom(container, point);
        return;
      }
      // Two taps far apart: the first one counts on its own, right away.
      pending.action();
    }
    const timer = setTimeout(() => {
      this.pendingTap = undefined;
      single();
    }, DOUBLE_TAP_MS);
    this.pendingTap = { point, action: single, timer };
  }

  /** The press this pointer lifting ends, if it started one. */
  private release(event: PointerEvent): { point: TapPoint; time: number } | undefined {
    const press = this.press;
    this.onPressCancel();
    return press?.id === event.pointerId ? press : undefined;
  }

  private toggleZoom(container: HTMLElement, point: TapPoint): void {
    const from = this.zoom();
    const to = from === 1 ? ZOOM : 1;
    this.setZoom(
      container,
      to,
      zoomScroll(container.scrollLeft, point.x, from, to),
      zoomScroll(container.scrollTop, point.y, from, to),
    );
  }

  /**
   * Zooms by making the content bigger inside its scrolling box, so the
   * finger pans it natively. The size is set on the element straight away, so
   * the new scroll position applies to the new size.
   */
  private setZoom(container: HTMLElement, zoom: number, left: number, top: number): void {
    container.style.setProperty('--zoom', String(zoom));
    container.scrollLeft = left;
    container.scrollTop = top;
    this.zoom.set(zoom);
  }

  private async open(id: number): Promise<void> {
    try {
      const comic = await this.comics.getById(id);
      if (this.closed) {
        return;
      }
      if (!comic) {
        this.status.set('error');
        return;
      }
      const { pageCount } = await this.plugin.openComic({ location: comic.filePath });
      if (this.closed) {
        await this.releaseComic(comic.filePath);
        return;
      }
      this.comic.set(comic);
      if (pageCount === 0) {
        this.status.set('empty');
        return;
      }
      this.savedPage = Math.min(Math.max(comic.lastViewedPage, 0), pageCount - 1);
      this.pageCount.set(pageCount);
      this.page.set(this.savedPage);
      this.status.set('ready');
      afterNextRender(
        () => {
          if (this.closed) {
            return;
          }
          if (this.mode === ReaderMode.InfiniteScroll) {
            this.startScrolling();
          }
          this.watchSize();
        },
        { injector: this.injector },
      );
    } catch (error) {
      console.error('Could not open the comic', error);
      this.status.set('error');
    }
  }

  /** Puts the last page viewed at the top, then loads pages as they come near the screen. */
  private startScrolling(): void {
    const scroller = this.scroller()?.nativeElement;
    if (!scroller) {
      return;
    }
    this.scrollToPage(this.page());
    this.observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            void this.loadPage(Number((entry.target as HTMLElement).dataset['index']));
          }
        }
      },
      // Start loading a screen and a half ahead in both directions.
      { root: scroller, rootMargin: '150% 0px' },
    );
    scroller.querySelectorAll('.page').forEach((element) => this.observer!.observe(element));
  }

  /** Notices the phone being turned, which changes the width of the pages. */
  private watchSize(): void {
    const container = (this.pager() ?? this.scroller())?.nativeElement;
    if (!container || this.closed) {
      return;
    }
    this.width = container.clientWidth;
    this.rememberPlace();
    this.resizeObserver = new ResizeObserver(() => this.onResize(container));
    this.resizeObserver.observe(container);
  }

  /**
   * Turning the phone shows the pages unzoomed at their new size. In infinite
   * scroll their heights change too, so it scrolls back to what was being read.
   */
  private onResize(container: HTMLElement): void {
    if (container.clientWidth === 0) {
      return; // Hidden, not turned.
    }
    if (container.clientWidth !== this.width) {
      this.width = container.clientWidth;
      this.pinch = undefined;
      this.setZoom(container, 1, 0, 0);
      const page = this.pageElement(this.anchor.page);
      if (page) {
        container.scrollTop = page.offsetTop + page.offsetHeight * this.anchor.offset - container.clientHeight / 2;
      }
    }
    this.rememberPlace();
  }

  /** Records what is in the middle of the screen in infinite scroll, for onResize(). */
  private rememberPlace(): void {
    const scroller = this.scroller()?.nativeElement;
    // Between turning and onResize() the place already recorded is the right one.
    if (!scroller || scroller.clientWidth !== this.width) {
      return;
    }
    const index = this.pageInView();
    const page = this.pageElement(index);
    if (page) {
      const middle = scroller.scrollTop + scroller.clientHeight / 2;
      this.anchor = { page: index, offset: (middle - page.offsetTop) / page.offsetHeight };
    }
  }

  private pageElement(index: number): HTMLElement | null {
    return this.scroller()?.nativeElement.querySelector<HTMLElement>(`.page[data-index="${index}"]`) ?? null;
  }

  private scrollToPage(index: number): void {
    const scroller = this.scroller()?.nativeElement;
    const element = this.pageElement(index);
    if (scroller && element) {
      scroller.scrollTop = element.offsetTop;
    }
  }

  /**
   * The page under the middle of the screen: the one being read. Opening the
   * comic again puts its top at the top of the screen.
   */
  private pageInView(): number {
    const scroller = this.scroller()?.nativeElement;
    if (!scroller) {
      return this.page();
    }
    const pages = scroller.querySelectorAll<HTMLElement>('.page');
    const middle = scroller.scrollTop + scroller.clientHeight / 2;
    // Pages are in order, so search for the first one that ends below the middle.
    let low = 0;
    let high = pages.length - 1;
    while (low < high) {
      const half = (low + high) >> 1;
      const element = pages[half];
      if (element.offsetTop + element.offsetHeight <= middle) {
        low = half + 1;
      } else {
        high = half;
      }
    }
    return low;
  }

  private async loadPage(index: number): Promise<void> {
    const comic = this.comic();
    if (!comic || index < 0 || index >= this.pageCount() || this.requested.has(index) || this.closed) {
      return;
    }
    this.requested.add(index);
    try {
      const { path } = await this.plugin.getPage({ location: comic.filePath, index });
      if (this.closed) {
        return;
      }
      const url = Capacitor.convertFileSrc(path);
      this.images.update((images) => new Map(images).set(index, { url, path }));
      if (this.mode === ReaderMode.Paginated) {
        // Have the image decoded before it is shown.
        new Image().src = url;
      }
    } catch (error) {
      this.requested.delete(index);
      console.error(`Could not read page ${index}`, error);
    }
  }

  private saveSoon(page: number): void {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => void this.saveNow(page), SAVE_DELAY_MS);
  }

  private async saveNow(page = this.page()): Promise<void> {
    clearTimeout(this.saveTimer);
    const comic = this.comic();
    if (!comic || this.status() !== 'ready' || page === this.savedPage) {
      return;
    }
    this.savedPage = page;
    try {
      await this.comics.setLastViewedPage(comic.id, page);
    } catch (error) {
      this.savedPage = undefined;
      console.error('Could not save the last page viewed', error);
    }
  }

  private async close(): Promise<void> {
    if (this.closed) {
      return;
    }
    this.closed = true;
    this.onPressCancel();
    this.selectedPage.set(null);
    clearTimeout(this.pendingTap?.timer);
    this.observer?.disconnect();
    this.resizeObserver?.disconnect();
    if (this.scrollFrame !== undefined) {
      cancelAnimationFrame(this.scrollFrame);
    }
    void this.pauseListener?.then((listener) => listener.remove());
    if (Capacitor.isNativePlatform()) {
      void StatusBar.show().catch(() => undefined);
    }
    await this.saveNow();
    const comic = this.comic();
    if (comic) {
      await this.releaseComic(comic.filePath);
    }
  }

  private async releaseComic(location: string): Promise<void> {
    await this.plugin.closeComic({ location }).catch(() => undefined);
  }
}
