import { chromium } from 'playwright';

const baseUrl = process.env.CUSTOMS_STAGING_URL || 'https://customs-os-migration-staging.mohsen-darbandi.workers.dev';
const email = 'admin@darbandicommercial.ir';
const password = process.env.CUSTOMS_ADMIN_PASSWORD;

if (!password) {
  throw new Error('CUSTOMS_ADMIN_PASSWORD is unavailable; browser login verification is required to fail closed.');
}

const blockedProviderRequests = [];
const pageErrors = [];

const isLegacyProviderRequest = (value) => {
  const url = new URL(value);
  const host = url.hostname.toLowerCase();
  if (host === 'supabase.co' || host.endsWith('.supabase.co')) return true;
  return /^\/(?:auth\/v1|rest\/v1|storage\/v1|realtime\/v1|functions\/v1|graphql\/v1)(?:\/|$)/i.test(url.pathname);
};

const browser = await chromium.launch({ headless: true });
try {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
  });
  context.setDefaultTimeout(20_000);
  await context.route('**/*', async (route) => {
    const requestUrl = route.request().url();
    if (isLegacyProviderRequest(requestUrl)) {
      blockedProviderRequests.push({
        method: route.request().method(),
        pathname: new URL(requestUrl).pathname,
        host: new URL(requestUrl).hostname,
      });
      await route.abort('blockedbyclient');
      return;
    }
    await route.continue();
  });

  const page = await context.newPage();
  page.on('pageerror', (error) => pageErrors.push(error.name || 'PageError'));

  await page.goto(baseUrl + '/login', { waitUntil: 'domcontentloaded' });
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill(password);
  await page.locator('form button[type="submit"]').click();

  await page.waitForURL((url) => !url.pathname.replace(/\/$/, '').endsWith('/login'), {
    timeout: 30_000,
  });

  const session = await page.evaluate(async () => {
    const response = await fetch('/api/auth/session', {
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    return { status: response.status, payload: await response.json() };
  });
  if (
    session.status !== 200 ||
    session.payload?.authenticated !== true ||
    session.payload?.profile?.organization_id !== 'ad95fdf1-e0e2-439b-92b0-c20ab07cacdd'
  ) {
    throw new Error('Browser login completed without a valid restored D1 administrator session.');
  }

  const cases = await page.evaluate(async () => {
    const response = await fetch('/api/cases?limit=1&offset=0', {
      credentials: 'same-origin',
      cache: 'no-store',
    });
    const payload = await response.json();
    return { status: response.status, ok: payload?.ok === true, unauthorized: payload?.error === 'UNAUTHORIZED' };
  });
  if (cases.status !== 200 || !cases.ok || cases.unauthorized) {
    throw new Error('The authenticated browser could not read the D1 cases API.');
  }

  if (blockedProviderRequests.length > 0) {
    throw new Error('The login page attempted legacy provider requests; they were blocked: ' +
      JSON.stringify(blockedProviderRequests));
  }
  if (pageErrors.length > 0) {
    throw new Error('The login page raised browser runtime errors: ' + pageErrors.join(', '));
  }

  console.log(JSON.stringify({
    browserLogin: 'success',
    mobileViewport: '390x844',
    authenticatedSessionRestored: true,
    casesApi: 'success',
    legacyProviderRequests: 0,
    pageRuntimeErrors: 0,
    credentialValuesLogged: false,
    sessionCookieLogged: false,
  }, null, 2));
} finally {
  await browser.close();
}
