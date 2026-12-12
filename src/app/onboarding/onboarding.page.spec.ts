import { Component, signal } from '@angular/core';
import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { TranslocoTestingModule } from '@jsverse/transloco';

import type { ScanState } from '../services/library.service';
import { LibraryService } from '../services/library.service';
import { SettingsService } from '../services/settings.service';
import { ReadingPreferencesComponent } from '../shared/reading-preferences/reading-preferences.component';

import { OnboardingPage } from './onboarding.page';

@Component({ selector: 'app-reading-preferences', template: '' })
class ReadingPreferencesStubComponent {}

describe('OnboardingPage', () => {
  let fixture: ComponentFixture<OnboardingPage>;
  const state = signal<ScanState>({ phase: 'idle' });
  const library = {
    state,
    needsFolder: false,
    scan: vi.fn(async () => undefined),
    chooseFolder: vi.fn(async () => ({ folder: 'content://tree/comics', name: 'Comics' })),
  };
  const settings = { setOnboardingCompleted: vi.fn(async () => undefined) };
  const router = { navigateByUrl: vi.fn(async () => true) };

  async function create(needsFolder: boolean): Promise<void> {
    library.needsFolder = needsFolder;
    await TestBed.configureTestingModule({
      imports: [
        OnboardingPage,
        TranslocoTestingModule.forRoot({
          langs: { en: {} },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
        }),
      ],
      providers: [
        { provide: LibraryService, useValue: library },
        { provide: SettingsService, useValue: settings },
        { provide: Router, useValue: router },
      ],
    })
      .overrideComponent(OnboardingPage, {
        remove: { imports: [ReadingPreferencesComponent] },
        add: { imports: [ReadingPreferencesStubComponent] },
      })
      .compileComponents();
    fixture = TestBed.createComponent(OnboardingPage);
    fixture.detectChanges();
  }

  const query = (testId: string): HTMLElement | null =>
    fixture.nativeElement.querySelector(`[data-testid="${testId}"]`);

  async function click(testId: string): Promise<void> {
    query(testId)!.click();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  beforeEach(() => {
    vi.clearAllMocks();
    state.set({ phase: 'idle' });
  });

  it('goes straight from the preferences to the scan when there is no folder to choose (iOS)', async () => {
    await create(false);
    expect(query('step-preferences')).not.toBeNull();

    await click('next');

    expect(query('step-scan')).not.toBeNull();
    expect(library.scan).toHaveBeenCalled();
  });

  it('asks for a folder before scanning on Android', async () => {
    await create(true);
    await click('next');

    expect(query('step-folder')).not.toBeNull();
    expect(query('next')!.hasAttribute('disabled') || (query('next') as HTMLIonButtonElement).disabled).toBe(true);

    await click('choose-folder');
    expect(library.chooseFolder).toHaveBeenCalled();
    expect((query('next') as HTMLIonButtonElement).disabled).toBe(false);

    await click('next');
    expect(query('step-scan')).not.toBeNull();
    expect(library.scan).toHaveBeenCalled();
  });

  it('finishes the setup once the scan is done', async () => {
    await create(false);
    await click('next');
    expect((query('next') as HTMLIonButtonElement).disabled).toBe(true);

    state.set({ phase: 'done', total: 3, added: 3, removed: 0, damaged: 0 });
    fixture.detectChanges();
    expect(query('scan-found')).not.toBeNull();

    await click('next');
    expect(settings.setOnboardingCompleted).toHaveBeenCalled();
    expect(router.navigateByUrl).toHaveBeenCalledWith('/tabs/home', { replaceUrl: true });
  });
});
