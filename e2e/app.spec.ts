import { expect, test } from '@playwright/test';

test('opens on the home tab', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/tabs\/home$/);
  await expect(page.locator('ion-tab-button')).toHaveCount(2);
});
