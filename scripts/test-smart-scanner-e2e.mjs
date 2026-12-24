import { spawn, execFileSync } from 'node:child_process';
import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fixtureDirectory = path.join(root, 'test-results', 'scanner-fixtures');
const resultDirectory = path.join(root, 'test-results', 'smart-scanner');
const baseURL = 'http://127.0.0.1:4180';
const scenarios = ['flat', 'tilted', 'partial', 'lowlight'];

await rm(resultDirectory, { recursive: true, force: true });
await mkdir(resultDirectory, { recursive: true });
execFileSync(process.execPath, [path.join(root, 'scripts/generate-scanner-camera-fixtures.mjs')], {
  cwd: root,
  stdio: 'inherit',
});

const server = spawn(process.execPath, [
  path.join(root, 'node_modules/vite/bin/vite.js'),
  '--host', '127.0.0.1',
  '--port', '4180',
  '--strictPort',
], { cwd: root, stdio: 'inherit' });

let browser = null;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitForServer() {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    if (server.exitCode !== null) throw new Error('Vite dev server exited before the scanner fixture became available.');
    try {
      const response = await fetch(baseURL + '/e2e/fixtures/smart-scanner.html');
      if (response.ok) return;
    } catch {}
    await sleep(1000);
  }
  throw new Error('Vite dev server did not become ready in 60 seconds.');
}

async function startScenario(name) {
  const videoPath = path.join(fixtureDirectory, name + '.y4m');
  browser = await chromium.launch({
    headless: true,
    args: [
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      '--autoplay-policy=no-user-gesture-required',
      '--disable-dev-shm-usage',
      '--use-file-for-fake-video-capture=' + videoPath,
    ],
  });
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
  });
  await context.grantPermissions(['camera'], { origin: baseURL });
  const page = await context.newPage();
  const runtimeErrors = [];
  page.on('pageerror', (error) => runtimeErrors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') runtimeErrors.push(message.text());
  });
  await page.goto(baseURL + '/e2e/fixtures/smart-scanner.html', {
    waitUntil: 'domcontentloaded',
    timeout: 45_000,
  });
  await page.getByRole('button', { name: 'افزودن فایل یا تصویر' }).click();
  await page.getByRole('menuitem', { name: 'اسکن سند' }).click();
  await page.locator('.pdf-doc-scanner').waitFor({ state: 'visible', timeout: 15_000 });
  await page.locator('[data-scan-state]').waitFor({ state: 'visible', timeout: 60_000 });
  // The status label mounts before getUserMedia metadata and the first video
  // frame. Wait for the actual preview, not merely for the scanner shell.
  await page.waitForFunction(() => {
    const video = document.querySelector('.pdf-doc-scanner video');
    return video instanceof HTMLVideoElement && !video.paused
      && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA
      && video.videoWidth > 0 && video.videoHeight > 0;
  }, undefined, { timeout: 20_000 });
  const fullScreenLayout = await page.evaluate(() => {
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const frame = document.querySelector('.pdf-doc-scanner .stage-frame');
    const video = document.querySelector('.pdf-doc-scanner video');
    const overlay = document.querySelector('.pdf-doc-scanner canvas.overlay');
    const rect = (element) => {
      const value = element.getBoundingClientRect();
      return { x: value.x, y: value.y, width: value.width, height: value.height };
    };
    return {
      viewport,
      frame: frame ? rect(frame) : null,
      video: video ? rect(video) : null,
      overlay: overlay ? rect(overlay) : null,
      fit: video ? getComputedStyle(video).objectFit : null,
    };
  });
  for (const key of ['frame', 'video', 'overlay']) {
    const rect = fullScreenLayout[key];
    if (!rect || Math.abs(rect.width - 390) > 2 || Math.abs(rect.height - 844) > 2) {
      throw new Error('Scanner ' + key + ' is not true full-screen on mobile: ' + JSON.stringify(fullScreenLayout));
    }
  }
  if (fullScreenLayout.fit !== 'cover') {
    throw new Error('Scanner camera is not using full-screen cover framing: ' + JSON.stringify(fullScreenLayout));
  }
  const liveFrame = await page.evaluate(() => {
    const video = document.querySelector('.pdf-doc-scanner video');
    if (!(video instanceof HTMLVideoElement)) return null;
    const canvas = document.createElement('canvas');
    canvas.width = 48;
    canvas.height = 48;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context || video.videoWidth < 2 || video.videoHeight < 2) return {
      readyState: video.readyState, width: video.videoWidth, height: video.videoHeight, mean: 0, max: 0,
    };
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    let sum = 0, max = 0;
    for (let index = 0; index < pixels.length; index += 4) {
      const luminance = (pixels[index] * 0.299) + (pixels[index + 1] * 0.587) + (pixels[index + 2] * 0.114);
      sum += luminance;
      max = Math.max(max, luminance);
    }
    return {
      readyState: video.readyState, width: video.videoWidth, height: video.videoHeight,
      paused: video.paused, mean: sum / (pixels.length / 4), max,
    };
  });
  if (!liveFrame || liveFrame.width < 2 || liveFrame.height < 2 || liveFrame.paused
    || liveFrame.mean < 8 || liveFrame.max < 35) {
    throw new Error('Camera element has no visible live video pixels for ' + name + ': ' + JSON.stringify(liveFrame));
  }
  await page.screenshot({ path: path.join(resultDirectory, name + '-camera-open-390x844.png'), fullPage: true });
  return { context, page, runtimeErrors };
}

async function waitForCaptured(page, count, scenario, runtimeErrors = []) {
  try {
    await page.waitForFunction((wanted) => {
      const feedback = document.querySelector('[data-scan-feedback]')?.textContent || '';
      const match = feedback.match(/صفحه\s+(\d+)\s+ثبت\s+شد/);
      return match && Number(match[1]) >= wanted;
    }, count, { timeout: 40_000 });
  } catch (reason) {
    const diagnostics = await page.evaluate(() => {
      const video = document.querySelector('.pdf-doc-scanner video');
      const status = document.querySelector('[data-scan-state]');
      const scanner = document.querySelector('.pdf-doc-scanner');
      const overlay = document.querySelector('.pdf-doc-scanner canvas.overlay');
      return {
        bodyText: (scanner?.innerText || document.body.innerText || '').slice(0, 1800),
        state: status?.getAttribute('data-scan-state') || null,
        mode: status?.getAttribute('data-scan-mode') || null,
        statusText: status?.textContent || null,
        video: video ? {
          readyState: video.readyState,
          width: video.videoWidth,
          height: video.videoHeight,
          paused: video.paused,
          currentTime: video.currentTime,
        } : null,
        overlay: overlay ? { width: overlay.width, height: overlay.height } : null,
        scannerPresent: Boolean(scanner),
        workerAssets: performance.getEntriesByType('resource')
          .map((entry) => entry.name)
          .filter((name) => /scanner|opencv|worker/i.test(name))
          .slice(-20),
      };
    });
    const diagnosticPath = path.join(resultDirectory, scenario + '-failure-390x844.png');
    await page.screenshot({ path: diagnosticPath, fullPage: true }).catch(() => undefined);
    throw new Error('Fake camera did not auto-capture ' + scenario + ': '
      + JSON.stringify({ diagnostics, runtimeErrors, screenshot: diagnosticPath, cause: String(reason) }));
  }
}

try {
  await waitForServer();

  {
    const { context, page, runtimeErrors } = await startScenario('flat');
    await waitForCaptured(page, 1, 'flat', runtimeErrors);
    await page.screenshot({ path: path.join(resultDirectory, 'flat-390x844.png'), fullPage: true });

    // Every captured page opens in a large viewer with zoom and persistent color controls.
    await page.getByRole('button', { name: 'بازکردن بزرگ آخرین صفحه' }).click();
    await page.getByRole('dialog', { name: 'نمایش بزرگ صفحه اسکن‌شده' }).waitFor({ state: 'visible' });
    await page.screenshot({ path: path.join(resultDirectory, 'flat-viewer-open-390x844.png'), fullPage: true });
    await page.getByRole('button', { name: 'بزرگ‌نمایی تصویر' }).click();
    const viewerZoom = await page.locator('.image-viewer').getAttribute('data-viewer-zoom');
    if (viewerZoom !== '1.5') throw new Error('Image viewer zoom did not increase: ' + viewerZoom);
    await page.getByRole('button', { name: 'ویرایش رنگ تصویر' }).click();
    const adjustmentPanel = page.locator('.viewer-adjustments');
    await adjustmentPanel.waitFor({ state: 'visible', timeout: 5_000 });
    await page.screenshot({ path: path.join(resultDirectory, 'flat-viewer-color-editor-390x844.png'), fullPage: true });
    const brightnessSlider = adjustmentPanel.getByRole('slider', { name: 'روشنایی تصویر' });
    await brightnessSlider.waitFor({ state: 'visible', timeout: 5_000 });
    await brightnessSlider.evaluate((element) => {
      const slider = element as HTMLInputElement;
      slider.value = '106';
      slider.dispatchEvent(new Event('input', { bubbles: true }));
      slider.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const applyColorButton = adjustmentPanel.locator('.viewer-adjust-actions button.primary');
    await applyColorButton.waitFor({ state: 'attached', timeout: 5_000 });
    await applyColorButton.scrollIntoViewIfNeeded();
    const applyColorLabel = await applyColorButton.textContent();
    if (!(applyColorLabel || '').includes('اعمال تغییرات رنگ')) {
      throw new Error('The image adjustment panel does not expose its apply action: ' + (applyColorLabel || 'empty'));
    }
    await applyColorButton.click({ timeout: 5_000 });
    await page.getByText('تنظیم رنگ روی نسخه اسکن اعمال شد؛ تصویر اصلی محفوظ است.').waitFor({ state: 'visible' });

    // Exercise AI-assisted region analysis and reversible text replacement from that viewer.
    await page.getByRole('button', { name: 'ویرایش با هوش مصنوعی' }).click();
    await page.getByRole('button', { name: 'انتخاب ناحیه با کادر' }).click();
    const aiFrame = page.locator('.ai-edit-frame');
    const aiFrameBox = await aiFrame.boundingBox();
    if (!aiFrameBox) throw new Error('AI region editor did not display the scanned page.');
    await page.mouse.move(aiFrameBox.x + aiFrameBox.width * 0.16, aiFrameBox.y + aiFrameBox.height * 0.18);
    await page.mouse.down();
    await page.mouse.move(aiFrameBox.x + aiFrameBox.width * 0.82, aiFrameBox.y + aiFrameBox.height * 0.52);
    await page.mouse.up();
    await page.getByRole('textbox', { name: 'درخواست از AI' }).fill('متن داخل کادر را بخوان و اگر نیاز به اصلاح دارد توضیح بده.');
    await page.route('**/api/ai', route => route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ answer: 'متن داخل ناحیه خوانده شد. متن جایگزین: نمونهٔ اصلاح‌شده', provider: 'cloudflare', model: 'fake-vision-model' }),
    }));
    await page.getByRole('button', { name: 'تحلیل تصویر با AI' }).click();
    await page.getByText('متن داخل ناحیه خوانده شد. متن جایگزین: نمونهٔ اصلاح‌شده').waitFor({ state: 'visible' });
    await page.getByRole('textbox', { name: 'متن جدید برای قرارگرفتن در کادر' }).fill('نمونهٔ اصلاح‌شده');
    await page.getByRole('button', { name: 'اعمال روی نسخه اسکن' }).click();
    await page.getByText('ویرایش روی نسخهٔ پردازش‌شده اعمال شد؛ تصویر اصلی اسکن دست‌نخورده باقی ماند.').waitFor({ state: 'visible' });
    await page.getByRole('button', { name: 'دستیار هوش مصنوعی' }).click();
    await page.getByRole('button', { name: 'بازگردانی' }).click();
    await page.unroute('**/api/ai');
    await page.getByRole('button', { name: 'صفحات اسکن‌شده' }).click();
    await page.getByText('صفحات اسکن‌شده · 1').waitFor({ state: 'visible' });
    await page.getByRole('button', { name: 'صفحات اسکن‌شده' }).click();
    // The static fake-camera fixture is the same page; switch to manual mode
    // before deliberately taking a second, explicit test capture.
    await page.getByRole('button', { name: 'حالت خودکار یا دستی' }).click();
    await page.getByRole('button', { name: 'گرفتن عکس سند' }).click();
    await waitForCaptured(page, 2, 'flat-second-page', runtimeErrors);
    await page.getByRole('button', { name: 'پایان و ساخت PDF' }).click();
    const result = page.locator('[data-scan-pdf-result]');
    await result.waitFor({ state: 'visible', timeout: 30_000 });
    const parsed = JSON.parse(await result.textContent());
    if (parsed.type !== 'application/pdf' || parsed.pages !== 2 || parsed.size <= 0 || parsed.size > 20 * 1024 * 1024) {
      throw new Error('Flat-camera scan did not produce the expected two-page bounded PDF: ' + JSON.stringify(parsed));
    }
    if (runtimeErrors.length) throw new Error('Flat-camera page runtime errors: ' + runtimeErrors.join(' | '));
    console.log('PASS flat: auto capture, two-page PDF, <=20MB, 390x844 screenshot');
    await context.close();
    await browser.close();
    browser = null;
  }

  for (const name of ['tilted', 'lowlight', 'background']) {
    const { context, page, runtimeErrors } = await startScenario(name);
    await waitForCaptured(page, 1, name, runtimeErrors);
    await page.getByRole('button', { name: 'پایان و ساخت PDF' }).click();
    const result = page.locator('[data-scan-pdf-result]');
    await result.waitFor({ state: 'visible', timeout: 30_000 });
    const parsed = JSON.parse(await result.textContent());
    if (parsed.type !== 'application/pdf' || parsed.pages !== 1 || parsed.size > 20 * 1024 * 1024) {
      throw new Error(name + ' scan did not produce a one-page bounded PDF: ' + JSON.stringify(parsed));
    }
    if (runtimeErrors.length) throw new Error(name + ' runtime errors: ' + runtimeErrors.join(' | '));
    console.log('PASS ' + name + ': auto-detected and exported a one-page PDF');
    await context.close();
    await browser.close();
    browser = null;
  }

  {
    const { context, page, runtimeErrors } = await startScenario('partial');
    await page.waitForFunction(() => {
      const state = document.querySelector('[data-scan-state]')?.getAttribute('data-scan-state');
      return state === 'partial' || state === 'search';
    }, undefined, { timeout: 20_000 });
    await sleep(1400);
    const feedback = await page.locator('[data-scan-feedback]').textContent().catch(() => '');
    if ((feedback || '').includes('ثبت شد')) throw new Error('Partially clipped page was auto-captured unexpectedly.');
    await page.getByRole('button', { name: 'حالت خودکار یا دستی' }).click();
    await page.waitForFunction(() => document.querySelector('[data-scan-mode]')?.getAttribute('data-scan-mode') === 'manual');
    await page.getByRole('button', { name: 'گرفتن عکس سند' }).click();
    await waitForCaptured(page, 1, 'partial-manual', runtimeErrors);
    await page.getByRole('button', { name: 'پایان و ساخت PDF' }).click();
    const result = page.locator('[data-scan-pdf-result]');
    await result.waitFor({ state: 'visible', timeout: 30_000 });
    const parsed = JSON.parse(await result.textContent());
    if (parsed.type !== 'application/pdf' || parsed.pages !== 1) {
      throw new Error('Manual recovery for the partially clipped page failed: ' + JSON.stringify(parsed));
    }
    if (runtimeErrors.length) throw new Error('Partial/manual runtime errors: ' + runtimeErrors.join(' | '));
    console.log('PASS partial: no unsafe auto-capture; manual mode recovered the scan');
    await context.close();
    await browser.close();
    browser = null;
  }

  console.log('All smart-scanner fake-camera scenarios passed.');
} finally {
  if (browser) await browser.close().catch(() => undefined);
  server.kill('SIGTERM');
}
