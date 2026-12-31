import type { capSQLiteVersionUpgrade } from '@capacitor-community/sqlite';

/** Name of the app's SQLite database (stored as `lmangaloideSQLite.db` on device). */
export const DB_NAME = 'lmangaloide';

/** ISO-8601 UTC timestamp, used as the default for the *_at columns. */
const NOW = `(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`;

/**
 * Schema migrations, oldest first. The plugin runs every migration whose
 * `toVersion` is above the database's current version, in a transaction.
 *
 * Never edit a migration that has shipped: add a new one with the next version.
 */
export const MIGRATIONS: capSQLiteVersionUpgrade[] = [
  {
    toVersion: 1,
    statements: [
      // App settings as key/value pairs, so new settings need no schema change.
      `CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY NOT NULL,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL DEFAULT ${NOW}
      );`,
      `INSERT OR IGNORE INTO settings (key, value) VALUES ('reader_mode', 'paginated');`,

      // Comic files found in the device's storage.
      `CREATE TABLE IF NOT EXISTS comics (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        file_name TEXT NOT NULL,
        file_path TEXT NOT NULL UNIQUE,
        created_at TEXT NOT NULL DEFAULT ${NOW},
        updated_at TEXT NOT NULL DEFAULT ${NOW}
      );`,

      // Picture of each comic's first page, kept apart so listing comics doesn't load images.
      `CREATE TABLE IF NOT EXISTS comic_covers (
        comic_id INTEGER PRIMARY KEY NOT NULL REFERENCES comics (id) ON DELETE CASCADE,
        image TEXT NOT NULL,
        updated_at TEXT NOT NULL DEFAULT ${NOW}
      );`,

      // Reading position, written often while reading.
      `CREATE TABLE IF NOT EXISTS comic_reading_progress (
        comic_id INTEGER PRIMARY KEY NOT NULL REFERENCES comics (id) ON DELETE CASCADE,
        last_page INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL DEFAULT ${NOW}
      );`,
    ],
  },
  {
    toVersion: 2,
    statements: [
      // Page direction for the paginated reader; manga read right to left.
      `INSERT OR IGNORE INTO settings (key, value) VALUES ('reading_direction', 'rtl');`,
    ],
  },
  {
    toVersion: 3,
    statements: [
      // Where the comic is inside the library folder, e.g. 'Series/Vol 1.cbz'.
      `ALTER TABLE comics ADD COLUMN relative_path TEXT NOT NULL DEFAULT '';`,
      // Order the scan found the comic in: depth first, folders in natural name order.
      `ALTER TABLE comics ADD COLUMN position INTEGER NOT NULL DEFAULT 0;`,
      `CREATE INDEX IF NOT EXISTS comics_position ON comics (position);`,
    ],
  },
  {
    toVersion: 4,
    statements: [
      // Files that can't be decompressed: scans skip them while their version (size and date) is the same.
      `CREATE TABLE IF NOT EXISTS comic_blacklist (
        file_path TEXT PRIMARY KEY NOT NULL,
        version TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT ${NOW}
      );`,
    ],
  },
  {
    toVersion: 5,
    statements: [
      // Remove the v1 seed before onboarding so the app's default applies.
      `DELETE FROM settings
       WHERE key = 'reader_mode' AND value = 'paginated'
         AND NOT EXISTS (SELECT 1 FROM settings WHERE key = 'onboarding_completed' AND value = '1');`,
    ],
  },
];

/** The schema version the app expects: the newest migration's. */
export const DB_VERSION = Math.max(...MIGRATIONS.map((migration) => migration.toVersion));
