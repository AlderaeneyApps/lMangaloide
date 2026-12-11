import type { Routes } from '@angular/router';

import { setupCompletedGuard, setupPendingGuard } from './onboarding/onboarding.guards';

export const routes: Routes = [
  {
    path: 'onboarding',
    canMatch: [setupPendingGuard],
    loadComponent: () => import('./onboarding/onboarding.page').then((m) => m.OnboardingPage),
  },
  {
    path: '',
    canMatch: [setupCompletedGuard],
    loadChildren: () => import('./tabs/tabs.routes').then((m) => m.routes),
  },
];
