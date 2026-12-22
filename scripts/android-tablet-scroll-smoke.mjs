import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const browser = await chromium.launch({ headless: true });
const tabletUA = 'Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

async function runCase({ label, width, height, standalone }) {
  const context = await browser.newContext({
    viewport: { width, height },
    screen: { width, height },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
    userAgent: tabletUA,
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  if (standalone) {
    await page.addInitScript(() => {
      const nativeMatchMedia = window.matchMedia.bind(window);
      window.matchMedia = query => query.includes('display-mode: standalone')
        ? ({ matches: true, media: query, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent() { return false; } })
        : nativeMatchMedia(query);
    });
  }
  await page.goto('http://127.0.0.1:4173/reminders/login?__android_tablet_scroll_smoke=1', {
    waitUntil: 'domcontentloaded',
    timeout: 45000,
  });
  await page.waitForSelector('.app-shell', { timeout: 20000 });
  await page.waitForSelector('.app-mobilebar.native-app-header', { timeout: 20000 });
  await page.waitForSelector('.app-mobile-dock.native-bottom-tabs', { timeout: 20000 });

  const setup = await page.evaluate(() => {
    const shell = document.querySelector('.app-shell');
    const content = shell?.querySelector('.app-content');
    const header = shell?.querySelector('.app-mobilebar');
    const dock = shell?.querySelector('.app-mobile-dock');
    if (!shell || !content || !header || !dock) throw new Error('Shared AppShell scroll elements are missing');
    const horizontal = document.createElement('div');
    horizontal.className = 'overflow-x-auto';
    horizontal.style.cssText = 'width:100%;height:44px;margin-bottom:12px';
    const wideTable = document.createElement('div');
    wideTable.style.cssText = 'width:1100px;height:40px';
    horizontal.append(wideTable);
    content.append(horizontal);
    const filler = document.createElement('div');
    filler.dataset.tabletScrollFixture = 'true';
    filler.style.cssText = 'height:1800px;min-height:1800px;width:100%;pointer-events:none';
    content.append(filler);
    const shellStyle = getComputedStyle(shell);
    const contentStyle = getComputedStyle(content);
    const horizontalStyle = getComputedStyle(horizontal);
    const headerStyle = getComputedStyle(header);
    const dockStyle = getComputedStyle(dock);
    return {
      className: shell.className,
      shellDisplay: shellStyle.display,
      shellHeight: Math.round(shell.getBoundingClientRect().height),
      contentOverflowY: contentStyle.overflowY,
      contentTouchAction: contentStyle.touchAction,
      contentClientHeight: content.clientHeight,
      contentScrollHeight: content.scrollHeight,
      horizontalOverflowX: horizontalStyle.overflowX,
      horizontalOverflowY: horizontalStyle.overflowY,
      horizontalTouchAction: horizontalStyle.touchAction,
      horizontalScrollWidth: horizontal.scrollWidth,
      horizontalClientWidth: horizontal.clientWidth,
      headerDisplay: headerStyle.display,
      dockDisplay: dockStyle.display,
      dockPosition: dockStyle.position,
      dockGridRow: dockStyle.gridRow,
      gridTemplateRows: shellStyle.gridTemplateRows,
    };
  });

  assert.match(setup.className, /is-touch-layout/, label + ': expected touch shell');
  assert.equal(setup.shellDisplay, 'grid', label + ': shell must be grid');
  assert.equal(setup.shellHeight, height, label + ': shell must match viewport height');
  assert.equal(setup.contentOverflowY, 'auto', label + ': app-content must own vertical scroll');
  assert.equal(setup.contentTouchAction, 'pan-x pan-y', label + ': vertical and horizontal touch gestures must be allowed');
  assert.ok(setup.contentScrollHeight > setup.contentClientHeight, label + ': fixture must overflow vertically');
  assert.equal(setup.horizontalOverflowX, 'auto', label + ': wide table wrapper must scroll horizontally');
  assert.equal(setup.horizontalOverflowY, 'hidden', label + ': horizontal wrapper must not steal vertical scrolling');
  assert.equal(setup.horizontalTouchAction, 'pan-x pan-y', label + ': horizontal and vertical pan must coexist');
  assert.ok(setup.horizontalScrollWidth > setup.horizontalClientWidth, label + ': table fixture must overflow horizontally');
  assert.notEqual(setup.headerDisplay, 'none', label + ': shared header must remain visible');
  assert.notEqual(setup.dockDisplay, 'none', label + ': bottom tabs must remain visible');
  assert.equal(setup.dockPosition, 'relative', label + ': bottom tabs must stay in the grid, not overlay content');

  const cdp = await context.newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: Math.round(width / 2), y: Math.round(height * 0.78) }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: Math.round(width / 2), y: Math.round(height * 0.28) }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(150);
  const scrollTop = await page.locator('.app-content').evaluate(el => el.scrollTop);
  assert.ok(scrollTop > 0, label + ': touch drag must scroll app-content');

  assert.equal(errors.length, 0, label + ': ' + errors.join(' | '));
  await context.close();
  return { label, width, height, scrollTop, ...setup };
}

try {
  const results = [];
  for (const standalone of [false, true]) {
    for (const size of [{ width: 800, height: 1280 }, { width: 1280, height: 800 }]) {
      results.push(await runCase({
        label: (standalone ? 'Android PWA' : 'Android browser') + ' ' + size.width + 'x' + size.height,
        ...size,
        standalone,
      }));
    }
  }
  console.log('Android tablet touch-scroll smoke passed:', JSON.stringify(results));
} finally {
  await browser.close();
}
