import { Injectable, inject } from '@angular/core';

import type { Comic, ComicRow, NewComic } from '../models/comic.model';
import { toComic } from '../models/comic.model';

import { DatabaseService } from './database.service';

const NOW = `strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`;

const SELECT_COMICS = `
  SELECT c.id, c.file_name, c.file_path, c.relative_path, c.position, p.last_page, c.created_at, c.updated_at
  FROM comics c
  LEFT JOIN comic_reading_progress p ON p.comic_id = c.id`;

/**
 * The comics stored in the device's internal memory: their file, the picture
 * of their first page and the last page viewed.
 */
@Injectable({ providedIn: 'root' })
export class ComicsService {
  private readonly db = inject(DatabaseService);

  /** All comics, in library order. Covers are not included: load them with getCover(). */
  async getAll(): Promise<Comic[]> {
    const rows = await this.db.query<ComicRow>(`${SELECT_COMICS} ORDER BY c.position, c.id;`);
    return rows.map(toComic);
  }

  async getById(id: number): Promise<Comic | null> {
    const row = await this.db.queryOne<ComicRow>(`${SELECT_COMICS} WHERE c.id = ?;`, [id]);
    return row ? toComic(row) : null;
  }

  async getByPath(filePath: string): Promise<Comic | null> {
    const row = await this.db.queryOne<ComicRow>(`${SELECT_COMICS} WHERE c.file_path = ?;`, [filePath]);
    return row ? toComic(row) : null;
  }

  /** The picture of the comic's first page as a data URL, or null if there is none yet. */
  async getCover(comicId: number): Promise<string | null> {
    const row = await this.db.queryOne<{ image: string }>('SELECT image FROM comic_covers WHERE comic_id = ?;', [
      comicId,
    ]);
    return row?.image ?? null;
  }

  /** The first-page pictures of the given comics, by comic id. Comics without one are left out. */
  async getCovers(comicIds: readonly number[]): Promise<Map<number, string>> {
    const covers = new Map<number, string>();
    // Stay well under SQLite's limit on the number of ? in one statement.
    for (let start = 0; start < comicIds.length; start += 500) {
      const ids = comicIds.slice(start, start + 500);
      const rows = await this.db.query<{ comic_id: number; image: string }>(
        `SELECT comic_id, image FROM comic_covers WHERE comic_id IN (${ids.map(() => '?').join(', ')});`,
        ids,
      );
      for (const row of rows) {
        covers.set(row.comic_id, row.image);
      }
    }
    return covers;
  }

  /**
   * Updates the name and place in the library of comics already registered,
   * in one transaction. Their cover and reading progress are kept.
   */
  async updatePlaces(
    comics: readonly Required<Pick<NewComic, 'fileName' | 'filePath' | 'relativePath' | 'position'>>[],
  ): Promise<void> {
    if (comics.length === 0) {
      return;
    }
    await this.db.runAll(
      comics.map((comic) => ({
        statement: `UPDATE comics SET file_name = ?, relative_path = ?, position = ?, updated_at = ${NOW}
          WHERE file_path = ?;`,
        values: [comic.fileName, comic.relativePath, comic.position, comic.filePath],
      })),
    );
  }

  /**
   * Registers a comic, or updates its name, place in the library (and cover, if
   * given) when a comic with the same path is already registered. Its reading
   * progress is kept.
   */
  async save(comic: NewComic): Promise<Comic> {
    const comicId = `(SELECT id FROM comics WHERE file_path = ?)`;
    const statements = [
      {
        statement: `INSERT INTO comics (file_name, file_path, relative_path, position) VALUES (?, ?, ?, ?)
          ON CONFLICT (file_path) DO UPDATE SET file_name = excluded.file_name,
            relative_path = excluded.relative_path, position = excluded.position, updated_at = ${NOW};`,
        values: [comic.fileName, comic.filePath, comic.relativePath ?? comic.fileName, comic.position ?? 0],
      },
      {
        statement: `INSERT OR IGNORE INTO comic_reading_progress (comic_id) VALUES (${comicId});`,
        values: [comic.filePath],
      },
    ];
    if (comic.coverImage) {
      statements.push({
        statement: `INSERT INTO comic_covers (comic_id, image) VALUES (${comicId}, ?)
          ON CONFLICT (comic_id) DO UPDATE SET image = excluded.image, updated_at = ${NOW};`,
        values: [comic.filePath, comic.coverImage],
      });
    }
    await this.db.runAll(statements);

    const saved = await this.getByPath(comic.filePath);
    if (!saved) {
      throw new Error(`Comic was not saved: ${comic.filePath}`);
    }
    return saved;
  }

  /** Sets the picture of the comic's first page (a data URL). */
  async setCover(comicId: number, image: string): Promise<void> {
    await this.db.run(
      `INSERT INTO comic_covers (comic_id, image) VALUES (?, ?)
       ON CONFLICT (comic_id) DO UPDATE SET image = excluded.image, updated_at = ${NOW};`,
      [comicId, image],
    );
  }

  /** Remembers the last page viewed (zero-based) so reading can resume there. */
  async setLastViewedPage(comicId: number, page: number): Promise<void> {
    if (!Number.isInteger(page) || page < 0) {
      throw new RangeError(`Invalid page: ${page}`);
    }
    await this.db.run(
      `INSERT INTO comic_reading_progress (comic_id, last_page) VALUES (?, ?)
       ON CONFLICT (comic_id) DO UPDATE SET last_page = excluded.last_page, updated_at = ${NOW};`,
      [comicId, page],
    );
  }

  /**
   * Forgets every comic whose location isn't in `locations` (files that were
   * deleted or moved out of the library), with their covers and progress.
   * Returns how many were removed.
   */
  async removeAllExcept(locations: ReadonlySet<string>): Promise<number> {
    const rows = await this.db.query<{ id: number; file_path: string }>('SELECT id, file_path FROM comics;');
    const missing = rows.filter((row) => !locations.has(row.file_path));
    if (missing.length > 0) {
      await this.db.runAll(missing.map((row) => ({ statement: 'DELETE FROM comics WHERE id = ?;', values: [row.id] })));
    }
    return missing.length;
  }

  /** Forgets every comic, with their covers and progress, and the blacklist, e.g. when the library moves to another folder. */
  async removeAll(): Promise<void> {
    await this.db.runAll([{ statement: 'DELETE FROM comics;' }, { statement: 'DELETE FROM comic_blacklist;' }]);
  }

  /** The locations of the comics registered without a cover. */
  async getPathsWithoutCover(): Promise<Set<string>> {
    const rows = await this.db.query<{ file_path: string }>(
      'SELECT file_path FROM comics WHERE id NOT IN (SELECT comic_id FROM comic_covers);',
    );
    return new Set(rows.map((row) => row.file_path));
  }

  /** The damaged files scans skip: their location and the version of the file that was damaged. */
  async getBlacklist(): Promise<Map<string, string>> {
    const rows = await this.db.query<{ file_path: string; version: string }>(
      'SELECT file_path, version FROM comic_blacklist;',
    );
    return new Map(rows.map((row) => [row.file_path, row.version]));
  }

  /** Blacklists a damaged file, forgetting its comic if it was registered. */
  async addToBlacklist(filePath: string, version: string): Promise<void> {
    await this.db.runAll([
      { statement: 'DELETE FROM comics WHERE file_path = ?;', values: [filePath] },
      {
        statement: `INSERT INTO comic_blacklist (file_path, version) VALUES (?, ?)
          ON CONFLICT (file_path) DO UPDATE SET version = excluded.version, created_at = ${NOW};`,
        values: [filePath, version],
      },
    ]);
  }

  async removeFromBlacklist(filePaths: readonly string[]): Promise<void> {
    if (filePaths.length > 0) {
      await this.db.runAll(
        filePaths.map((path) => ({ statement: 'DELETE FROM comic_blacklist WHERE file_path = ?;', values: [path] })),
      );
    }
  }

  /** Forgets a comic, its cover and its progress. The file itself is not deleted. */
  async remove(comicId: number): Promise<void> {
    await this.db.run('DELETE FROM comics WHERE id = ?;', [comicId]);
  }
}
