import type { Comic } from '../models/comic.model';
import { comicTitle } from '../shared/library-tile/library-tile.component';

/** What a folder of the library holds directly. */
export interface FolderContents {
  /** Names of its subfolders, in alphabetical order. */
  folders: string[];
  /** Its comics, in alphabetical order of their title. */
  comics: Comic[];
}

/**
 * Alphabetical order for names in any script, mixed freely: the Unicode
 * collation rules for `language`, ignoring case and accents, and with numbers
 * compared by value (`Vol 2` before `Vol 10`).
 */
export function libraryCollator(language: string): Intl.Collator {
  return new Intl.Collator(language, { numeric: true, sensitivity: 'base' });
}

/** Whether the comic at `relativePath` is somewhere inside the folder at `path`. */
export function isInside(relativePath: string, path: readonly string[]): boolean {
  const parts = relativePath.split('/');
  return parts.length > path.length && path.every((name, index) => parts[index] === name);
}

/**
 * The subfolders and comics directly inside the folder at `path` (folder
 * names from the library folder down; `[]` is the library folder itself).
 * Folders exist as far as they lead to comics: they come from the comics'
 * relative paths.
 */
export function folderContents(
  comics: readonly Comic[],
  path: readonly string[],
  collator: Intl.Collator,
): FolderContents {
  const folders = new Set<string>();
  const here: Comic[] = [];
  for (const comic of comics) {
    if (!isInside(comic.relativePath, path)) {
      continue;
    }
    const parts = comic.relativePath.split('/');
    if (parts.length === path.length + 1) {
      here.push(comic);
    } else {
      folders.add(parts[path.length]);
    }
  }
  return {
    folders: [...folders].sort(collator.compare),
    comics: here.sort(
      (a, b) =>
        collator.compare(comicTitle(a.fileName), comicTitle(b.fileName)) || a.fileName.localeCompare(b.fileName),
    ),
  };
}
