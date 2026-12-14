import { expect, test } from '@playwright/test';

test('completes setup once and reopens on the home tab', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('step-preferences')).toBeVisible();
  await page.getByTestId('next').click();
  await expect(page.getByTestId('step-scan')).toBeVisible();
  await expect(page.getByTestId('scan-empty')).toBeVisible();
  await page.getByTestId('next').click();
  await expect(page).toHaveURL(/\/tabs\/home$/);
  await page.goto('/');
  await expect(page).toHaveURL(/\/tabs\/home$/);
  await expect(page.locator('ion-tab-button')).toHaveCount(2);
});
