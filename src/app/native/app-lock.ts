import { InjectionToken } from '@angular/core';
import type { PluginListenerHandle } from '@capacitor/core';
import { registerPlugin } from '@capacitor/core';

/**
 * Native code for locking the app, kept in the app projects themselves
 * (AppLockPlugin.swift and AppLockPlugin.java).
 */
export interface AppLockPlugin {
  /** Whether the device has a fingerprint or face enrolled that the app may use. */
  checkBiometrics(): Promise<{ available: boolean }>;
  /**
   * Asks for a fingerprint or face, or the device's PIN or passcode instead.
   * Rejects with code `NOT_SECURED` if the device has no screen lock at all, or
   * `FAILED` if the user backs out or isn't recognised.
   */
  authenticate(options: { reason: string }): Promise<void>;
  /** The app is being left: the app switcher, another app, the lock screen… The prompt itself also causes it. */
  addListener(event: 'leave', listener: () => void): Promise<PluginListenerHandle>;
  /** The app is in front again. */
  addListener(event: 'return', listener: () => void): Promise<PluginListenerHandle>;
}

export const AppLock = registerPlugin<AppLockPlugin>('AppLock', {
  web: () => import('./app-lock.web').then((m) => new m.AppLockWeb()),
});

/** The plugin, injected so tests can replace it. */
export const APP_LOCK = new InjectionToken<AppLockPlugin>('AppLock', {
  providedIn: 'root',
  factory: () => AppLock,
});
