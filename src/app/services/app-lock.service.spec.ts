import { TestBed } from '@angular/core/testing';
import { Preferences } from '@capacitor/preferences';
import { TranslocoTestingModule } from '@jsverse/transloco';

import { APP_LOCK } from '../native/app-lock';

import { AppLockService } from './app-lock.service';
import { DatabaseService } from './database.service';

describe('AppLockService', () => {
  let service: AppLockService;
  let listeners: Record<string, () => void>;
  const db = {
    lock: vi.fn(async () => undefined),
    unlock: vi.fn(async () => undefined),
    init: vi.fn(async () => undefined),
  };
  const plugin = {
    checkBiometrics: vi.fn(async () => ({ available: true })),
    authenticate: vi.fn(async () => undefined),
    addListener: vi.fn(async (event: string, listener: () => void) => {
      listeners[event] = listener;
    }),
  };
  const failure = (code: string) => Object.assign(new Error(code), { code });
  const settle = () => new Promise((resolve) => setTimeout(resolve));

  async function start(enabled: boolean): Promise<void> {
    if (enabled) {
      await Preferences.set({ key: 'biometric_lock', value: '1' });
    }
    await service.init();
  }

  beforeEach(async () => {
    vi.clearAllMocks();
    listeners = {};
    await Preferences.clear();
    TestBed.configureTestingModule({
      imports: [
        TranslocoTestingModule.forRoot({
          langs: { en: { lock: { reason: 'Unlock' } } },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
          preloadLangs: true,
        }),
      ],
      providers: [
        { provide: APP_LOCK, useValue: plugin },
        { provide: DatabaseService, useValue: db },
      ],
    });
    service = TestBed.inject(AppLockService);
  });

  it('never locks while it is off', async () => {
    await start(false);
    listeners['leave']();
    expect(service.locked()).toBe(false);
    expect(db.lock).not.toHaveBeenCalled();
  });

  it('starts locked, and opens the database only after authenticating', async () => {
    await start(true);
    expect(service.locked()).toBe(true);
    expect(db.lock).toHaveBeenCalled();

    plugin.authenticate.mockRejectedValueOnce(failure('FAILED'));
    await service.unlock();
    expect(service.locked()).toBe(true);
    expect(db.unlock).not.toHaveBeenCalled();

    await service.unlock();
    expect(plugin.authenticate).toHaveBeenCalledWith({ reason: 'Unlock' });
    expect(db.unlock).toHaveBeenCalled();
    expect(service.locked()).toBe(false);
  });

  it('locks when the app is left and asks once on the way back', async () => {
    await start(true);
    await service.unlock();
    db.lock.mockClear();
    plugin.authenticate.mockClear();

    listeners['leave']();
    expect(service.locked()).toBe(true);
    expect(db.lock).toHaveBeenCalled();

    // Closing the prompt brings the app to the front again, which must not ask again.
    plugin.authenticate.mockRejectedValueOnce(failure('FAILED'));
    listeners['return']();
    await settle();
    listeners['return']();
    await settle();
    expect(plugin.authenticate).toHaveBeenCalledTimes(1);
    expect(service.locked()).toBe(true);
  });

  it('does not take the prompt itself for leaving the app', async () => {
    await start(false);
    plugin.authenticate.mockImplementationOnce(async () => {
      listeners['leave']();
      listeners['return']();
    });
    expect(await service.enable()).toBe('enabled');
    expect(service.locked()).toBe(false);
    expect((await Preferences.get({ key: 'biometric_lock' })).value).toBe('1');
  });

  it('stays locked if the app is left while the database opens', async () => {
    await start(true);
    db.init.mockImplementationOnce(async () => listeners['leave']() as undefined);
    await service.unlock();
    expect(service.locked()).toBe(true);
    expect(db.lock).toHaveBeenCalledTimes(2);
  });

  it('opens if the device no longer has a screen lock', async () => {
    await start(true);
    plugin.authenticate.mockRejectedValueOnce(failure('NOT_SECURED'));
    await service.unlock();
    expect(service.locked()).toBe(false);
  });

  it('is not turned on without biometrics or if the user backs out', async () => {
    await start(false);
    plugin.checkBiometrics.mockResolvedValueOnce({ available: false });
    expect(await service.enable()).toBe('unavailable');
    plugin.authenticate.mockRejectedValueOnce(failure('FAILED'));
    expect(await service.enable()).toBe('cancelled');
    expect(service.enabled()).toBe(false);
  });
});
