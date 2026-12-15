import { TestBed } from '@angular/core/testing';

import type { LibraryTileKind } from './library-tile.component';
import { LibraryTileComponent, comicTitle } from './library-tile.component';

describe('LibraryTileComponent', () => {
  function render(kind: LibraryTileKind, name: string, cover: string | null = null): HTMLElement {
    const fixture = TestBed.createComponent(LibraryTileComponent);
    fixture.componentRef.setInput('kind', kind);
    fixture.componentRef.setInput('name', name);
    fixture.componentRef.setInput('cover', cover);
    fixture.detectChanges();
    return fixture.nativeElement;
  }

  it("shows a comic's cover and its file name without .cbz", () => {
    const tile = render('comic', 'Berserk Vol 2.CBZ', 'data:image/jpeg;base64,AAAA');
    expect(tile.querySelector('img')?.getAttribute('src')).toBe('data:image/jpeg;base64,AAAA');
    expect(tile.querySelector('.name')?.textContent?.trim()).toBe('Berserk Vol 2');
  });

  it('shows a placeholder for a comic without a cover', () => {
    const tile = render('comic', 'broken.cbz');
    expect(tile.querySelector('img')).toBeNull();
    expect(tile.querySelector<HTMLElement & { name?: string }>('ion-icon')?.name).toBe('book-outline');
  });

  it('shows a folder icon for folders, keeping dots in their names', () => {
    const tile = render('folder', 'Vol.cbz stuff');
    expect(tile.querySelector<HTMLElement & { name?: string }>('ion-icon')?.name).toBe('folder');
    expect(tile.querySelector('.name')?.textContent?.trim()).toBe('Vol.cbz stuff');
  });

  it('shows an arrow pointing left for the way back', () => {
    expect(render('back', 'Back').querySelector<HTMLElement & { name?: string }>('ion-icon')?.name).toBe('arrow-back');
  });

  it('shows the folder it is in only when given', () => {
    const fixture = TestBed.createComponent(LibraryTileComponent);
    fixture.componentRef.setInput('name', 'Vol 1.cbz');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.location')).toBeNull();

    fixture.componentRef.setInput('location', 'Manga / Berserk');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.location').textContent.trim()).toBe('Manga / Berserk');
  });

  it.each(['cbz', 'ZIP', 'Cbr', 'rar'])('strips only a final .%s from a comic title', (extension) => {
    expect(comicTitle(`Vol.1.cbz.${extension}`)).toBe('Vol.1.cbz');
    expect(comicTitle(`Vol.1.${extension}.txt`)).toBe(`Vol.1.${extension}.txt`);
  });
});
