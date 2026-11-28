/**
 * Browser push subscriptions are unavailable until the Cloudflare notification API
 * and delivery worker are migrated. Never register a browser subscription locally.
 */
export const enablePush = async (): Promise<boolean> => false;
export const disablePush = async (): Promise<void> => undefined;
export const listPushDevices = async (): Promise<never[]> => [];
export const setNotificationPreferences = async (): Promise<void> => {
  throw new Error('تنظیمات اعلان تا انتقال سرویس به Cloudflare موقتاً غیرفعال است.');
};
export const testPush = async (): Promise<void> => {
  throw new Error('ارسال اعلان آزمایشی تا انتقال سرویس به Cloudflare موقتاً غیرفعال است.');
};
