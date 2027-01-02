// Run from the repository root. No installation in either project.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const { chromium } = createRequire(import.meta.url)(resolve(process.env.PLAYWRIGHT_PATH || '../VisualAi/node_modules/playwright'));
const output = resolve(process.argv[2] || 'dist/inspection');
mkdirSync(output, { recursive: true });
const secret = randomBytes(32).toString('hex');
const backend = spawn('backend/.venv/Scripts/python.exe', ['backend/scripts/asset_preview.py'], {
  windowsHide: true, stdio: ['pipe', 'pipe', 'inherit']
});
const stopped = new Promise(resolve => backend.once('close', resolve));
backend.stdin.write(secret + '\n');
let vite, browser;
try {
  const port = await new Promise((accept, reject) => {
    backend.once('exit', () => reject(Error('Preview failed')));
    createInterface({ input: backend.stdout }).on('line', line => {
      if (/^PORT=\d+$/.test(line)) accept(Number(line.slice(5)));
    });
  });
  process.env.VISUALIQ_API_TARGET = 'http://127.0.0.1:' + port;
  vite = await createServer({ envDir: false, server: { host: '127.0.0.1', port: 5173, open: false } });
  await vite.listen();
  const url = vite.resolvedUrls.local[0] + 'assets';
  browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
  const errors = [];
  for (const role of ['admin', 'plant-admin', 'technician', 'approver']) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.setDefaultTimeout(60000);
    page.on('pageerror', e => { errors.push(e.message); console.log(e.message.slice(0, 250)); });
    let signingIn = true;
    page.on('response', r => {
      const path = new URL(r.url()).pathname;
      if (signingIn && r.status() === 401 && ['/api/v1/assets', '/api/v1/auth/me'].includes(path)) return;
      if (r.status() >= 400) errors.push([r.status(), r.url()]);
    });
    page.on('console', msg => {
      if (msg.location().url.endsWith('/favicon.ico')) return; // Existing shell has no favicon.
      if (msg.type() === 'error' && !msg.text().includes('401')) { errors.push(msg.text()); console.log(msg.location().url, msg.text().slice(0, 200)); }
    });
    await page.goto(url);
    await page.getByLabel('Email').fill(role + '@example.com');
    await page.getByLabel('Password').fill(secret);
    const button = name => page.getByRole('button', { name, exact: true });
    signingIn = false;
    await button('Sign in').click();
    const asset = tag => page.locator('main').getByRole('link').filter({ hasText: tag });
    await asset('NIS-01').waitFor().catch(async error => { console.log((await page.locator('main').innerText()).slice(-400)); throw error; });
    const canvas = page.locator('canvas');
    async function capture(name, model = true) {
      if (model) await page.waitForFunction(() => Number(document.querySelector('canvas')?.dataset.calls) > 0);
      await page.mouse.move(4, 4);
      if (model) await page.evaluate(async () => {
        for (let i = 0; i < 6; i++) await new Promise(requestAnimationFrame);
      });
      const calls = model ? Number(await canvas.getAttribute('data-calls')) : null;
      const peak = model ? Number(await canvas.getAttribute('data-peak')) : null;
      console.log(name, calls, peak);
      if (model) assert(peak <= 95);
      await page.screenshot({ path: resolve(output, name + '.png'), fullPage: true });
      if (model) assert(calls > 0 && calls <= 95);
      const [width, viewport] = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
      if (width > viewport) errors.push(`${name} overflow: ${width}px at ${viewport}px`);
    }
    if (role === 'admin') {
      // Exercise the real cookie, adapter and Vite upgrade path on the disposable backend.
      const delivered = await page.evaluate(async () => {
        const { subscribeLiveEvents } = await import('/src/api/liveEvents.ts');
        const assets = await (await fetch('/api/v1/assets')).json();
        const id = assets.items.find(a => a.tag === 'NIS-01').id;
        return new Promise((accept, reject) => {
          const stop = subscribeLiveEvents(event => {
            if (event.type === 'telemetry_point' && event.payload.asset_id === id) finish(true);
          });
          function finish(ok) {
            clearInterval(timer);
            clearTimeout(limit);
            stop();
            if (ok) accept(true);
            else reject(Error('No telemetry through Vite'));
          }
          const limit = setTimeout(() => finish(false), 10000);
          const timer = setInterval(async () => {
            const result = await fetch('/api/v1/telemetry/assets/' + id + '/step', { method: 'POST' });
            if (!result.ok) finish(false);
          }, 500);
        });
      });
      assert.equal(delivered, true);
      console.log('PASS Vite live adapter');
      await capture('list', false);
      await page.getByLabel('Search assets').fill('NIS-2025-055');
      await asset('MACHINE2034').waitFor({ state: 'hidden' });
      await asset('NIS-01').waitFor();
      await button('Clear filters').click();
      await asset('MACHINE2034').waitFor();
    }
    await asset('NIS-01').click();
    await button('Impeller').waitFor();
    if (role === 'admin') {
      await capture('assembled');
      const box = await canvas.boundingBox();
      await page.mouse.click(box.x + box.width * .5, box.y + box.height * .5);
      await page.getByRole('button', { pressed: true }).first().waitFor();
      await capture('picked');
      const hit = page.getByRole('region', { name: 'Component hierarchy' }).getByRole('button', { pressed: true });
      assert.equal(await hit.count(), 1);
      await page.mouse.move(box.x + box.width * .45, box.y + box.height * .5);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width * .68, box.y + box.height * .47, { steps: 6 });
      await page.mouse.up();
      await page.mouse.wheel(0, -100);
      await capture('orbit');
      await button('Reset view').click();
      await page.getByRole('slider').press('End');
      await capture('exploded');
    }
    const response = page.waitForResponse(r => r.url().endsWith('/components/impeller'));
    await button('Impeller').press('Enter');
    assert.equal((await response).status(), 200);
    console.log(role, 'authenticated component OK');
    if (role === 'admin') {
      await capture('impeller');
      await button('Isolate').click();
      await capture('impeller-close');
      await button('Hide').click();
      await button('Show all').click();
      await button('Reset view').click();
      await button('Bearings').click();
      await page.getByText('Copilot context').click();
      await capture('bearings');
      await button('Bearings').press('Space');
      await button('Isolate').waitFor();
      await button('Reset view').click();
      for (const name of ['Rules', 'Documents', 'Details']) {
        await page.getByRole('tab', { name }).click();
        await capture(name, false);
      }
      await page.getByRole('tab', { name: 'Overview' }).click();
      for (const [width, height] of [[1366, 768], [1024, 768], [320, 640], [375, 812], [390, 844], [768, 1024], [1440, 900]]) {
        await page.setViewportSize({ width, height });
        await page.getByRole('slider').press('End');
        await button('Impeller').click();
        await button('Isolate').click();
        await button('Exit isolate').click();
        await button('Reset view').click();
        await capture('nis-' + width);
        const layout = await page.evaluate(() => ({
          width: document.documentElement.scrollWidth,
          outside: [...document.querySelectorAll('main :is(a, button, input, summary, canvas)')]
            .filter(el => {
              const rect = el.getBoundingClientRect();
              return rect.width && (rect.left < 0 || rect.right > innerWidth);
            })
            .map(el => el.getAttribute('aria-label') || el.textContent || el.tagName),
        }));
        console.log('NIS viewport', width, layout);
        assert.deepEqual(layout.outside, []);
      }
      await page.setViewportSize({ width: 1440, height: 900 });
      for (const [tag, name] of [['PUMP-1', 'chlf'], ['MACHINE2034', 'mixer']]) {
        await page.getByRole('main').getByRole('link', { name: 'Asset Explorer' }).click();
        await asset(tag).click();
        await capture(name);
        await page.getByRole('slider').press('End');
        await capture(name + '-exploded');
      }
    }
    if (role === 'admin') {
      for (const [path, title] of Object.entries({
        '/': 'Overview', '/studio': 'Asset Studio', '/knowledge': 'Knowledge Hub',
        '/copilot': 'Manufacturing Copilot', '/maintenance': 'Maintenance Center',
        '/integrations': 'Integrations', '/settings': 'Settings/About',
      })) {
        await page.goto(new URL(path, url).href);
        await page.getByRole('heading', { name: title, exact: true }).first().waitFor();
        console.log('PASS', title);
        if (path === '/copilot') {
          await page.getByLabel('Ask about maintenance evidence').fill('How do I inspect pump bearings?');
          await button('Ask Copilot').click();
          await page.locator('[aria-label="Trace step timeline"]').waitFor();
          console.log('PASS agent trace');
        }
      }
    }
    await page.close();
  }
  assert.deepEqual(errors, []);
} finally {
  try {
    await browser?.close();
    await vite?.close();
  } finally {
    backend.stdin.end();
    assert.equal(await stopped, 0, 'Preview process or temporary database cleanup failed');
    console.log('PASS preview shutdown and cleanup');
  }
}
