import { signal } from '@angular/core';
import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { TranslocoTestingModule } from '@jsverse/transloco';

import { AppTheme, ReaderMode, ReadingDirection } from '../../models/settings.model';
import { LanguageService } from '../../services/language.service';
import { SettingsService } from '../../services/settings.service';

import { ReadingPreferencesComponent } from './reading-preferences.component';

describe('ReadingPreferencesComponent', () => {
  let fixture: ComponentFixture<ReadingPreferencesComponent>;
  const readerMode = signal(ReaderMode.Paginated);
  const settings = {
    theme: signal(AppTheme.System),
    readerMode,
    readingDirection: signal(ReadingDirection.RightToLeft),
    ignoreNotch: signal(false),
    setIgnoreNotch: vi.fn(async () => undefined),
    setReaderMode: vi.fn(async (mode: ReaderMode) => readerMode.set(mode)),
    setReadingDirection: vi.fn(async () => undefined),
  };
  const language = {
    current: signal('en'),
    options: [
      { code: 'en', name: 'English' },
      { code: 'es', name: 'Español' },
    ],
    setLanguage: vi.fn(async () => undefined),
  };

  beforeEach(async () => {
    readerMode.set(ReaderMode.Paginated);
    await TestBed.configureTestingModule({
      imports: [
        ReadingPreferencesComponent,
        TranslocoTestingModule.forRoot({
          langs: { en: { settings: { title: 'Settings' } } },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
        }),
      ],
      providers: [
        { provide: SettingsService, useValue: settings },
        { provide: LanguageService, useValue: language },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ReadingPreferencesComponent);
    fixture.detectChanges();
  });

  const query = (selector: string): HTMLElement | null => fixture.nativeElement.querySelector(selector);

  it('lists every language in the selector', () => {
    const options = fixture.nativeElement.querySelectorAll('[data-testid="language-select"] ion-select-option');
    expect(options).toHaveLength(2);
  });

  it('shows the page direction options in page by page mode', () => {
    expect(query('[data-testid="reading-direction"]')).not.toBeNull();
  });

  it('hides the page direction options in infinite scroll mode', () => {
    readerMode.set(ReaderMode.InfiniteScroll);
    fixture.detectChanges();
    expect(query('[data-testid="reading-direction"]')).toBeNull();
  });

  it('saves the reader mode when it changes', async () => {
    const group = query('[data-testid="reader-mode"]')!;
    group.dispatchEvent(new CustomEvent('ionChange', { detail: { value: ReaderMode.InfiniteScroll } }));
    await fixture.whenStable();
    expect(settings.setReaderMode).toHaveBeenCalledWith(ReaderMode.InfiniteScroll);
  });

  it('saves the notch option when it changes, and puts it back if that fails', async () => {
    const checkbox = query('[data-testid="ignore-notch"]') as HTMLIonCheckboxElement;
    const check = async () => {
      checkbox.checked = true;
      checkbox.dispatchEvent(new CustomEvent('ionChange', { detail: { checked: true } }));
      await fixture.whenStable();
    };
    await check();
    expect(settings.setIgnoreNotch).toHaveBeenCalledWith(true);
    expect(checkbox.checked).toBe(true);

    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    settings.setIgnoreNotch.mockRejectedValueOnce(new Error('disk full'));
    await check();
    expect(checkbox.checked).toBe(false);
  });
});
