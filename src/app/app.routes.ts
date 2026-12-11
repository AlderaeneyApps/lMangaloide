import type { Routes } from '@angular/router';

import { setupCompletedGuard, setupPendingGuard } from './onboarding/onboarding.guards';

export const routes: Routes = [
  {
    path: 'onboarding',
    canMatch: [setupPendingGuard],
    loadComponent: () => import('./onboarding/onboarding.page').then((m) => m.OnboardingPage),
  },
  {
    path: 'reader/:id',
    canMatch: [setupCompletedGuard],
    loadComponent: () => import('./reader/reader.page').then((m) => m.ReaderPage),
  },
  {
    path: '',
    canMatch: [setupCompletedGuard],
    loadChildren: () => import('./tabs/tabs.routes').then((m) => m.routes),
  },
];
