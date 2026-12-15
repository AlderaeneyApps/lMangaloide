import { Component, inject } from '@angular/core';
import type { CheckboxCustomEvent, RadioGroupCustomEvent, SelectCustomEvent } from '@ionic/angular';
import {
  IonCheckbox,
  IonItem,
  IonLabel,
  IonList,
  IonListHeader,
  IonRadio,
  IonRadioGroup,
  IonSelect,
  IonSelectOption,
} from '@ionic/angular';
import { TranslocoPipe } from '@jsverse/transloco';

import { AppTheme, ReaderMode, ReadingDirection } from '../../models/settings.model';
import { LanguageService } from '../../services/language.service';
import { SettingsService } from '../../services/settings.service';

/** The language, theme and reading options, shared by the settings page and the first-run setup. */
@Component({
  selector: 'app-reading-preferences',
  templateUrl: 'reading-preferences.component.html',
  imports: [
    IonList,
    IonListHeader,
    IonItem,
    IonLabel,
    IonSelect,
    IonSelectOption,
    IonRadioGroup,
    IonRadio,
    IonCheckbox,
    TranslocoPipe,
  ],
})
export class ReadingPreferencesComponent {
  protected readonly language = inject(LanguageService);
  protected readonly settings = inject(SettingsService);
  protected readonly themes = Object.values(AppTheme);
  protected readonly ReaderMode = ReaderMode;
  protected readonly ReadingDirection = ReadingDirection;

  protected async onLanguageChange(event: SelectCustomEvent<string>): Promise<void> {
    try {
      await this.language.setLanguage(event.detail.value);
    } catch (error) {
      // setLanguage applies the language even when it can't be saved.
      console.error('Could not save the language', error);
    }
  }

  protected async onThemeChange(event: SelectCustomEvent<AppTheme>): Promise<void> {
    try {
      await this.settings.setTheme(event.detail.value);
    } catch (error) {
      console.error('Could not save the theme', error);
      event.target.value = this.settings.theme();
    }
  }

  protected async onReaderModeChange(event: RadioGroupCustomEvent<ReaderMode>): Promise<void> {
    try {
      await this.settings.setReaderMode(event.detail.value);
    } catch (error) {
      console.error('Could not save the reader mode', error);
      event.target.value = this.settings.readerMode();
    }
  }

  protected async onReadingDirectionChange(event: RadioGroupCustomEvent<ReadingDirection>): Promise<void> {
    try {
      await this.settings.setReadingDirection(event.detail.value);
    } catch (error) {
      console.error('Could not save the reading direction', error);
      event.target.value = this.settings.readingDirection();
    }
  }

  protected async onIgnoreNotchChange(event: CheckboxCustomEvent): Promise<void> {
    try {
      await this.settings.setIgnoreNotch(event.detail.checked);
    } catch (error) {
      console.error('Could not save the notch option', error);
      event.target.checked = this.settings.ignoreNotch();
    }
  }
}
