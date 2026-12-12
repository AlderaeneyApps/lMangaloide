import type { OnDestroy } from '@angular/core';
import { Component, inject } from '@angular/core';
import { App } from '@capacitor/app';
import { IonButton, IonIcon, Platform } from '@ionic/angular';
import { TranslocoPipe } from '@jsverse/transloco';
import { addIcons } from 'ionicons';
import { lockClosed } from 'ionicons/icons';

import { AppLockService } from '../services/app-lock.service';

/** Covers the whole app while it is locked. */
@Component({
  selector: 'app-lock-screen',
  templateUrl: 'lock-screen.component.html',
  styleUrls: ['lock-screen.component.scss'],
  imports: [IonButton, IonIcon, TranslocoPipe],
})
export class LockScreenComponent implements OnDestroy {
  protected readonly lock = inject(AppLockService);
  /** Android's back button leaves the app instead of moving around under the lock screen. */
  private readonly backButton = inject(Platform).backButton.subscribeWithPriority(1000, () => void App.minimizeApp());

  constructor() {
    addIcons({ lockClosed });
  }

  ngOnDestroy(): void {
    this.backButton.unsubscribe();
  }
}
