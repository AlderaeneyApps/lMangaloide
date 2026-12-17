import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Capacitor } from '@capacitor/core';
import { Share } from '@capacitor/share';

import type { Comic } from '../models/comic.model';
import type { ComicFile } from '../native/comic-library';
import { COMIC_LIBRARY } from '../native/comic-library';

import { ComicsService } from './comics.service';
import { LibraryService } from './library.service';
import { SettingsService } from './settings.service';

vi.mock('@capacitor/share', () => ({ Share: { share: vi.fn() } }));

const file = (relativePath: string): ComicFile => ({
  name: relativePath.split('/').pop()!,
  location: `loc:${relativePath}`,
  relativePath,
  version: 'v1',
});

const stored = (relativePath: string, position: number): Comic => ({
  id: position + 1,
  fileName: relativePath.split('/').pop()!,
  filePath: `loc:${relativePath}`,
  relativePath,
  position,
  lastViewedPage: 0,
  createdAt: '',
  updatedAt: '',
});

describe('LibraryService', () => {
  const plugin = {
    getArchiveUrl: vi.fn(),
    shareArchive: vi.fn(),
    pickFolder: vi.fn(),
    listComics: vi.fn(),
    getCover: vi.fn(),
  };
  const comics = {
    getAll: vi.fn(async (): Promise<Comic[]> => []),
    save: vi.fn(async () => undefined),
    updatePlaces: vi.fn(async () => undefined),
    removeAllExcept: vi.fn(async () => 0),
    getPathsWithoutCover: vi.fn(async () => new Set<string>()),
    getBlacklist: vi.fn(async () => new Map<string, string>()),
    addToBlacklist: vi.fn(async () => undefined),
    removeFromBlacklist: vi.fn(async () => undefined),
  };
  const libraryFolder = signal<string | null>(null);
  const libraryFolderName = signal<string | null>(null);
  const settings = {
    libraryFolder,
    libraryFolderName,
    setLibraryFolder: vi.fn(async (folder: string, name: string) => {
      libraryFolder.set(folder);
      libraryFolderName.set(name);
    }),
  };
  let service: LibraryService;

  beforeEach(() => {
    vi.clearAllMocks();
    libraryFolder.set(null);
    libraryFolderName.set(null);
    plugin.getCover.mockImplementation(async ({ location }) => ({ image: `data:${location}` }));
    TestBed.configureTestingModule({
      providers: [
        { provide: COMIC_LIBRARY, useValue: plugin },
        { provide: ComicsService, useValue: comics },
        { provide: SettingsService, useValue: settings },
      ],
    });
    service = TestBed.inject(LibraryService);
  });

  it('shares the Android document URI directly', async () => {
    vi.spyOn(Capacitor, 'getPlatform').mockReturnValueOnce('android');
    const location = 'content://library/tree/root/document/volume';
    await service.shareArchive(location);
    expect(plugin.shareArchive).toHaveBeenCalledWith({ location });
    expect(Share.share).not.toHaveBeenCalled();
  });

  it('passes the encoded iOS archive URL to Share and ignores cancellation', async () => {
    vi.spyOn(Capacitor, 'getPlatform').mockReturnValueOnce('ios');
    const url = 'file:///Documents/Series/Vol%20%231.cbr';
    plugin.getArchiveUrl.mockResolvedValueOnce({ url });
    vi.mocked(Share.share).mockRejectedValueOnce(new Error('Share canceled'));
    await service.shareArchive('Series/Vol #1.cbr');
    expect(plugin.getArchiveUrl).toHaveBeenCalledWith({ location: 'Series/Vol #1.cbr' });
    expect(Share.share).toHaveBeenCalledWith({ files: [url] });
  });

  it('indexes a mixed folder with its original locations and covers', async () => {
    const files = ['cbz', 'ZIP', 'rar', 'Cbr'].map((ext) => file(`Series/Volume.${ext}`));
    plugin.listComics.mockResolvedValue({ comics: files });

    await service.scan();

    expect(comics.save).toHaveBeenCalledTimes(files.length);
    files.forEach(({ name, location, relativePath }, position) => {
      expect(comics.save).toHaveBeenNthCalledWith(position + 1, {
        fileName: name,
        filePath: location,
        relativePath,
        coverImage: `data:${location}`,
        position,
      });
    });
  });

  it('saves every comic in the order the library lists them, with its cover', async () => {
    plugin.listComics.mockResolvedValue({ comics: [file('A/Vol 1.cbz'), file('A/Vol 2.cbz')] });

    await service.scan();

    expect(comics.save).toHaveBeenNthCalledWith(1, {
      fileName: 'Vol 1.cbz',
      filePath: 'loc:A/Vol 1.cbz',
      relativePath: 'A/Vol 1.cbz',
      position: 0,
      coverImage: 'data:loc:A/Vol 1.cbz',
    });
    expect(comics.save).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ position: 1, filePath: 'loc:A/Vol 2.cbz' }),
    );
    expect(comics.removeAllExcept).toHaveBeenCalledWith(new Set(['loc:A/Vol 1.cbz', 'loc:A/Vol 2.cbz']));
    expect(service.state()).toEqual({ phase: 'done', total: 2, added: 2, removed: 0, damaged: 0 });
  });

  it('only reads the comics that are new since the last scan', async () => {
    comics.getAll.mockResolvedValueOnce([stored('A/Vol 1.cbz', 0), stored('A/Vol 3.cbz', 1), stored('Gone.cbz', 2)]);
    comics.removeAllExcept.mockResolvedValueOnce(1);
    plugin.listComics.mockResolvedValue({ comics: [file('A/Vol 1.cbz'), file('A/Vol 2.cbz'), file('A/Vol 3.cbz')] });
    const progress: unknown[] = [];
    comics.save.mockImplementation(async () => void progress.push(service.state()));

    await service.scan();

    expect(plugin.getCover).toHaveBeenCalledTimes(1);
    expect(plugin.getCover).toHaveBeenCalledWith({ location: 'loc:A/Vol 2.cbz' });
    expect(comics.save).toHaveBeenCalledTimes(1);
    expect(comics.save).toHaveBeenCalledWith(expect.objectContaining({ filePath: 'loc:A/Vol 2.cbz', position: 1 }));
    expect(progress).toEqual([{ phase: 'reading', current: 1, total: 1, name: 'Vol 2.cbz' }]);
    // Vol 3 moved down a place to make room; Vol 1 is unchanged and not written.
    expect(comics.updatePlaces).toHaveBeenCalledWith([
      { fileName: 'Vol 3.cbz', filePath: 'loc:A/Vol 3.cbz', relativePath: 'A/Vol 3.cbz', position: 2 },
    ]);
    expect(service.state()).toEqual({ phase: 'done', total: 3, added: 1, removed: 1, damaged: 0 });
  });

  it('keeps going when a comic has an unreadable cover', async () => {
    plugin.listComics.mockResolvedValue({ comics: [file('bad.cbz')] });
    plugin.getCover.mockRejectedValue(new Error('not a zip'));
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    await service.scan();

    expect(comics.save).toHaveBeenCalledWith(expect.objectContaining({ filePath: 'loc:bad.cbz', coverImage: null }));
    expect(service.state()).toEqual({ phase: 'done', total: 1, added: 1, removed: 0, damaged: 0 });
  });

  const damage = (...paths: string[]) => {
    plugin.getCover.mockImplementation(async ({ location }) => {
      if (paths.includes(location)) {
        throw Object.assign(new Error('not a zip'), { code: 'DAMAGED' });
      }
      return { image: `data:${location}` };
    });
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  };

  it('blacklists files that cannot be decompressed instead of saving them', async () => {
    plugin.listComics.mockResolvedValue({ comics: [file('bad.cbz'), file('good.cbz')] });
    damage('loc:bad.cbz');

    await service.scan();

    expect(comics.addToBlacklist).toHaveBeenCalledWith('loc:bad.cbz', 'v1');
    expect(comics.save).toHaveBeenCalledTimes(1);
    expect(comics.save).toHaveBeenCalledWith(expect.objectContaining({ filePath: 'loc:good.cbz' }));
    expect(service.state()).toEqual({ phase: 'done', total: 1, added: 1, removed: 0, damaged: 1 });
  });

  it('does not read blacklisted files again', async () => {
    plugin.listComics.mockResolvedValue({ comics: [file('bad.cbz'), file('good.cbz')] });
    comics.getBlacklist.mockResolvedValueOnce(new Map([['loc:bad.cbz', 'v1']]));

    await service.scan();

    expect(plugin.getCover).toHaveBeenCalledTimes(1);
    expect(plugin.getCover).toHaveBeenCalledWith({ location: 'loc:good.cbz' });
    expect(comics.removeFromBlacklist).toHaveBeenCalledWith([]);
    expect(service.state()).toEqual({ phase: 'done', total: 1, added: 1, removed: 0, damaged: 1 });
  });

  it('gives a blacklisted file another chance once it is replaced, and forgets deleted ones', async () => {
    plugin.listComics.mockResolvedValue({ comics: [{ ...file('fixed.cbz'), version: 'v2' }] });
    comics.getBlacklist.mockResolvedValueOnce(
      new Map([
        ['loc:fixed.cbz', 'v1'],
        ['loc:gone.cbz', 'v1'],
      ]),
    );

    await service.scan();

    expect(comics.removeFromBlacklist).toHaveBeenCalledWith(['loc:fixed.cbz', 'loc:gone.cbz']);
    expect(comics.save).toHaveBeenCalledWith(expect.objectContaining({ filePath: 'loc:fixed.cbz' }));
    expect(service.state()).toEqual({ phase: 'done', total: 1, added: 1, removed: 0, damaged: 0 });
  });

  it('checks comics already in the library that have no cover', async () => {
    comics.getAll.mockResolvedValueOnce([stored('bad.cbz', 0), stored('good.cbz', 1)]);
    comics.getPathsWithoutCover.mockResolvedValueOnce(new Set(['loc:bad.cbz']));
    plugin.listComics.mockResolvedValue({ comics: [file('bad.cbz'), file('good.cbz')] });
    damage('loc:bad.cbz');

    await service.scan();

    expect(plugin.getCover).toHaveBeenCalledTimes(1);
    expect(comics.addToBlacklist).toHaveBeenCalledWith('loc:bad.cbz', 'v1');
    expect(service.state()).toEqual({ phase: 'done', total: 1, added: 0, removed: 0, damaged: 1 });
  });

  it('reports a failed listing with its error code', async () => {
    plugin.listComics.mockRejectedValue(Object.assign(new Error('gone'), { code: 'NO_ACCESS' }));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await service.scan();

    expect(service.state()).toEqual({ phase: 'error', code: 'NO_ACCESS' });
    expect(comics.removeAllExcept).not.toHaveBeenCalled();
  });

  it('counts and reads a repeated location only once', async () => {
    plugin.listComics.mockResolvedValue({ comics: [file('a.cbz'), file('a.cbz')] });
    await service.scan();
    expect(comics.save).toHaveBeenCalledTimes(1);
    expect(service.state()).toMatchObject({ phase: 'done', total: 1, added: 1 });
  });

  it('waits for the new folder before scanning again', async () => {
    plugin.pickFolder.mockResolvedValueOnce({ folder: 'new', name: 'New' });
    plugin.listComics.mockResolvedValue({ comics: [] });
    let finish!: () => void;
    settings.setLibraryFolder.mockImplementationOnce(
      (folder) =>
        new Promise<void>((resolve) => {
          finish = () => {
            libraryFolder.set(folder);
            resolve();
          };
        }),
    );
    const choosing = service.chooseFolder();
    await vi.waitFor(() => expect(settings.setLibraryFolder).toHaveBeenCalled());
    const scan = service.scan();
    expect(plugin.listComics).not.toHaveBeenCalled();
    finish();
    await Promise.all([choosing, scan]);
    expect(plugin.listComics).toHaveBeenCalledWith({ folder: 'new' });
  });

  it('joins a scan that is already running', async () => {
    plugin.listComics.mockResolvedValue({ comics: [] });

    const first = service.scan();
    const second = service.scan();
    await Promise.all([first, second]);

    expect(first).toBe(second);
    expect(plugin.listComics).toHaveBeenCalledTimes(1);
  });

  it('shares one folder picker and saves the selection once', async () => {
    libraryFolder.set('content://tree/old');
    plugin.pickFolder.mockResolvedValueOnce({ folder: 'content://tree/comics', name: 'Comics' });

    const choosing = service.chooseFolder();
    expect(service.chooseFolder()).toBe(choosing);
    expect(await choosing).toEqual({ folder: 'content://tree/comics', name: 'Comics', changed: true });
    expect(plugin.pickFolder).toHaveBeenCalledTimes(1);
    expect(plugin.pickFolder).toHaveBeenCalledWith({ current: 'content://tree/old' });
    expect(settings.setLibraryFolder).toHaveBeenCalledWith('content://tree/comics', 'Comics');
  });

  it('keeps the library when the same folder is chosen again', async () => {
    libraryFolder.set('content://tree/comics');
    libraryFolderName.set('Comics');
    plugin.pickFolder.mockResolvedValueOnce({ folder: 'content://tree/comics', name: 'Comics' });

    expect(await service.chooseFolder()).toEqual(expect.objectContaining({ changed: false }));
    expect(settings.setLibraryFolder).not.toHaveBeenCalled();
  });

  it('returns null when the picker is cancelled', async () => {
    plugin.pickFolder.mockRejectedValueOnce(Object.assign(new Error('cancelled'), { code: 'CANCELLED' }));

    expect(await service.chooseFolder()).toBeNull();
    expect(settings.setLibraryFolder).not.toHaveBeenCalled();
  });

  it('stops a running scan before switching folders, so nothing of the old folder is saved', async () => {
    libraryFolder.set('content://tree/old');
    plugin.listComics.mockResolvedValue({ comics: [file('a.cbz'), file('b.cbz')] });
    let releaseCover!: () => void;
    plugin.getCover.mockImplementationOnce(
      () => new Promise((resolve) => (releaseCover = () => resolve({ image: 'data:a' }))),
    );
    plugin.pickFolder.mockResolvedValueOnce({ folder: 'content://tree/new', name: 'New' });

    const scan = service.scan();
    await vi.waitFor(() => expect(service.state()).toEqual(expect.objectContaining({ phase: 'reading', current: 1 })));
    const choosing = service.chooseFolder();
    releaseCover();
    await Promise.all([scan, choosing]);

    expect(comics.save).not.toHaveBeenCalled();
    expect(service.state()).toEqual({ phase: 'idle' });
  });
});
