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

test('applies OLED black, remembers it and returns to the system theme', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  const select = page.getByTestId('theme-select');
  await select.click();
  await page.locator('ion-popover').getByText('OLED black').click();
  const root = page.locator('html');
  await expect(root).toHaveClass(/theme-oled/);
  await page.getByTestId('next').click();
  await expect(page.getByTestId('scan-empty')).toBeVisible();
  await page.getByTestId('next').click();
  await page.locator('ion-tab-button[tab="settings"]').click();
  await expect(select).toHaveJSProperty('value', 'oled');
  await expect(page.locator('app-settings ion-content').locator('#background-content')).toHaveCSS(
    'background-color',
    'rgb(0, 0, 0)',
  );
  await expect(page.locator('ion-tab-bar')).toHaveCSS('background-color', 'rgb(28, 28, 30)');
  await page.reload();
  await expect(select).toHaveJSProperty('value', 'oled');
  await expect(root).toHaveClass(/theme-oled/);
  await select.click();
  await page.locator('ion-popover').getByText('System').click();
  await expect(root).not.toHaveClass(/theme-oled|ion-palette-dark/);
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(root).toHaveClass(/ion-palette-dark/);
});
