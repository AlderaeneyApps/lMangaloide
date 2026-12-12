import { inject } from '@angular/core';
import type { CanMatchFn } from '@angular/router';
import { Router } from '@angular/router';

import { SettingsService } from '../services/settings.service';

/** The app's pages open only once the first-run setup is done; until then, the setup. */
export const setupCompletedGuard: CanMatchFn = async () => {
  const settings = inject(SettingsService);
  const router = inject(Router);
  await settings.ready();
  return settings.onboardingCompleted() || router.parseUrl('/onboarding');
};

/** The setup is shown only until it is done. */
export const setupPendingGuard: CanMatchFn = async () => {
  const settings = inject(SettingsService);
  const router = inject(Router);
  await settings.ready();
  return !settings.onboardingCompleted() || router.parseUrl('/tabs/home');
};
