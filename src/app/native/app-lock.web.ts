import { WebPlugin } from '@capacitor/core';

import type { AppLockPlugin } from './app-lock';

/** The browser has no biometrics for the app to use, so it can't be locked there. */
export class AppLockWeb extends WebPlugin implements AppLockPlugin {
  async checkBiometrics(): Promise<{ available: boolean }> {
    return { available: false };
  }

  async authenticate(): Promise<void> {
    throw this.unavailable('Locking the app is only available on iOS and Android.');
  }
}
