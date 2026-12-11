import { Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import {
  IonButton,
  IonButtons,
  IonContent,
  IonFooter,
  IonHeader,
  IonIcon,
  IonItem,
  IonLabel,
  IonList,
  IonNote,
  IonProgressBar,
  IonText,
  IonTitle,
  IonToolbar,
} from '@ionic/angular';
import { TranslocoPipe } from '@jsverse/transloco';
import { addIcons } from 'ionicons';
import { alertCircle, arrowBack, arrowForward, checkmarkCircle, folderOpen } from 'ionicons/icons';

import type { ChosenFolder } from '../services/library.service';
import { LibraryService } from '../services/library.service';
import { SettingsService } from '../services/settings.service';
import { ReadingPreferencesComponent } from '../shared/reading-preferences/reading-preferences.component';

type Step = 'preferences' | 'folder' | 'scan';

/**
 * First-run setup: reading preferences, then (Android only) the library folder,
 * then the first scan of the library.
 */
@Component({
  selector: 'app-onboarding',
  templateUrl: 'onboarding.page.html',
  styleUrls: ['onboarding.page.scss'],
  imports: [
    IonHeader,
    IonToolbar,
    IonTitle,
    IonContent,
    IonFooter,
    IonButtons,
    IonButton,
    IonIcon,
    IonList,
    IonItem,
    IonLabel,
    IonNote,
    IonText,
    IonProgressBar,
    TranslocoPipe,
    ReadingPreferencesComponent,
  ],
})
export class OnboardingPage {
  private readonly router = inject(Router);
  private readonly settings = inject(SettingsService);
  protected readonly library = inject(LibraryService);

  /** iOS keeps comics in the app's folder in the Files app, so it skips choosing one. */
  protected readonly steps: Step[] = this.library.needsFolder
    ? ['preferences', 'folder', 'scan']
    : ['preferences', 'scan'];
  protected readonly step = signal<Step>('preferences');
  protected readonly stepNumber = computed(() => this.steps.indexOf(this.step()) + 1);
  protected readonly folder = signal<ChosenFolder | null>(null);
  protected readonly folderError = signal(false);
  protected readonly scan = this.library.state;
  protected readonly isIos = !this.library.needsFolder;
  protected readonly reading = computed(() => {
    const state = this.scan();
    return state.phase === 'reading' ? state : null;
  });
  protected readonly done = computed(() => {
    const state = this.scan();
    return state.phase === 'done' ? state : null;
  });

  protected readonly canGoBack = computed(() => {
    const phase = this.scan().phase;
    return this.stepNumber() > 1 && !(this.step() === 'scan' && (phase === 'listing' || phase === 'reading'));
  });
  protected readonly canGoNext = computed(() => {
    switch (this.step()) {
      case 'preferences':
        return true;
      case 'folder':
        return this.folder() !== null;
      case 'scan':
        return this.scan().phase === 'done' || this.scan().phase === 'error';
    }
  });

  constructor() {
    addIcons({ alertCircle, arrowBack, arrowForward, checkmarkCircle, folderOpen });
  }

  protected async chooseFolder(): Promise<void> {
    this.folderError.set(false);
    try {
      const chosen = await this.library.chooseFolder();
      if (chosen) {
        this.folder.set(chosen);
      }
    } catch (error) {
      console.error('Could not choose the folder', error);
      this.folderError.set(true);
    }
  }

  protected back(): void {
    this.step.set(this.steps[this.stepNumber() - 2]);
  }

  protected async next(): Promise<void> {
    if (this.step() === 'scan') {
      await this.finish();
      return;
    }
    this.step.set(this.steps[this.stepNumber()]);
    if (this.step() === 'scan') {
      void this.library.scan();
    }
  }

  protected retry(): void {
    void this.library.scan();
  }

  private async finish(): Promise<void> {
    try {
      await this.settings.setOnboardingCompleted();
    } catch (error) {
      // The app still opens; the setup will just be shown again next time.
      console.error('Could not save that the setup is finished', error);
    }
    await this.router.navigateByUrl('/tabs/home', { replaceUrl: true });
  }
}
