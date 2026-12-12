import { Component, inject } from '@angular/core';
import { IonApp, IonRouterOutlet } from '@ionic/angular';

import { LockScreenComponent } from './lock-screen/lock-screen.component';
import { AppLockService } from './services/app-lock.service';
import { LanguageService } from './services/language.service';

@Component({
  selector: 'app-root',
  templateUrl: 'app.component.html',
  imports: [IonApp, IonRouterOutlet, LockScreenComponent],
})
export class AppComponent {
  protected readonly lock = inject(AppLockService);

  constructor() {
    void inject(LanguageService).init();
    // Asks right away when the app opens locked.
    void this.lock.unlock();
  }
}
