import { Component, computed, input } from '@angular/core';
import { IonIcon } from '@ionic/angular';
import { addIcons } from 'ionicons';
import { arrowBack, bookOutline, folder } from 'ionicons/icons';

/** What a tile stands for: a comic, a folder, or the way back to the parent folder. */
export type LibraryTileKind = 'comic' | 'folder' | 'back';

/**
 * One entry of the library grid: a picture (the comic's first page, or an
 * icon for folders and the way back) with its name underneath. The whole
 * tile is a button; bind `(click)` on it.
 */
@Component({
  selector: 'app-library-tile',
  templateUrl: 'library-tile.component.html',
  styleUrls: ['library-tile.component.scss'],
  imports: [IonIcon],
})
export class LibraryTileComponent {
  readonly kind = input<LibraryTileKind>('comic');
  /** A comic's file name (its extension is hidden), a folder's name, or the label of the way back. */
  readonly name = input.required<string>();
  /** A comic's first page as an image URL; a placeholder is shown without one. */
  readonly cover = input<string | null>(null);

  /** The folder it is in, shown under the name, e.g. for search results from anywhere in the library. */
  readonly location = input<string | null>(null);

  protected readonly label = computed(() => (this.kind() === 'comic' ? comicTitle(this.name()) : this.name()));
  protected readonly icon = computed(() => {
    switch (this.kind()) {
      case 'back':
        return 'arrow-back';
      case 'folder':
        return 'folder';
      case 'comic':
        return 'book-outline';
    }
  });

  constructor() {
    addIcons({ arrowBack, bookOutline, folder });
  }
}

/** `Vol 1.cbz` → `Vol 1`. */
export function comicTitle(fileName: string): string {
  return fileName.replace(/\.(?:cbz|zip|cbr|rar)$/i, '');
}
