import { provideHttpClient } from '@angular/common/http';
import { inject, isDevMode, provideAppInitializer } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import {
  RouteReuseStrategy,
  provideRouter,
  withComponentInputBinding,
  withPreloading,
  PreloadAllModules,
} from '@angular/router';
import { IonicRouteStrategy, provideIonicAngular } from '@ionic/angular';
import { provideTransloco } from '@jsverse/transloco';

import { AppComponent } from './app/app.component';
import { routes } from './app/app.routes';
import { AppLockService } from './app/services/app-lock.service';
import { SettingsService } from './app/services/settings.service';
import { DEFAULT_LANG, TranslocoHttpLoader } from './app/transloco-loader';

bootstrapApplication(AppComponent, {
  providers: [
    { provide: RouteReuseStrategy, useClass: IonicRouteStrategy },
    provideIonicAngular(),
    provideRouter(routes, withPreloading(PreloadAllModules), withComponentInputBinding()),
    provideHttpClient(),
    provideAppInitializer(async () => {
      const lock = inject(AppLockService);
      const settings = inject(SettingsService);
      await lock.init();
      // Locked, the app starts with the lock screen, and the route guards wait for the settings.
      if (!lock.locked()) {
        await settings.ready();
      }
    }),
    provideTransloco({
      config: {
        availableLangs: [
          'bg',
          'ca',
          'da',
          'de',
          'en',
          'es',
          'fi',
          'fr',
          'ja',
          'nb',
          'pl',
          'pt',
          'ru',
          'sv',
          'uk',
          'zh-Hans',
          'zh-Hant',
        ],
        defaultLang: DEFAULT_LANG,
        // Remove this option if your application doesn't support changing language in runtime.
        reRenderOnLangChange: true,
        prodMode: !isDevMode(),
      },
      loader: TranslocoHttpLoader,
    }),
  ],
});
