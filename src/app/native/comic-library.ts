import { InjectionToken } from '@angular/core';
import { registerPlugin } from '@capacitor/core';

/** A CBZ, ZIP, CBR or RAR file found in the library. */
export interface ComicFile {
  /** File name, e.g. `Vol 1.cbz`. */
  name: string;
  /** What getCover() (and later the reader) takes: a content:// URI on Android, a path in Documents on iOS. */
  location: string;
  /** Path inside the library folder, e.g. `Series/Vol 1.cbz`. */
  relativePath: string;
  /** Changes when the file is replaced by another: its size and date. */
  version: string;
}

/**
 * Native code for the comic library (plugins/comic-library). On iOS the library
 * is the app's own folder in the Files app; on Android it is a folder the user chooses.
 */
export interface ComicLibraryPlugin {
  /**
   * Android: opens the system folder picker, where the user can also create a
   * folder, and keeps read access to the chosen one. Rejects with code
   * `CANCELLED` if the user backs out. Not available on iOS.
   */
  pickFolder(options?: { current?: string }): Promise<{ folder: string; name: string }>;
  /**
   * Every comic archive in the library, depth first, each folder in natural name order.
   * `folder` is the Android folder from pickFolder(); iOS ignores it.
   */
  listComics(options: { folder?: string }): Promise<{ comics: ComicFile[] }>;
  /** Android: share the original document with a temporary read grant. */
  shareArchive(options: { location: string }): Promise<void>;
  /** iOS: resolve the relative library location to an encoded file URL for Capacitor Share. */
  getArchiveUrl(options: { location: string }): Promise<{ url: string }>;
  /**
   * The comic's first page as a JPEG data URL at most `maxWidth` wide (default 400), or
   * null if it has no images. Rejects with code `DAMAGED` if the file can't be decompressed.
   */
  getCover(options: { location: string; maxWidth?: number }): Promise<{ image: string | null }>;
  /**
   * Opens a comic for reading and returns its number of pages, in natural name
   * order. One comic is open at a time: opening another closes the first.
   */
  openComic(options: { location: string }): Promise<{ pageCount: number }>;
  /**
   * The file path of a page (zero-based), copied out of the archive on first
   * use. Load it with `Capacitor.convertFileSrc()`. Opens the comic if needed.
   */
  getPage(options: { location: string; index: number }): Promise<{ path: string }>;
  /** Closes the comic and deletes its copied pages. */
  closeComic(options: { location: string }): Promise<void>;
}

export const ComicLibrary = registerPlugin<ComicLibraryPlugin>('ComicLibrary', {
  web: () => import('./comic-library.web').then((m) => new m.ComicLibraryWeb()),
});

/** The plugin, injected so tests can replace it. */
export const COMIC_LIBRARY = new InjectionToken<ComicLibraryPlugin>('ComicLibrary', {
  providedIn: 'root',
  factory: () => ComicLibrary,
});
