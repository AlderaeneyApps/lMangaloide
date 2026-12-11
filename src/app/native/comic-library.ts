import { InjectionToken } from '@angular/core';
import { registerPlugin } from '@capacitor/core';

/** A .cbz file found in the library. */
export interface ComicFile {
  /** File name, e.g. `Vol 1.cbz`. */
  name: string;
  /** What getCover() (and later the reader) takes: a content:// URI on Android, a path in Documents on iOS. */
  location: string;
  /** Path inside the library folder, e.g. `Series/Vol 1.cbz`. */
  relativePath: string;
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
   * Every .cbz in the library, depth first, each folder in natural name order.
   * `folder` is the Android folder from pickFolder(); iOS ignores it.
   */
  listComics(options: { folder?: string }): Promise<{ comics: ComicFile[] }>;
  /** The comic's first page as a JPEG data URL at most `maxWidth` wide (default 400), or null. */
  getCover(options: { location: string; maxWidth?: number }): Promise<{ image: string | null }>;
}

export const ComicLibrary = registerPlugin<ComicLibraryPlugin>('ComicLibrary', {
  web: () => import('./comic-library.web').then((m) => new m.ComicLibraryWeb()),
});

/** The plugin, injected so tests can replace it. */
export const COMIC_LIBRARY = new InjectionToken<ComicLibraryPlugin>('ComicLibrary', {
  providedIn: 'root',
  factory: () => ComicLibrary,
});
