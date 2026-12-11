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
import { DatabaseService } from './app/services/database.service';
import { SettingsService } from './app/services/settings.service';
import { DEFAULT_LANG, TranslocoHttpLoader } from './app/transloco-loader';

bootstrapApplication(AppComponent, {
  providers: [
    { provide: RouteReuseStrategy, useClass: IonicRouteStrategy },
    provideIonicAngular(),
    provideRouter(routes, withPreloading(PreloadAllModules), withComponentInputBinding()),
    provideHttpClient(),
    provideAppInitializer(() => {
      const database = inject(DatabaseService);
      const settings = inject(SettingsService);
      // The app still opens if this fails; the default settings are used.
      return database
        .init()
        .then(() => settings.load())
        .catch((error: unknown) => console.error('Could not open the database', error));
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
