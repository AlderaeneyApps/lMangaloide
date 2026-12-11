import type { Comic } from '../models/comic.model';

import { folderContents, libraryCollator } from './library-folders';

let nextId = 1;
const comic = (relativePath: string): Comic => ({
  id: nextId++,
  fileName: relativePath.split('/').pop()!,
  filePath: `loc:${relativePath}`,
  relativePath,
  position: 0,
  lastViewedPage: 0,
  createdAt: '',
  updatedAt: '',
});

describe('folderContents', () => {
  const collator = libraryCollator('en');
  const library = [
    comic('Zeta.cbz'),
    comic('alpha.cbz'),
    comic('Manga/Berserk/Vol 10.cbz'),
    comic('Manga/Berserk/Vol 2.cbz'),
    comic('Manga/Berserk/Extras/Artbook.cbz'),
    comic('Manga/Akira 1.cbz'),
    comic('Comics/Saga 1.cbz'),
  ];
  const names = (path: string[]) => {
    const contents = folderContents(library, path, collator);
    return { folders: contents.folders, comics: contents.comics.map((c) => c.fileName) };
  };

  it('shows the top folders and the comics stored directly in the library folder', () => {
    expect(names([])).toEqual({ folders: ['Comics', 'Manga'], comics: ['alpha.cbz', 'Zeta.cbz'] });
  });

  it('shows what is inside a subfolder, however deep', () => {
    expect(names(['Manga'])).toEqual({ folders: ['Berserk'], comics: ['Akira 1.cbz'] });
    expect(names(['Manga', 'Berserk'])).toEqual({ folders: ['Extras'], comics: ['Vol 2.cbz', 'Vol 10.cbz'] });
    expect(names(['Manga', 'Berserk', 'Extras'])).toEqual({ folders: [], comics: ['Artbook.cbz'] });
  });

  it("doesn't mistake a folder for another whose name starts the same", () => {
    const contents = folderContents([comic('Man/a.cbz'), comic('Manga/b.cbz')], ['Man'], collator);
    expect(contents.comics.map((c) => c.fileName)).toEqual(['a.cbz']);
  });

  it('sorts names in any script alphabetically, ignoring case and accents', () => {
    const mixed = [
      'Ёлка.cbz',
      'Élan.cbz',
      'zebra.cbz',
      'Ábaco.cbz',
      'ドラゴン.cbz',
      'Банан.cbz',
      'bote.cbz',
      '漫画.cbz',
    ].map(comic);
    const sorted = folderContents(mixed, [], collator).comics.map((c) => c.fileName);
    // Latin first (Á with the a's, É with the e's), then Cyrillic (Б before Ё), then Japanese.
    expect(sorted.slice(0, 6)).toEqual(['Ábaco.cbz', 'bote.cbz', 'Élan.cbz', 'zebra.cbz', 'Банан.cbz', 'Ёлка.cbz']);
    expect(sorted.slice(6).sort()).toEqual(['ドラゴン.cbz', '漫画.cbz'].sort());
  });

  it('sorts by title, without the extension', () => {
    const contents = folderContents([comic('Vol 1 Extra.cbz'), comic('Vol 1.cbz')], [], collator);
    expect(contents.comics.map((c) => c.fileName)).toEqual(['Vol 1.cbz', 'Vol 1 Extra.cbz']);
  });
});
