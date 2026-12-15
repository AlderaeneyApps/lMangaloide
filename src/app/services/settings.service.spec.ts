import { TestBed } from '@angular/core/testing';

import { AppTheme, ReaderMode, ReadingDirection, SettingKey } from '../models/settings.model';

import { DatabaseService } from './database.service';
import { SettingsService } from './settings.service';

describe('SettingsService', () => {
  let service: SettingsService;
  const db = {
    query: vi.fn(),
    queryOne: vi.fn(),
    run: vi.fn(async () => ({ changes: 1 })),
    runAll: vi.fn(async () => ({ changes: 2 })),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    TestBed.configureTestingModule({ providers: [{ provide: DatabaseService, useValue: db }] });
    service = TestBed.inject(SettingsService);
  });

  it('loads the saved settings', async () => {
    db.query.mockResolvedValue([
      { key: SettingKey.Theme, value: 'oled' },
      { key: SettingKey.ReaderMode, value: 'infinite_scroll' },
      { key: SettingKey.ReadingDirection, value: 'ltr' },
      { key: SettingKey.IgnoreNotch, value: '1' },
      { key: SettingKey.Language, value: 'es' },
      { key: SettingKey.OnboardingCompleted, value: '1' },
      { key: SettingKey.LibraryFolder, value: 'content://tree/comics' },
      { key: SettingKey.LibraryFolderName, value: 'Comics' },
    ]);

    const settings = await service.load();

    expect(settings).toEqual({
      theme: AppTheme.Oled,
      readerMode: ReaderMode.InfiniteScroll,
      readingDirection: ReadingDirection.LeftToRight,
      ignoreNotch: true,
      language: 'es',
      onboardingCompleted: true,
      libraryFolder: 'content://tree/comics',
      libraryFolderName: 'Comics',
    });
    expect(service.theme()).toBe(AppTheme.Oled);
    expect(service.readerMode()).toBe(ReaderMode.InfiniteScroll);
    expect(service.readingDirection()).toBe(ReadingDirection.LeftToRight);
    expect(service.ignoreNotch()).toBe(true);
  });

  it('uses the defaults for missing or unknown values', async () => {
    db.query.mockResolvedValue([{ key: SettingKey.ReaderMode, value: 'sideways' }]);

    const settings = await service.load();

    expect(settings).toEqual({
      theme: AppTheme.System,
      readerMode: ReaderMode.Paginated,
      readingDirection: ReadingDirection.RightToLeft,
      ignoreNotch: false,
      language: null,
      onboardingCompleted: false,
      libraryFolder: null,
      libraryFolderName: null,
    });
  });

  it('saves the theme and updates its signal', async () => {
    await service.setTheme(AppTheme.Oled);
    expect(db.run).toHaveBeenCalledWith(expect.any(String), [SettingKey.Theme, 'oled']);
    expect(service.theme()).toBe(AppTheme.Oled);
  });

  it('saves the reading direction and updates its signal', async () => {
    await service.setReadingDirection(ReadingDirection.LeftToRight);

    expect(db.run).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO settings'), [
      SettingKey.ReadingDirection,
      ReadingDirection.LeftToRight,
    ]);
    expect(service.readingDirection()).toBe(ReadingDirection.LeftToRight);
  });

  it('saves whether to ignore the notch and updates its signal', async () => {
    await service.setIgnoreNotch(true);
    expect(db.run).toHaveBeenLastCalledWith(expect.any(String), [SettingKey.IgnoreNotch, '1']);
    expect(service.ignoreNotch()).toBe(true);

    await service.setIgnoreNotch(false);
    expect(db.run).toHaveBeenLastCalledWith(expect.any(String), [SettingKey.IgnoreNotch, '0']);
    expect(service.ignoreNotch()).toBe(false);
  });

  it('saves the library folder with its name in one go', async () => {
    await service.setLibraryFolder('content://tree/manga', 'Manga');

    expect(db.runAll).toHaveBeenCalledWith([
      expect.objectContaining({ values: [SettingKey.LibraryFolder, 'content://tree/manga'] }),
      expect.objectContaining({ values: [SettingKey.LibraryFolderName, 'Manga'] }),
      { statement: 'DELETE FROM comics;' },
      { statement: 'DELETE FROM comic_blacklist;' },
    ]);
    expect(service.libraryFolder()).toBe('content://tree/manga');
    expect(service.libraryFolderName()).toBe('Manga');
  });

  it('keeps the catalog on rename and publishes only committed changes', async () => {
    await service.setLibraryFolder('old', 'Old');
    await service.setLibraryFolder('old', 'Renamed');
    expect(db.runAll).toHaveBeenLastCalledWith([expect.anything(), expect.anything()]);
    db.runAll.mockRejectedValueOnce(new Error('disk full'));
    await expect(service.setLibraryFolder('new', 'New')).rejects.toThrow('disk full');
    expect(service.libraryFolder()).toBe('old');
    expect(service.libraryFolderName()).toBe('Renamed');
  });

  it('does not change the signal when saving fails', async () => {
    db.run.mockRejectedValueOnce(new Error('disk full'));

    await expect(service.setReaderMode(ReaderMode.InfiniteScroll)).rejects.toThrow('disk full');
    expect(service.readerMode()).toBe(ReaderMode.Paginated);
  });
});
