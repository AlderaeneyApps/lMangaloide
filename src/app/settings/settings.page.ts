import { Component, computed, inject, signal } from '@angular/core';
import type { CheckboxCustomEvent } from '@ionic/angular';
import {
  AlertController,
  IonCheckbox,
  IonContent,
  IonHeader,
  IonIcon,
  IonItem,
  IonLabel,
  IonList,
  IonListHeader,
  IonNote,
  IonProgressBar,
  IonText,
  IonTitle,
  IonToolbar,
} from '@ionic/angular';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { addIcons } from 'ionicons';
import { folderOpen, refresh, swapHorizontal } from 'ionicons/icons';

import { AppLockService } from '../services/app-lock.service';
import { LibraryService } from '../services/library.service';
import { SettingsService } from '../services/settings.service';
import { ReadingPreferencesComponent } from '../shared/reading-preferences/reading-preferences.component';

@Component({
  selector: 'app-settings',
  templateUrl: 'settings.page.html',
  styleUrls: ['settings.page.scss'],
  imports: [
    IonHeader,
    IonToolbar,
    IonTitle,
    IonContent,
    IonList,
    IonListHeader,
    IonItem,
    IonIcon,
    IonLabel,
    IonNote,
    IonText,
    IonProgressBar,
    IonCheckbox,
    TranslocoPipe,
    ReadingPreferencesComponent,
  ],
})
export class SettingsPage {
  private readonly alerts = inject(AlertController);
  private readonly transloco = inject(TranslocoService);
  protected readonly library = inject(LibraryService);
  protected readonly settings = inject(SettingsService);
  protected readonly lock = inject(AppLockService);
  /** Translation key of why the lock couldn't be changed. */
  protected readonly lockError = signal<string | null>(null);

  /** The scan lives in LibraryService, so it carries on (and shows here again) when the user leaves the page. */
  protected readonly scan = this.library.state;
  protected readonly scanning = computed(() => this.library.isScanning());
  protected readonly reading = computed(() => {
    const state = this.scan();
    return state.phase === 'reading' ? state : null;
  });
  protected readonly done = computed(() => {
    const state = this.scan();
    return state.phase === 'done' ? state : null;
  });
  /** The folder can't be read any more (access withdrawn, moved or deleted), so it has to be chosen again. */
  protected readonly folderLost = computed(() => {
    const state = this.scan();
    return (
      this.library.needsFolder && state.phase === 'error' && (state.code === 'NO_ACCESS' || state.code === 'NO_FOLDER')
    );
  });
  protected readonly folderError = signal(false);
  /** The saved name, or for a folder chosen before names were saved, the last part of its URI. */
  protected readonly folderName = computed(
    () => this.settings.libraryFolderName() ?? folderNameFromUri(this.settings.libraryFolder()),
  );

  constructor() {
    addIcons({ folderOpen, refresh, swapHorizontal });
  }

  protected async onLockChange(event: CheckboxCustomEvent): Promise<void> {
    this.lockError.set(null);
    try {
      if (!event.detail.checked) {
        await this.lock.disable();
      } else if ((await this.lock.enable()) === 'unavailable') {
        this.lockError.set('lock.unavailable');
      }
    } catch (error) {
      console.error('Could not change the lock', error);
      this.lockError.set('lock.error');
    }
    // Back to how it was if the user backed out or it failed.
    event.target.checked = this.lock.enabled();
  }

  protected rescan(): void {
    void this.library.scan();
  }

  /** Android: another folder replaces the library, so ask first when there is one. */
  protected async changeFolder(): Promise<void> {
    this.folderError.set(false);
    if (this.settings.libraryFolder() && !(await this.confirmChange())) {
      return;
    }
    try {
      if (await this.library.chooseFolder()) {
        void this.library.scan();
      }
    } catch (error) {
      console.error('Could not choose the folder', error);
      this.folderError.set(true);
    }
  }

  private async confirmChange(): Promise<boolean> {
    const t = (key: string) => this.transloco.translate(key);
    const alert = await this.alerts.create({
      header: t('settings.library.confirmTitle'),
      message: t('settings.library.confirmMessage'),
      buttons: [
        { text: t('common.cancel'), role: 'cancel' },
        { text: t('settings.library.confirm'), role: 'confirm' },
      ],
    });
    await alert.present();
    return (await alert.onDidDismiss()).role === 'confirm';
  }
}

/** `content://…/tree/primary%3ADownload%2FComics` → `Comics`. */
function folderNameFromUri(uri: string | null): string | null {
  const tree = uri?.split('/tree/')[1];
  if (!tree) {
    return null;
  }
  return decodeURIComponent(tree).split(/[:/]/).filter(Boolean).pop() ?? null;
}
