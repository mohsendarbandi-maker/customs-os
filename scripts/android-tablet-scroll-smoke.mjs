import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';

const themeCss = readFileSync(new URL('../src/styles/app-theme.css', import.meta.url), 'utf8');
const shellCss = readFileSync(new URL('../src/styles/app-shell-grid.css', import.meta.url), 'utf8');
const tabletUA = 'Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const browser = await chromium.launch({ headless: true });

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

  await page.setContent(`<!doctype html>
    <html lang="fa" dir="rtl" data-theme="light">
      <head><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
        <style>html,body{margin:0;padding:0;width:100%;height:100%;}</style>
        <style>${themeCss}</style>
        <style>${shellCss}</style>
      </head>
      <body>
        <div class="app-shell is-touch-layout">
          <header class="app-mobilebar native-app-header">هدر</header>
          <main class="app-main">
            <section class="app-content">
              <div class="overflow-x-auto" style="width:100%;height:52px;margin-bottom:12px">
                <div style="width:1800px;height:40px"></div>
              </div>
              <div style="height:1800px;min-height:1800px;width:100%"></div>
            </section>
          </main>
          <nav class="app-mobile-dock native-bottom-tabs" aria-label="پیمایش اصلی برنامه">
            <button type="button">خانه</button><button type="button">یادآورها</button>
            <button type="button">عملیات</button><button type="button">چت</button><button type="button">بیشتر</button>
          </nav>
        </div>
      </body>
    </html>`);

  const setup = await page.evaluate(() => {
    const shell = document.querySelector('.app-shell');
    const content = document.querySelector('.app-content');
    const header = document.querySelector('.app-mobilebar');
    const dock = document.querySelector('.app-mobile-dock');
    const horizontal = document.querySelector('.overflow-x-auto');
    if (!shell || !content || !header || !dock || !horizontal) throw new Error('Shell fixture is incomplete');
    const box = getComputedStyle(shell);
    const contentStyle = getComputedStyle(content);
    const horizontalStyle = getComputedStyle(horizontal);
    const dockStyle = getComputedStyle(dock);
    return {
      className: shell.className,
      display: box.display,
      height: Math.round(shell.getBoundingClientRect().height),
      gridRows: box.gridTemplateRows,
      contentOverflowY: contentStyle.overflowY,
      contentTouchAction: contentStyle.touchAction,
      contentClientHeight: content.clientHeight,
      contentScrollHeight: content.scrollHeight,
      horizontalOverflowX: horizontalStyle.overflowX,
      horizontalOverflowY: horizontalStyle.overflowY,
      horizontalTouchAction: horizontalStyle.touchAction,
      horizontalScrollWidth: horizontal.scrollWidth,
      horizontalClientWidth: horizontal.clientWidth,
      horizontalBoundsWidth: horizontal.getBoundingClientRect().width,
      horizontalChildWidth: horizontal.firstElementChild?.getBoundingClientRect().width ?? -1,
      contentBoundsWidth: content.getBoundingClientRect().width,
      viewportWidth: window.innerWidth,
      headerDisplay: getComputedStyle(header).display,
      dockDisplay: dockStyle.display,
      dockPosition: dockStyle.position,
      dockGridRow: dockStyle.gridRow,
    };
  });

  assert.match(setup.className, /is-touch-layout/, label + ': touch layout class is required');
  assert.equal(setup.display, 'grid', label + ': shell must be grid');
  assert.equal(setup.height, height, label + ': shell must match viewport height');
  assert.equal(setup.contentOverflowY, 'auto', label + ': app-content must own vertical scroll');
  assert.equal(setup.contentTouchAction, 'pan-x pan-y', label + ': content must allow vertical and horizontal pan');
  assert.ok(setup.contentScrollHeight > setup.contentClientHeight, label + ': content fixture must overflow');
  assert.equal(setup.horizontalOverflowX, 'auto', label + ': wide table must scroll horizontally');
  assert.equal(setup.horizontalOverflowY, 'hidden', label + ': table wrapper must not steal vertical scrolling');
  assert.equal(setup.horizontalTouchAction, 'pan-x pan-y', label + ': table must allow both pan axes');
  assert.ok(setup.horizontalScrollWidth > setup.horizontalClientWidth, label + ': table fixture must overflow horizontally ' + JSON.stringify(setup));
  assert.notEqual(setup.headerDisplay, 'none', label + ': header must remain visible');
  assert.notEqual(setup.dockDisplay, 'none', label + ': dock must remain visible');
  assert.equal(setup.dockPosition, 'relative', label + ': dock must stay inside the grid');
  assert.equal(setup.dockGridRow, '3', label + ': dock must occupy the third row');

  const cdp = await context.newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: Math.round(width / 2), y: Math.round(height * 0.78) }],
  });
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchMove',
    touchPoints: [{ x: Math.round(width / 2), y: Math.round(height * 0.28) }],
  });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(120);
  const scrollTop = await page.locator('.app-content').evaluate(element => element.scrollTop);
  assert.ok(scrollTop > 0, label + ': simulated touch drag must scroll the content');

  assert.equal(errors.length, 0, label + ': ' + errors.join(' | '));
  await context.close();
  return { label, width, height, standalone, scrollTop, ...setup };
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
  process.stdout.write('Android tablet touch-scroll smoke passed: ' + JSON.stringify(results) + '\n');
} finally {
  await browser.close();
}
