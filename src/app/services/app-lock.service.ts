import { Injectable, inject, signal } from '@angular/core';
import { Preferences } from '@capacitor/preferences';
import { TranslocoService } from '@jsverse/transloco';
import { firstValueFrom } from 'rxjs';

import { APP_LOCK } from '../native/app-lock';

import { DatabaseService } from './database.service';

/** Kept outside the database, which can't be read until the app is unlocked. */
const ENABLED_KEY = 'biometric_lock';

/** What came of turning the lock on. */
export type EnableResult = 'enabled' | 'cancelled' | 'unavailable';

/**
 * Locks the app behind the device's biometrics, when the user turns it on:
 * when it opens, and again each time it is left. While locked the database is
 * closed, and it is only opened (decrypted) after the user is recognised.
 */
@Injectable({ providedIn: 'root' })
export class AppLockService {
  private readonly plugin = inject(APP_LOCK);
  private readonly db = inject(DatabaseService);
  private readonly transloco = inject(TranslocoService);
  private readonly _enabled = signal(false);
  private readonly _locked = signal(false);
  /** The prompt is up. It takes the app out of the front itself, which isn't the user leaving. */
  private authenticating = false;
  /** Ask by itself on the next return: once each time the app is left, so backing out of the prompt doesn't loop. */
  private askOnReturn = false;
  /** Counts the times the app was left, to notice one while it is being unlocked. */
  private departures = 0;

  /** Whether the user turned the lock on. */
  readonly enabled = this._enabled.asReadonly();
  /** Whether the app is locked now. */
  readonly locked = this._locked.asReadonly();

  /** Reads the preference and, if the lock is on, starts locked. Call before anything uses the database. */
  async init(): Promise<void> {
    try {
      this._enabled.set((await Preferences.get({ key: ENABLED_KEY })).value === '1');
    } catch (error) {
      console.error('Could not read whether the app is locked', error);
      this._enabled.set(true);
    }
    if (this._enabled()) {
      this.lock();
    }
    await this.plugin.addListener('leave', () => this.onLeave());
    await this.plugin.addListener('return', () => this.onReturn());
  }

  /** Asks the user to authenticate and, if they do, opens the database and the app. */
  async unlock(): Promise<void> {
    if (!this._locked() || this.authenticating) {
      return;
    }
    this.askOnReturn = false;
    const departures = this.departures;
    if (!(await this.authenticate())) {
      return;
    }
    await this.db.unlock();
    // If it can't be opened, the app shows its own errors, as without the lock.
    await this.db.init().catch((error: unknown) => console.error('Could not open the database', error));
    if (departures !== this.departures) {
      // Left again meanwhile: stay locked.
      this.closeDatabase();
      return;
    }
    this._locked.set(false);
  }

  /** Turns the lock on, once the user has shown that they can unlock it. */
  async enable(): Promise<EnableResult> {
    if (!(await this.plugin.checkBiometrics()).available) {
      return 'unavailable';
    }
    if (this.authenticating || !(await this.authenticate())) {
      return 'cancelled';
    }
    await Preferences.set({ key: ENABLED_KEY, value: '1' });
    this._enabled.set(true);
    return 'enabled';
  }

  async disable(): Promise<void> {
    await Preferences.remove({ key: ENABLED_KEY });
    this._enabled.set(false);
  }

  private onLeave(): void {
    if (this._enabled() && !this.authenticating) {
      this.departures++;
      this.askOnReturn = true;
      this.lock();
    }
  }

  private onReturn(): void {
    if (this.askOnReturn) {
      void this.unlock();
    }
  }

  private lock(): void {
    if (!this._locked()) {
      this._locked.set(true);
      this.closeDatabase();
    }
  }

  private closeDatabase(): void {
    this.db.lock().catch((error: unknown) => console.error('Could not close the database', error));
  }

  private async authenticate(): Promise<boolean> {
    this.authenticating = true;
    try {
      const reason = await firstValueFrom(this.transloco.selectTranslate<string>('lock.reason'));
      await this.plugin.authenticate({ reason });
      return true;
    } catch (error) {
      // Removing the device's screen lock takes its PIN, so whoever did it could have
      // unlocked the app too. Without this the library could never be opened again.
      return (error as { code?: string } | null)?.code === 'NOT_SECURED';
    } finally {
      this.authenticating = false;
    }
  }
}
