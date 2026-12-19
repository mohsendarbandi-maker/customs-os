import { test, expect, devices } from '@playwright/test';

const baseURL = process.env.CUSTOMS_OS_TEST_URL || 'http://127.0.0.1:4173';
const shipmentId = process.env.CUSTOMS_OS_TEST_SHIPMENT_ID || 'jalali-calendar-regression';

test.use({
  ...devices['iPhone 13'],
  viewport: { width: 390, height: 844 },
  baseURL,
  storageState: process.env.CUSTOMS_OS_PLAYWRIGHT_STORAGE_STATE || undefined,
});

test('Jalali weekday and day grids stay seven columns on WebKit touch layout', async ({ page, browserName }) => {
  test.skip(browserName !== 'webkit', 'This regression specifically targets WebKit/iOS layout.');
  await page.goto(`/operations?tab=pre-declaration&shipmentId=${encodeURIComponent(shipmentId)}`);
  const pickerButton = page.getByRole('button', { name: 'انتخاب تاریخ ثبت سفارش از تقویم شمسی' });
  await expect(pickerButton).toBeVisible({ timeout: 20_000 });
  await pickerButton.click();

  const grids = page.locator('.app-shell.is-touch-layout .jalali-cal-grid');
  await expect(grids).toHaveCount(2);
  for (const grid of await grids.all()) {
    await expect.poll(async () => grid.evaluate((el) => getComputedStyle(el).display)).toBe('grid');
    await expect.poll(async () => grid.evaluate((el) =>
      getComputedStyle(el).gridTemplateColumns.trim().split(/\\s+/).length
    )).toBe(7);
  }
});
