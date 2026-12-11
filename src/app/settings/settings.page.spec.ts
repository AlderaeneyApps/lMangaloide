import { Component, computed, signal } from '@angular/core';
import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { AlertController } from '@ionic/angular';
import { TranslocoTestingModule } from '@jsverse/transloco';

import type { ScanState } from '../services/library.service';
import { LibraryService } from '../services/library.service';
import { SettingsService } from '../services/settings.service';
import { ReadingPreferencesComponent } from '../shared/reading-preferences/reading-preferences.component';

import { SettingsPage } from './settings.page';

@Component({ selector: 'app-reading-preferences', template: '' })
class ReadingPreferencesStubComponent {}

describe('SettingsPage', () => {
  let fixture: ComponentFixture<SettingsPage>;
  const state = signal<ScanState>({ phase: 'idle' });
  const scanning = computed(() => state().phase === 'listing' || state().phase === 'reading');
  const library = {
    state,
    needsFolder: true,
    isScanning: () => scanning(),
    scan: vi.fn(async () => undefined),
    chooseFolder: vi.fn(async () => ({ folder: 'content://tree/new', name: 'New', changed: true })),
  };
  const libraryFolder = signal<string | null>('content://tree/comics');
  const settings = { libraryFolder, libraryFolderName: signal<string | null>('Comics') };
  let confirmRole = 'confirm';
  const alerts = {
    create: vi.fn(async () => ({
      present: async () => undefined,
      onDidDismiss: async () => ({ role: confirmRole }),
    })),
  };

  async function create(needsFolder = true): Promise<void> {
    library.needsFolder = needsFolder;
    await TestBed.configureTestingModule({
      imports: [
        SettingsPage,
        TranslocoTestingModule.forRoot({
          langs: { en: {} },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
        }),
      ],
      providers: [
        { provide: LibraryService, useValue: library },
        { provide: SettingsService, useValue: settings },
        { provide: AlertController, useValue: alerts },
      ],
    })
      .overrideComponent(SettingsPage, {
        remove: { imports: [ReadingPreferencesComponent] },
        add: { imports: [ReadingPreferencesStubComponent] },
      })
      .compileComponents();
    fixture = TestBed.createComponent(SettingsPage);
    fixture.detectChanges();
  }

  beforeEach(() => {
    vi.clearAllMocks();
    state.set({ phase: 'idle' });
    libraryFolder.set('content://tree/comics');
    settings.libraryFolderName.set('Comics');
    confirmRole = 'confirm';
  });

  const query = (testId: string): HTMLElement | null =>
    fixture.nativeElement.querySelector(`[data-testid="${testId}"]`);

  async function click(testId: string): Promise<void> {
    query(testId)!.click();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  it('rescans the library', async () => {
    await create();
    await click('rescan');
    expect(library.scan).toHaveBeenCalled();
  });

  it('shows the progress of a running scan and disables rescanning', async () => {
    await create();
    state.set({ phase: 'reading', current: 2, total: 4, name: 'Vol 2.cbz' });
    fixture.detectChanges();

    expect(query('scan-status')?.querySelector('ion-progress-bar')).not.toBeNull();
    expect(query('scan-status')?.textContent).toContain('Vol 2.cbz');
    expect((query('rescan') as { disabled?: boolean }).disabled).toBe(true);
  });

  it('shows the folder and, after confirming, switches to a new one and scans it', async () => {
    await create();
    expect(query('folder-name')?.textContent).toContain('Comics');

    await click('change-folder');

    expect(alerts.create).toHaveBeenCalled();
    expect(library.chooseFolder).toHaveBeenCalled();
    expect(library.scan).toHaveBeenCalled();
  });

  it('names a folder saved without a name after its URI', async () => {
    settings.libraryFolderName.set(null);
    libraryFolder.set('content://com.android.externalstorage.documents/tree/primary%3ADownload%2FMyComics');
    await create();
    expect(query('folder-name')?.textContent).toContain('MyComics');
  });

  it('keeps the current folder when the confirmation is cancelled', async () => {
    confirmRole = 'cancel';
    await create();

    await click('change-folder');

    expect(library.chooseFolder).not.toHaveBeenCalled();
    expect(library.scan).not.toHaveBeenCalled();
  });

  it('has no folder controls on iOS', async () => {
    await create(false);
    expect(query('change-folder')).toBeNull();
    expect(query('rescan')).not.toBeNull();
  });
});
