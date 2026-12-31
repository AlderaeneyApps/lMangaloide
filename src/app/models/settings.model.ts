export enum AppTheme {
  System = 'system',
  Light = 'light',
  Dark = 'dark',
  Oled = 'oled',
}

/** How the comic reader shows pages. */
export enum ReaderMode {
  /** One page at a time, swiping between them. */
  Paginated = 'paginated',
  /** All pages one under the other, scrolling continuously. */
  InfiniteScroll = 'infinite_scroll',
}

/** Which way pages turn in paginated mode. */
export enum ReadingDirection {
  /** Swipe right or tap the left side to advance. */
  LeftToRight = 'ltr',
  /** Swipe left or tap the right side to advance. */
  RightToLeft = 'rtl',
}

/** Keys of the rows in the `settings` table. */
export enum SettingKey {
  Theme = 'theme',
  ReaderMode = 'reader_mode',
  ReadingDirection = 'reading_direction',
  /** '1' when pages may go behind the notch. */
  IgnoreNotch = 'ignore_notch',
  /** The app language; no row until the language is first set. */
  Language = 'language',
  /** '1' once the first-run setup is finished. */
  OnboardingCompleted = 'onboarding_completed',
  /** Android only: the content:// URI of the folder the user chose for the library. */
  LibraryFolder = 'library_folder',
  /** Android only: the name of that folder, to show in Settings. */
  LibraryFolderName = 'library_folder_name',
}

/** All app settings, with their types. */
export interface AppSettings {
  theme: AppTheme;
  readerMode: ReaderMode;
  readingDirection: ReadingDirection;
  /** Whether the reader uses the whole width of a phone on its side, even behind the notch. */
  ignoreNotch: boolean;
  /** Language code, or null when it hasn't been chosen or detected yet. */
  language: string | null;
  /** Whether the first-run setup has been finished. */
  onboardingCompleted: boolean;
  /** Android: the chosen library folder. Null on iOS, where the library is the app's own folder. */
  libraryFolder: string | null;
  /** Android: the chosen folder's name. */
  libraryFolderName: string | null;
}

export const DEFAULT_SETTINGS: AppSettings = {
  theme: AppTheme.System,
  readerMode: ReaderMode.InfiniteScroll,
  readingDirection: ReadingDirection.RightToLeft,
  ignoreNotch: false,
  language: null,
  onboardingCompleted: false,
  libraryFolder: null,
  libraryFolderName: null,
};

/** A row of the `settings` table. */
export interface SettingRow {
  key: string;
  value: string;
  updated_at: string;
}
