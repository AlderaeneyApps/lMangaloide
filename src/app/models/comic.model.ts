/** A comic file stored in the device's internal memory. */
export interface Comic {
  id: number;
  /** File name, e.g. `One Piece v01.cbz`. */
  fileName: string;
  /**
   * Where the file is, as the ComicLibrary plugin takes it back: a `content://` URI
   * on Android, a path relative to the app's Documents folder on iOS. Unique.
   */
  filePath: string;
  /** Path inside the library folder, e.g. `Series/Vol 1.cbz`. */
  relativePath: string;
  /** Position in the library: the order the scan found it in. */
  position: number;
  /** Zero-based index of the last page the user viewed; 0 when never opened. */
  lastViewedPage: number;
  /** ISO-8601 timestamps. */
  createdAt: string;
  updatedAt: string;
}

/** What is needed to register a comic. */
export interface NewComic {
  fileName: string;
  filePath: string;
  relativePath?: string;
  position?: number;
  /** Picture of the first page, as a data URL (`data:image/jpeg;base64,…`). */
  coverImage?: string | null;
}

/** A row of `comics` joined with `comic_reading_progress`. */
export interface ComicRow {
  id: number;
  file_name: string;
  file_path: string;
  relative_path: string;
  position: number;
  last_page: number | null;
  created_at: string;
  updated_at: string;
}

export function toComic(row: ComicRow): Comic {
  return {
    id: row.id,
    fileName: row.file_name,
    filePath: row.file_path,
    relativePath: row.relative_path,
    position: row.position,
    lastViewedPage: row.last_page ?? 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
