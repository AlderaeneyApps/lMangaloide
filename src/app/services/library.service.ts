import { Injectable, inject, signal } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { Share } from '@capacitor/share';

import { COMIC_LIBRARY } from '../native/comic-library';

import { ComicsService } from './comics.service';
import { SettingsService } from './settings.service';

/** Where a library scan is. */
export type ScanState =
  | { phase: 'idle' }
  /** Walking the folders for comic archives. */
  | { phase: 'listing' }
  /** Reading each new comic's first page and saving it; `current` counts from 1. */
  | { phase: 'reading'; current: number; total: number; name: string }
  /**
   * `total` comics are in the library, `added` of them new; `removed` are no longer
   * there, and `damaged` files are left out because they can't be decompressed.
   */
  | { phase: 'done'; total: number; added: number; removed: number; damaged: number }
  | { phase: 'error'; code?: string };

export interface ChosenFolder {
  folder: string;
  name: string;
  /** Whether it differs from the previous folder, so the library was emptied. */
  changed: boolean;
}

/**
 * The comic library on the device: choosing its folder (Android) and scanning
 * it into the database. On iOS the library is the app's folder in the Files app,
 * so there is nothing to choose.
 *
 * A scan belongs to this service, not to a page, so it keeps going while the
 * user moves around the app.
 */
@Injectable({ providedIn: 'root' })
export class LibraryService {
  private readonly plugin = inject(COMIC_LIBRARY);
  private readonly comics = inject(ComicsService);
  private readonly settings = inject(SettingsService);
  private readonly _state = signal<ScanState>({ phase: 'idle' });
  private choosing?: Promise<ChosenFolder | null>;
  private switching?: Promise<void>;
  private scanning?: Promise<void>;
  /** Bumped to make the running scan stop at its next step. */
  private generation = 0;

  /** Progress of the current or last scan. */
  readonly state = this._state.asReadonly();

  /** Android keeps the library in a folder the user chooses; iOS (and the web) don't. */
  readonly needsFolder = Capacitor.getPlatform() === 'android';

  async shareArchive(location: string): Promise<void> {
    // Capacitor Share takes file URLs, but Android libraries use content URIs.
    if (Capacitor.getPlatform() === 'android') {
      return this.plugin.shareArchive({ location });
    }
    const { url } = await this.plugin.getArchiveUrl({ location });
    try {
      await Share.share({ files: [url] });
    } catch (error) {
      if (!(error instanceof Error && error.message === 'Share canceled')) {
        throw error;
      }
    }
  }

  /** Whether a scan is running. */
  isScanning(): boolean {
    const phase = this._state().phase;
    return phase === 'listing' || phase === 'reading';
  }

  /**
   * Opens the system folder picker and saves the choice. When it is a different
   * folder, the running scan is stopped and every stored comic is forgotten,
   * with its cover and progress, so the next scan rebuilds the library from the
   * new folder. Null if the user backs out.
   */
  chooseFolder(): Promise<ChosenFolder | null> {
    this.choosing ??= this.pickFolder().finally(() => {
      this.choosing = undefined;
    });
    return this.choosing;
  }

  private async pickFolder(): Promise<ChosenFolder | null> {
    const previous = this.settings.libraryFolder();
    let picked: { folder: string; name: string };
    try {
      picked = await this.plugin.pickFolder({ current: previous ?? undefined });
    } catch (error) {
      if (errorCode(error) === 'CANCELLED') {
        return null;
      }
      throw error;
    }

    const changed = picked.folder !== previous;
    if (changed) {
      this.switching = this.switchFolder(picked.folder, picked.name);
      try {
        await this.switching;
      } finally {
        this.switching = undefined;
      }
    } else if (picked.name !== this.settings.libraryFolderName()) {
      await this.settings.setLibraryFolder(picked.folder, picked.name);
    }
    return { ...picked, changed };
  }

  /**
   * Brings the library up to date with its folder: new comic archives are read
   * (name, location, first page) and saved, comics already stored are only
   * re-placed in library order, and those no longer there are forgotten. Files
   * that can't be decompressed are blacklisted: left out of the library, and not
   * read again unless the file changes.
   * Progress is in `state`; a scan already running is joined rather than
   * started again.
   */
  scan(): Promise<void> {
    if (this.switching) {
      return this.switching.then(
        () => this.scan(),
        () => undefined,
      );
    }
    if (!this.scanning) {
      const run: Promise<void> = this.runScan(this.generation).finally(() => {
        if (this.scanning === run) {
          this.scanning = undefined;
        }
      });
      this.scanning = run;
    }
    return this.scanning;
  }

  private async switchFolder(folder: string, name: string): Promise<void> {
    this.generation++;
    await this.scanning;
    try {
      await this.settings.setLibraryFolder(folder, name);
      this._state.set({ phase: 'idle' });
    } catch (error) {
      this._state.set({ phase: 'error', code: errorCode(error) });
      throw error;
    }
  }

  private async runScan(generation: number): Promise<void> {
    const stopped = () => generation !== this.generation;
    try {
      const folder = this.settings.libraryFolder() ?? undefined;
      if (this.needsFolder && !folder) {
        this._state.set({ phase: 'error', code: 'NO_FOLDER' });
        return;
      }

      this._state.set({ phase: 'listing' });
      const { comics: listed } = await this.plugin.listComics({ folder });
      if (stopped()) {
        return;
      }
      // A file path identifies one database row, even if a provider lists it twice.
      const found = [...new Map(listed.map((file) => [file.location, file])).values()];
      const stored = new Map((await this.comics.getAll()).map((comic) => [comic.filePath, comic]));
      if (stopped()) {
        return;
      }

      const blacklist = await this.comics.getBlacklist();
      const versions = new Map(found.map((file) => [file.location, file.version]));
      // Deleted or replaced since they were found damaged.
      const outdated = [...blacklist].filter(([path, version]) => versions.get(path) !== version).map(([path]) => path);
      await this.comics.removeFromBlacklist(outdated);
      outdated.forEach((path) => blacklist.delete(path));
      const files = found.filter((file) => !blacklist.has(file.location));

      const removed = await this.comics.removeAllExcept(new Set(files.map((file) => file.location)));

      const places = files.map((file, position) => ({
        fileName: file.name,
        filePath: file.location,
        relativePath: file.relativePath,
        position,
      }));
      const moved = places.filter((place) => {
        const comic = stored.get(place.filePath);
        return (
          comic !== undefined &&
          (comic.position !== place.position ||
            comic.relativePath !== place.relativePath ||
            comic.fileName !== place.fileName)
        );
      });
      await this.comics.updatePlaces(moved);

      let damaged = blacklist.size;
      /** Reads and saves a comic, or blacklists it. Returns whether it is in the library. */
      const read = async (place: (typeof places)[number]): Promise<boolean> => {
        const cover = await this.readCover(place.filePath);
        if (stopped()) {
          return false;
        }
        if (cover === 'damaged') {
          await this.comics.addToBlacklist(place.filePath, versions.get(place.filePath)!);
          damaged++;
          return false;
        }
        await this.comics.save({ ...place, coverImage: cover.image });
        return true;
      };

      // Comics without a cover may be damaged files from before there was a blacklist, or
      // ones that couldn't be read for a moment. Usually there are none.
      const withoutCover = await this.comics.getPathsWithoutCover();
      for (const place of places) {
        if (stopped()) {
          return;
        }
        if (stored.has(place.filePath) && withoutCover.has(place.filePath)) {
          await read(place);
        }
      }

      const added = places.filter((place) => !stored.has(place.filePath));
      let addedCount = 0;
      for (const [index, place] of added.entries()) {
        if (stopped()) {
          return;
        }
        this._state.set({ phase: 'reading', current: index + 1, total: added.length, name: place.fileName });
        if (await read(place)) {
          addedCount++;
        }
      }
      if (stopped()) {
        return;
      }

      this._state.set({ phase: 'done', total: found.length - damaged, added: addedCount, removed, damaged });
    } catch (error) {
      if (stopped()) {
        return;
      }
      console.error('Library scan failed', error);
      this._state.set({ phase: 'error', code: errorCode(error) });
    }
  }

  /** A comic without images, or that can't be read right now, is still listed, just without a cover. */
  private async readCover(location: string): Promise<{ image: string | null } | 'damaged'> {
    try {
      return await this.plugin.getCover({ location });
    } catch (error) {
      if (errorCode(error) === 'DAMAGED') {
        console.warn(`Skipping a damaged file: ${location}`, error);
        return 'damaged';
      }
      console.warn(`Could not read the first page of ${location}`, error);
      return { image: null };
    }
  }
}

function errorCode(error: unknown): string | undefined {
  return typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : undefined;
}
