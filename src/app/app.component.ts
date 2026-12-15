import { Component, DOCUMENT, effect, inject } from '@angular/core';
import { IonApp, IonRouterOutlet } from '@ionic/angular';

import { LockScreenComponent } from './lock-screen/lock-screen.component';
import { AppTheme } from './models/settings.model';
import { AppLockService } from './services/app-lock.service';
import { LanguageService } from './services/language.service';
import { SettingsService } from './services/settings.service';

@Component({
  selector: 'app-root',
  templateUrl: 'app.component.html',
  imports: [IonApp, IonRouterOutlet, LockScreenComponent],
})
export class AppComponent {
  protected readonly lock = inject(AppLockService);

  constructor() {
    const root = inject(DOCUMENT).documentElement;
    const settings = inject(SettingsService);
    effect((onCleanup) => {
      const theme = settings.theme();
      const system = window.matchMedia('(prefers-color-scheme: dark)');
      const apply = () => {
        const dark = theme === AppTheme.System ? system.matches : theme !== AppTheme.Light;
        root.classList.toggle('ion-palette-dark', dark);
        root.classList.toggle('theme-oled', theme === AppTheme.Oled);
        root.style.colorScheme = dark ? 'dark' : 'light';
      };
      apply();
      if (theme === AppTheme.System) {
        system.addEventListener('change', apply);
        onCleanup(() => system.removeEventListener('change', apply));
      }
    });

    void inject(LanguageService).init();
    // Asks right away when the app opens locked.
    void this.lock.unlock();
  }
}
