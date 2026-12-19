import { test, expect } from '@playwright/test';

const baseURL = process.env.CUSTOMS_OS_TEST_URL || 'http://127.0.0.1:4173';
const shipmentId = process.env.CUSTOMS_OS_TEST_SHIPMENT_ID || 'jalali-calendar-regression';

test('both stage-two Jalali date pickers retain seven-column grids on WebKit touch layout', async ({ page, browserName }) => {
  test.skip(browserName !== 'webkit', 'This regression specifically targets WebKit/iOS layout.');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/operations?tab=pre-declaration&shipmentId=${encodeURIComponent(shipmentId)}`);

  for (const label of ['تاریخ ثبت سفارش', 'تاریخ قبض انبار']) {
    const trigger = page.getByRole('button', { name: `انتخاب ${label} از تقویم شمسی` });
    await expect(trigger).toBeVisible({ timeout: 20_000 });
    await trigger.click();

    const dialog = page.getByRole('dialog', { name: `تقویم شمسی ${label}` });
    await expect(dialog).toBeVisible();
    const grids = dialog.locator('.jalali-cal-grid');
    await expect(grids).toHaveCount(2);
    for (const grid of await grids.all()) {
      await expect.poll(async () => grid.evaluate((el) => getComputedStyle(el).display)).toBe('grid');
      await expect.poll(async () => grid.evaluate((el) =>
        getComputedStyle(el).gridTemplateColumns.trim().split(/\\s+/).length
      )).toBe(7);
    }
    await trigger.click();
  }
});
