import { webkit, devices } from 'playwright';

const baseUrl = (process.env.BASE_URL || '').replace(/\/$/, '');
const email = 'admin@darbandicommercial.ir';
const password = process.env.CUSTOMS_ADMIN_PASSWORD || '';

if (!baseUrl || !password) {
  throw new Error('BASE_URL and CUSTOMS_ADMIN_PASSWORD are required for the Staging mobile login smoke test.');
}

const browser = await webkit.launch({ headless: true });
try {
  const context = await browser.newContext({
    ...devices['iPhone 13 Pro Max'],
    locale: 'fa-IR',
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  await page.addInitScript(() => {
    const key = '__customsAuthNavigationDebug';
    const record = (event) => {
      try {
        const previous = JSON.parse(sessionStorage.getItem(key) || '[]');
        previous.push({ ...event, at: Date.now() });
        sessionStorage.setItem(key, JSON.stringify(previous).slice(-12000));
      } catch { /* diagnostic only */ }
    };
    for (const method of ['pushState', 'replaceState']) {
      const original = history[method].bind(history);
      history[method] = (...args) => {
        const target = args[2] == null ? location.href : new URL(String(args[2]), location.href).href;
        record({ type: method, from: location.pathname, to: new URL(target).pathname });
        return original(...args);
      };
    }
    addEventListener('popstate', () => record({ type: 'popstate', path: location.pathname }));
    addEventListener('submit', (event) => {
      const form = event.target;
      const detail = {
        type: 'submit',
        defaultPreventedAtCapture: event.defaultPrevented,
        action: form instanceof HTMLFormElement ? form.getAttribute('action') : null,
        method: form instanceof HTMLFormElement ? form.method : null,
      };
      queueMicrotask(() => record({ ...detail, defaultPreventedAfterDispatch: event.defaultPrevented }));
    }, true);
  });
  const blockedLegacyRequests = [];
  const nativeAuthRequests = [];
  const nativeAuthResponses = [];
  const authRequestEvents = [];
  const authRequestLifecycle = [];
  const navigationEvents = [];
  const navigationRequests = [];
  const pageErrors = [];
  const failedRequests = [];
  const consoleErrors = [];
  page.on('request', (request) => {
    if (!request.isNavigationRequest()) return;
    const url = new URL(request.url());
    navigationRequests.push({ path: url.pathname, method: request.method(), at: Date.now() });
  });
  page.on('framenavigated', (frame) => {
    if (frame !== page.mainFrame()) return;
    try {
      const url = new URL(frame.url());
      navigationEvents.push({ host: url.hostname, path: url.pathname });
    } catch {
      navigationEvents.push({ host: 'non-http', path: '' });
    }
  });
  page.on('pageerror', (error) => {
    pageErrors.push(error.name || 'PageError');
  });
  page.on('request', (request) => {
    const url = new URL(request.url());
    const host = url.hostname.toLowerCase();
    const legacyProviderHost = host === 'supabase.co' || host.endsWith('.supabase.co');
    const legacyProviderPath = /^\/(?:auth\/v1|rest\/v1|storage\/v1|realtime\/v1|functions\/v1|graphql\/v1)(?:\/|$)/i.test(url.pathname);
    if ((legacyProviderHost || legacyProviderPath) && new URL(page.url()).pathname === '/login') {
      blockedLegacyRequests.push({
        host: legacyProviderHost ? 'supabase.co' : 'same-origin',
        path: url.pathname,
      });
    }
    if (url.pathname.startsWith('/api/auth/')) {
      authRequestLifecycle.push({ phase: 'started', path: url.pathname, method: request.method(), at: Date.now() });
      authRequestEvents.push({ host: url.hostname, path: url.pathname, method: request.method() });
      if (url.origin === baseUrl) nativeAuthRequests.push(url.pathname);
    }
  });
  page.on('requestfinished', (request) => {
    const url = new URL(request.url());
    if (url.pathname.startsWith('/api/auth/')) {
      authRequestLifecycle.push({ phase: 'finished', path: url.pathname, method: request.method(), at: Date.now() });
    }
  });
  page.on('requestfailed', (request) => {
    const url = new URL(request.url());
    if (url.origin === baseUrl || url.hostname.endsWith('.workers.dev')) {
      failedRequests.push({ path: url.pathname, method: request.method(), error: request.failure()?.errorText || 'request_failed' });
    }
  });
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text().slice(0, 240));
  });
  page.on('response', async (response) => {
    const url = new URL(response.url());
    if (!url.pathname.startsWith('/api/auth/')) return;
    const event = {
      host: url.hostname,
      path: url.pathname,
      status: response.status(),
      setCookiePresent: Boolean(response.headers()['set-cookie']),
      authenticated: null,
      ok: null,
      error: null,
      passwordResetRequired: null,
      challengeShape: null,
    };
    nativeAuthResponses.push(event);
    try {
      const payload = await response.json();
      event.authenticated = typeof payload.authenticated === 'boolean' ? payload.authenticated : null;
      event.ok = typeof payload.ok === 'boolean' ? payload.ok : null;
      event.error = typeof payload.error === 'string' ? payload.error : null;
      event.passwordResetRequired = typeof payload.password_reset_required === 'boolean'
        ? payload.password_reset_required : null;
      if (url.pathname === '/api/auth/challenge') {
        event.challengeShape = {
          challengeIdValid: typeof payload.challenge_id === 'string' &&
            /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(payload.challenge_id),
          challengeValid: typeof payload.challenge === 'string' && /^[0-9a-f]{64}$/i.test(payload.challenge),
          saltValid: typeof payload.salt === 'string' && /^[0-9a-f]{64}$/i.test(payload.salt),
          iterations: Number.isInteger(payload.iterations) ? payload.iterations : null,
          bootstrapRequired: payload.bootstrap_required === true,
          bootstrapFlagPresent: typeof payload.bootstrap_required === 'boolean',
        };
      }
    } catch { /* retain status-only evidence when a response has no JSON body */ }
  });

  // Intercept only legacy provider destinations. Do not route-intercept
  // same-origin /api/auth requests: WebKit must deliver those requests directly
  // to the Worker so this smoke tests the real browser networking path.
  await context.route(/^https?:\/\/[^/]*\.supabase\.co\//i, async (route) => {
    await route.abort('blockedbyclient');
  });
  await context.route(
    /^https?:\/\/[^/]+\/(?:auth\/v1|rest\/v1|storage\/v1|realtime\/v1|functions\/v1|graphql\/v1)(?:\/|$)/i,
    async (route) => {
      await route.abort('blockedbyclient');
    },
  );

  const response = await page.goto(baseUrl + '/login', {
    waitUntil: 'domcontentloaded',
    timeout: 45_000,
  });
  if (!response?.ok()) {
    throw new Error('Mobile login page returned HTTP ' + (response?.status() ?? 'no response'));
  }

  await page.getByRole('heading', { name: 'ورود به سیستم' }).waitFor({ state: 'visible', timeout: 20_000 });
  const installOverlays = await page.locator('.pwa-ios-install-guide, .pwa-install-prompt').count();
  if (installOverlays > 0) {
    throw new Error('A PWA install overlay is covering the login page on mobile.');
  }
  const emailInput = page.locator('form input[type="email"]');
  const passwordInput = page.locator('form input[type="password"]');
  const submitButton = page.locator('form button[type="button"]');

  const layout = await page.evaluate(() => {
    const rect = (selector) => {
      const element = document.querySelector(selector);
      return element ? element.getBoundingClientRect().toJSON() : null;
    };
    return {
      viewportWidth: window.innerWidth,
      documentWidth: document.documentElement.scrollWidth,
      bodyWidth: document.body.scrollWidth,
      card: rect('.future-auth-card'),
      email: rect('form input[type="email"]'),
      password: rect('form input[type="password"]'),
      submit: rect('form button[type="button"]'),
    };
  });

  if (layout.documentWidth > layout.viewportWidth + 1 || layout.bodyWidth > layout.viewportWidth + 1) {
    throw new Error('Mobile login page has horizontal overflow: ' + JSON.stringify({
      viewportWidth: layout.viewportWidth,
      documentWidth: layout.documentWidth,
      bodyWidth: layout.bodyWidth,
    }));
  }
  if (!layout.card || layout.card.x < 0 || layout.card.right > layout.viewportWidth + 1) {
    throw new Error('Login card is clipped outside the iPhone viewport.');
  }
  if (!layout.email || !layout.password || !layout.submit || layout.submit.height < 44) {
    throw new Error('Email, password or touch-sized submit control is missing from the mobile login form.');
  }

  await emailInput.fill(email);
  await passwordInput.fill(password);
  const browserCrypto = await page.evaluate(async () => {
    if (!globalThis.crypto?.subtle) return { available: false, supported: false, errorName: 'SubtleCryptoUnavailable' };
    try {
      const material = await crypto.subtle.importKey(
        'raw',
        new TextEncoder().encode('customs-os-webkit-auth-diagnostic'),
        'PBKDF2',
        false,
        ['deriveBits'],
      );
      const started = performance.now();
      await crypto.subtle.deriveBits(
        { name: 'PBKDF2', hash: 'SHA-256', salt: new Uint8Array(32), iterations: 600_000 },
        material,
        256,
      );
      return { available: true, supported: true, durationMs: Math.round(performance.now() - started) };
    } catch (error) {
      return {
        available: true,
        supported: false,
        errorName: error instanceof Error ? error.name : 'CryptoError',
      };
    }
  });
  const formValidity = await page.evaluate(() => {
    const form = document.querySelector('form');
    const emailField = form?.querySelector('input[type="email"]');
    const passwordField = form?.querySelector('input[type="password"]');
    const submit = form?.querySelector('button[type="button"]');
    return {
      formValid: form?.checkValidity() ?? false,
      emailValid: emailField?.validity.valid ?? false,
      emailHasValue: Boolean(emailField?.value),
      passwordHasValue: Boolean(passwordField?.value),
      passwordLength: passwordField?.value.length ?? 0,
      submitDisabled: submit?.disabled ?? true,
    };
  });
  const challengeResponsePromise = page.waitForResponse(
    (response) => new URL(response.url()).pathname === '/api/auth/challenge',
    { timeout: 20_000 },
  );
  const loginResponsePromise = page.waitForResponse(
    (response) => new URL(response.url()).pathname === '/api/auth/login',
    { timeout: 35_000 },
  );
  await submitButton.click();

  const challengeResponse = await challengeResponsePromise;
  if (!challengeResponse.ok()) {
    const payload = await challengeResponse.json().catch(() => ({}));
    throw new Error('Native D1 challenge request failed: HTTP ' + challengeResponse.status() +
      ' ' + String(payload.error || 'unknown_error'));
  }
  const loginResponse = await loginResponsePromise;
  if (!loginResponse.ok()) {
    const payload = await loginResponse.json().catch(() => ({}));
    throw new Error('Native D1 login request failed: HTTP ' + loginResponse.status() +
      ' ' + String(payload.error || 'unknown_error'));
  }

  await page.waitForFunction(async () => {
    const response = await fetch('/api/auth/session', { cache: 'no-store', credentials: 'same-origin' });
    if (!response.ok) return false;
    const payload = await response.json();
    return payload.authenticated === true;
  }, null, { timeout: 15_000 });

  const browserNavigationDiagnostics = await page.evaluate(() => {
    try { return JSON.parse(sessionStorage.getItem('__customsAuthNavigationDebug') || '[]'); }
    catch { return []; }
  });
  const browserFormState = await page.evaluate(() => {
    const form = document.querySelector('form');
    const button = form?.querySelector('button[type="button"]');
    const alert = document.querySelector('[role="alert"]');
    return {
      path: window.location.pathname,
      submitDisabled: button?.disabled ?? null,
      submitLabel: button?.textContent?.trim().slice(0, 60) ?? null,
      alertText: alert?.textContent?.trim().slice(0, 180) ?? null,
      activeElement: document.activeElement?.tagName ?? null,
    };
  });

  const sessionState = await page.evaluate(async () => {
    const response = await fetch('/api/auth/session', {
      cache: 'no-store',
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
    });
    return { status: response.status, payload: await response.json() };
  });
  if (sessionState.status !== 200 || sessionState.payload?.authenticated !== true) {
    const visibleError = await page.locator('[role="alert"]').allTextContents().catch(() => []);
    const browserCookies = await context.cookies(baseUrl);
    throw new Error('The browser did not restore an authenticated D1 session after login: ' + JSON.stringify({
      host: new URL(page.url()).hostname,
      path: new URL(page.url()).pathname,
      sessionCookiePresent: browserCookies.some((cookie) => cookie.name === 'customs_os_session'),
      sessionHttpStatus: sessionState.status,
      sessionAuthenticated: sessionState.payload?.authenticated === true,
      sessionError: typeof sessionState.payload?.error === 'string' ? sessionState.payload.error : null,
      nativeAuthResponses,
      browserCrypto,
      authRequestEvents,
      authRequestLifecycle,
      browserFormState,
      navigationEvents,
      navigationRequests,
      browserNavigationDiagnostics,
      failedRequests,
      blockedLegacyRequestCount: blockedLegacyRequests.length,
      formValidity,
      visibleErrors: visibleError.map(value => value.slice(0, 180)),
      pageErrors,
      consoleErrors: consoleErrors.slice(-8),
    }));
  }

  const destination = new URL(page.url()).pathname;
  const passwordResetRequired = sessionState.payload.password_reset_required === true;
  if (passwordResetRequired) {
    if (destination !== '/settings/security') {
      throw new Error('A legacy short-password account was not redirected to Settings → Security.');
    }
    await page.getByRole('heading', { name: 'تغییر رمز عبور' }).waitFor({
      state: 'visible',
      timeout: 15_000,
    });
    const securityInputs = await page.locator(
      'input[autocomplete="current-password"], input[autocomplete="new-password"]',
    ).count();
    if (securityInputs < 3) {
      throw new Error('The mandatory password-upgrade form is incomplete on mobile.');
    }
  }

  const operationsStatus = await page.evaluate(async () => {
    const response = await fetch('/api/cases?limit=1&offset=0', {
      cache: 'no-store',
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
    });
    return response.status;
  });
  if (passwordResetRequired && operationsStatus !== 401) {
    throw new Error('Operational API access was not blocked while password upgrade is required.');
  }
  if (!passwordResetRequired && operationsStatus !== 200) {
    throw new Error('Operational D1 API access failed for the authenticated administrator.');
  }

  const logoutStatus = await page.evaluate(async () => {
    const response = await fetch('/api/auth/logout', {
      method: 'POST',
      cache: 'no-store',
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
    });
    return response.status;
  });
  if (logoutStatus !== 200) {
    throw new Error('Mobile login smoke test could not revoke its test session; HTTP ' + logoutStatus);
  }

  const loggedOut = await page.evaluate(async () => {
    const response = await fetch('/api/auth/session', { cache: 'no-store', credentials: 'same-origin' });
    if (!response.ok) return false;
    const payload = await response.json();
    return payload.authenticated === false;
  });
  if (!loggedOut) throw new Error('The mobile login smoke-test session remained active after logout.');
  if (blockedLegacyRequests.length > 0) {
    throw new Error('The mobile login UI attempted legacy Supabase traffic: ' +
      JSON.stringify(blockedLegacyRequests));
  }
  if (!nativeAuthRequests.includes('/api/auth/challenge') ||
      !nativeAuthRequests.includes('/api/auth/login') ||
      !nativeAuthRequests.includes('/api/auth/session')) {
    throw new Error('The browser did not complete the expected Cloudflare-native challenge/login/session flow.');
  }
  if (pageErrors.length > 0) throw new Error('Browser runtime errors: ' + pageErrors.join(' | '));

  console.log(JSON.stringify({
    ok: true,
    device: 'iPhone 13 Pro Max viewport',
    browserEngine: 'Playwright WebKit emulation',
    viewportWidth: layout.viewportWidth,
    horizontalOverflow: false,
    loginFormVisible: true,
    nativeD1Login: true,
    postLoginPath: destination,
    navigationRequests,
    passwordResetRequired,
    passwordResetGateVerified: !passwordResetRequired || destination === '/settings/security',
    operationsApiStatus: operationsStatus,
    logoutRevokedSession: true,
    nativeAuthRequests: [...new Set(nativeAuthRequests)].sort(),
    blockedLegacyRequests: blockedLegacyRequests.length,
    passwordOrCookieLogged: false,
  }));
  await context.close();
} finally {
  await browser.close();
}
