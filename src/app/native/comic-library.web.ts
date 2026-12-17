import { WebPlugin } from '@capacitor/core';

import type { ComicFile, ComicLibraryPlugin } from './comic-library';

/** In the browser there is no device storage to read: the library is always empty. */
export class ComicLibraryWeb extends WebPlugin implements ComicLibraryPlugin {
  async pickFolder(): Promise<{ folder: string; name: string }> {
    throw this.unavailable('Choosing a folder is only available on Android.');
  }

  async listComics(): Promise<{ comics: ComicFile[] }> {
    return { comics: [] };
  }

  async shareArchive(): Promise<void> {
    throw this.unavailable('Sharing documents is only available on Android.');
  }

  async getArchiveUrl(): Promise<{ url: string }> {
    throw this.unavailable('Archive URLs are only available on iOS.');
  }

  async getCover(): Promise<{ image: string | null }> {
    return { image: null };
  }

  async openComic(): Promise<{ pageCount: number }> {
    throw this.unavailable('Reading comics is only available on iOS and Android.');
  }

  async getPage(): Promise<{ path: string }> {
    throw this.unavailable('Reading comics is only available on iOS and Android.');
  }

  async closeComic(): Promise<void> {
    // Nothing is ever open in the browser.
  }
}
