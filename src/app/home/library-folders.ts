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
    comics: here.sort(byTitle(collator)),
  };
}

/** Alphabetical order of the comics' titles; their place in the library settles ties. */
function byTitle(collator: Intl.Collator): (a: Comic, b: Comic) => number {
  return (a, b) =>
    collator.compare(comicTitle(a.fileName), comicTitle(b.fileName)) || a.relativePath.localeCompare(b.relativePath);
}

/**
 * The subfolders and comics of `contents` whose name, as shown, contains
 * `term`, ignoring case and accents like the alphabetical order does. A blank
 * term matches everything.
 */
export function filterContents(contents: FolderContents, term: string): FolderContents {
  const wanted = searchable(term.trim());
  if (!wanted) {
    return contents;
  }
  return {
    folders: contents.folders.filter((name) => searchable(name).includes(wanted)),
    comics: contents.comics.filter((comic) => searchable(comicTitle(comic.fileName)).includes(wanted)),
  };
}

/** What a search of the whole library finds. */
export interface LibraryMatches {
  /** The folders found, each as its path: folder names from the library folder down. */
  folders: string[][];
  comics: Comic[];
}

/**
 * The folders and comics anywhere in the library whose own name, as shown,
 * contains `term`, matched and sorted like those of a single folder.
 */
export function searchLibrary(comics: readonly Comic[], term: string, collator: Intl.Collator): LibraryMatches {
  const wanted = searchable(term.trim());
  const folders = new Map<string, string[]>();
  for (const comic of comics) {
    const parents = comic.relativePath.split('/').slice(0, -1);
    parents.forEach((_, index) => {
      const path = parents.slice(0, index + 1);
      folders.set(path.join('/'), path);
    });
  }
  return {
    folders: [...folders.values()]
      .filter((path) => searchable(path.at(-1)!).includes(wanted))
      .sort((a, b) => collator.compare(a.at(-1)!, b.at(-1)!) || a.join('/').localeCompare(b.join('/'))),
    comics: comics.filter((comic) => searchable(comicTitle(comic.fileName)).includes(wanted)).sort(byTitle(collator)),
  };
}

/** `Élan` → `elan`, whether the file system stores the accent apart from its letter or not. */
function searchable(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}
