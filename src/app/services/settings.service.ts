import { Injectable, inject, signal } from '@angular/core';

import type { AppSettings, SettingRow } from '../models/settings.model';
import { AppTheme, DEFAULT_SETTINGS, ReaderMode, ReadingDirection, SettingKey } from '../models/settings.model';

import { DatabaseService } from './database.service';

const UPSERT = `INSERT INTO settings (key, value) VALUES (?, ?)
  ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now');`;

/**
 * Reads and saves the app settings in the `settings` table, and keeps the
 * current values in signals for the UI.
 */
@Injectable({ providedIn: 'root' })
export class SettingsService {
  private readonly db = inject(DatabaseService);
  private readonly _theme = signal<AppTheme>(DEFAULT_SETTINGS.theme);
  private readonly _readerMode = signal<ReaderMode>(DEFAULT_SETTINGS.readerMode);
  private readonly _readingDirection = signal<ReadingDirection>(DEFAULT_SETTINGS.readingDirection);
  private readonly _ignoreNotch = signal(DEFAULT_SETTINGS.ignoreNotch);
  private readonly _onboardingCompleted = signal(DEFAULT_SETTINGS.onboardingCompleted);
  private readonly _libraryFolder = signal<string | null>(DEFAULT_SETTINGS.libraryFolder);
  private readonly _libraryFolderName = signal<string | null>(DEFAULT_SETTINGS.libraryFolderName);

  private loading?: Promise<void>;

  readonly theme = this._theme.asReadonly();
  /** How the comic reader shows pages. */
  readonly readerMode = this._readerMode.asReadonly();
  /** Which way pages turn when the reader is paginated. */
  readonly readingDirection = this._readingDirection.asReadonly();
  /** Whether the reader lets pages go behind the notch of a phone on its side. */
  readonly ignoreNotch = this._ignoreNotch.asReadonly();
  /** Whether the first-run setup has been finished. */
  readonly onboardingCompleted = this._onboardingCompleted.asReadonly();
  /** Android: the folder chosen for the library. */
  readonly libraryFolder = this._libraryFolder.asReadonly();
  /** Android: the name of the library folder. */
  readonly libraryFolderName = this._libraryFolderName.asReadonly();

  /**
   * Loads the settings once, waiting for the app to be unlocked if it has to be.
   * Never rejects: the app still opens if this fails, with the default settings.
   */
  ready(): Promise<void> {
    this.loading ??= this.load().then(
      () => undefined,
      (error: unknown) => console.error('Could not load the settings', error),
    );
    return this.loading;
  }

  /** Loads the saved settings into the signals. */
  async load(): Promise<AppSettings> {
    const rows = await this.db.query<SettingRow>('SELECT key, value, updated_at FROM settings;');
    const values = new Map(rows.map((row) => [row.key, row.value]));
    const settings: AppSettings = {
      theme: parseEnum(AppTheme, values.get(SettingKey.Theme), DEFAULT_SETTINGS.theme),
      readerMode: parseEnum(ReaderMode, values.get(SettingKey.ReaderMode), DEFAULT_SETTINGS.readerMode),
      readingDirection: parseEnum(
        ReadingDirection,
        values.get(SettingKey.ReadingDirection),
        DEFAULT_SETTINGS.readingDirection,
      ),
      ignoreNotch: values.get(SettingKey.IgnoreNotch) === '1',
      language: values.get(SettingKey.Language) || null,
      onboardingCompleted: values.get(SettingKey.OnboardingCompleted) === '1',
      libraryFolder: values.get(SettingKey.LibraryFolder) || null,
      libraryFolderName: values.get(SettingKey.LibraryFolderName) || null,
    };
    this._theme.set(settings.theme);
    this._readerMode.set(settings.readerMode);
    this._readingDirection.set(settings.readingDirection);
    this._ignoreNotch.set(settings.ignoreNotch);
    this._onboardingCompleted.set(settings.onboardingCompleted);
    this._libraryFolder.set(settings.libraryFolder);
    this._libraryFolderName.set(settings.libraryFolderName);
    return settings;
  }

  async setTheme(theme: AppTheme): Promise<void> {
    await this.save(SettingKey.Theme, theme);
    this._theme.set(theme);
  }

  async setReaderMode(mode: ReaderMode): Promise<void> {
    await this.save(SettingKey.ReaderMode, mode);
    this._readerMode.set(mode);
  }

  async setReadingDirection(direction: ReadingDirection): Promise<void> {
    await this.save(SettingKey.ReadingDirection, direction);
    this._readingDirection.set(direction);
  }

  async setIgnoreNotch(ignore: boolean): Promise<void> {
    await this.save(SettingKey.IgnoreNotch, ignore ? '1' : '0');
    this._ignoreNotch.set(ignore);
  }

  async setOnboardingCompleted(): Promise<void> {
    await this.save(SettingKey.OnboardingCompleted, '1');
    this._onboardingCompleted.set(true);
  }

  async setLibraryFolder(folder: string, name: string): Promise<void> {
    const folderSettings = [
      { statement: UPSERT, values: [SettingKey.LibraryFolder, folder] },
      { statement: UPSERT, values: [SettingKey.LibraryFolderName, name] },
    ];
    // Commit the folder and its catalog together. Renaming a folder keeps reading progress.
    const reset =
      folder !== this.libraryFolder()
        ? [{ statement: 'DELETE FROM comics;' }, { statement: 'DELETE FROM comic_blacklist;' }]
        : [];
    await this.db.runAll([...folderSettings, ...reset]);
    this._libraryFolder.set(folder);
    this._libraryFolderName.set(name);
  }

  /** The saved language code, or null if none was saved. Read by LanguageService, which applies it. */
  async getLanguage(): Promise<string | null> {
    const row = await this.db.queryOne<SettingRow>('SELECT key, value, updated_at FROM settings WHERE key = ?;', [
      SettingKey.Language,
    ]);
    return row?.value || null;
  }

  /** Saves the language code. Use LanguageService.setLanguage() to also switch the app's language. */
  async setLanguage(lang: string): Promise<void> {
    await this.save(SettingKey.Language, lang);
  }

  private async save(key: SettingKey, value: string): Promise<void> {
    await this.db.run(UPSERT, [key, value]);
  }
}

/** `value` if it is one of the enum's values, otherwise `fallback`. */
function parseEnum<T extends string>(values: Record<string, T>, value: string | undefined, fallback: T): T {
  return Object.values(values).includes(value as T) ? (value as T) : fallback;
}
