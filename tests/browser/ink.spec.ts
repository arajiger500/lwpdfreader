import { test, expect, type Page } from './fixtures';
import { readFile } from 'node:fs/promises';
const surface = '.pdf-page[data-page="1"] .ink-layer';
async function setup(page: Page) {
  await page.goto('/');
  await page
    .getByLabel('Import PDF file', { exact: true })
    .setInputFiles('tests/fixtures/study.pdf');
  await page.getByRole('button', { name: 'Draw', exact: true }).click();
  await expect(page.locator(surface)).toHaveClass(/active/);
}
async function line(page: Page, y: number) {
  const box = (await page.locator(surface).boundingBox())!;
  await page.mouse.move(box.x + 100, box.y + y);
  await page.mouse.down();
  await page.mouse.move(box.x + 310, box.y + y, { steps: 12 });
  await page.mouse.up();
}
test('ink remains anchored on rotation, survives reload and round trips via backup', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setup(page);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const paths = page.locator(surface + ' [data-stroke]');
  await button('Red ink').click();
  await button('Fine stroke').click();
  await line(page, 180);
  await expect(paths).toHaveCount(1);
  await expect(paths.first()).toHaveAttribute('stroke', '#d33043');
  await button('Highlighter').click();
  await line(page, 230);
  await expect(paths).toHaveCount(2);
  await expect(paths.last()).toHaveAttribute('opacity', '0.43');
  await button('Stroke eraser').click();
  await line(page, 180);
  await expect(paths).toHaveCount(1);
  await button('Undo drawing').click();
  await expect(paths).toHaveCount(2);
  await page.keyboard.press('Control+Shift+z');
  await expect(paths).toHaveCount(1);
  await page.keyboard.press('Control+z');
  await expect(paths).toHaveCount(2);
  await button('Done').click();
  const first = await paths.first().getAttribute('d');
  await button('Rotate clockwise').click();
  await expect
    .poll(async () => (await paths.first().boundingBox())?.height ?? 0)
    .toBeGreaterThan(100);
  await expect(paths.first()).toHaveAttribute('d', first!);
  await button('Back to library').click();
  const pending = page.waitForEvent('download');
  await button('Export backup').click();
  const backup = JSON.parse(await readFile((await (await pending).path())!, 'utf8'));
  expect(backup.version).toBe(2);
  expect(backup.ink).toHaveLength(2);
  await page.locator('.document-open').click();
  await expect(paths).toHaveCount(2);
  await page.reload();
  await expect(paths).toHaveCount(2);
  await button('Back to library').click();
  await page.locator('.document-row button').last().click();
  await button('Remove document').click();
  await expect(page.locator('.document-row')).toHaveCount(0);
  await page.getByLabel('Import annotation backup', { exact: true }).setInputFiles({
    name: 'ink.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(backup)),
  });
  await expect(page.getByText(/Restored 2 annotations/)).toBeVisible();
  await page
    .getByLabel('Import PDF file', { exact: true })
    .setInputFiles('tests/fixtures/study.pdf');
  await expect(paths).toHaveCount(2);
  expect(errors).toEqual([]);
});
test('compact tools, cancelled gestures, dots and failed stroke retries', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 780 });
  await setup(page);
  const svg = page.locator(surface);
  const paths = svg.locator('[data-stroke]');
  expect(await page.locator('.ink-tools').evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(
    true,
  );
  const b = (await svg.boundingBox())!;
  await page.mouse.move(b.x + 50, b.y + 50);
  await page.mouse.down();
  await svg.dispatchEvent('pointercancel', { pointerId: 1 });
  await page.mouse.up();
  await expect(paths).toHaveCount(0);
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value: unknown, key?: IDBValidKey) {
      if (this.name === 'ink') {
        IDBObjectStore.prototype.put = put;
        throw new DOMException('full', 'QuotaExceededError');
      }
      return key === undefined ? put.call(this, value) : put.call(this, value, key);
    };
  });
  await page.mouse.click(b.x + 80, b.y + 75);
  await expect(page.getByRole('alert')).toContainText('Storage is full');
  await expect(paths).toHaveCount(1);
  await page.getByText('Drawing not saved · Retry').click();
  await expect(page.locator('.ink-retry')).toHaveCount(0);
  await page.reload();
  await expect(paths).toHaveCount(1);
});

test('offline export flattens ink into a separate readable PDF with Unicode comments', async ({
  page,
  context,
}) => {
  await setup(page);
  await page.getByLabel('Red ink').click();
  await page.getByLabel('Broad stroke').click();
  await line(page, 180);
  await page.getByText('Done', { exact: true }).click();
  await page.getByLabel('Add page note').click();
  await page.locator('#annotation-note').fill('Önemli — İstanbul ✓');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await context.setOffline(true);
  const waiting = page.waitForEvent('download', { timeout: 15000 });
  await page.getByText('Export annotated PDF', { exact: true }).click();
  const download = await waiting;
  expect(download.suggestedFilename()).toBe('study-annotated.pdf');
  const bytes = await readFile((await download.path())!);
  const { PDFDocument, PDFDict, PDFName, PDFHexString } = await import('pdf-lib');
  const pdf = await PDFDocument.load(bytes);
  expect(pdf.getPageCount()).toBe(12);
  const comment = pdf.getPage(0).node.Annots()!.lookup(0, PDFDict);
  expect(comment.lookup(PDFName.of('Contents'), PDFHexString).decodeText()).toBe(
    'Önemli — İstanbul ✓',
  );
  await page.getByLabel('Back to library').click();
  await page
    .getByLabel('Import PDF file', { exact: true })
    .setInputFiles({ name: 'export.pdf', mimeType: 'application/pdf', buffer: bytes });
  const canvas = page.locator('[data-page="1"][data-rendered=true] canvas');
  await expect(canvas).toBeVisible();
  const rgb = await canvas.evaluate((el: HTMLCanvasElement) =>
    Array.from(el.getContext('2d')!.getImageData(170, 180, 1, 1).data),
  );
  expect(rgb[0]).toBeGreaterThan(160);
  expect(rgb[1]).toBeLessThan(90);
  await expect(page.locator(surface + ' [data-stroke]')).toHaveCount(0);
  await page.getByLabel('Back to library').click();
  await expect(page.locator('.document-row')).toHaveCount(2);
});

test('stylus input works with touch filtering and produces a straight stroke', async ({
  browser,
}) => {
  const context = await browser.newContext({
    hasTouch: true,
    viewport: { width: 820, height: 1040 },
  });
  const page = await context.newPage();
  await setup(page);
  const svg = page.locator(surface);
  const paths = svg.locator('[data-stroke]');
  await page.getByLabel('Ignore finger input').click();
  await page.getByLabel('Straight lines').click();
  const rect = (await svg.boundingBox())!;
  const x = Math.round(rect.x + 60),
    y = Math.round(rect.y + 220);
  await page.touchscreen.tap(x, y);
  await expect(paths).toHaveCount(0);
  const cdp = await context.newCDPSession(page);
  await cdp.send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x,
    y,
    button: 'left',
    buttons: 1,
    pointerType: 'pen',
    force: 0.5,
    clickCount: 1,
  });
  await cdp.send('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: x + 120,
    y: y + 40,
    buttons: 1,
    pointerType: 'pen',
    force: 0.7,
  });
  await cdp.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: x + 210,
    y,
    button: 'left',
    pointerType: 'pen',
    clickCount: 1,
  });
  await expect(paths).toHaveCount(1);
  expect(await paths.first().evaluate((path: SVGPathElement) => path.getBBox().height)).toBe(0);
  await page.getByLabel('Ignore finger input').click();
  await page.touchscreen.tap(x, y + 90);
  await expect(paths).toHaveCount(2);
  await context.close();
});

test('5,000 ink strokes load only for the mounted page window', async ({ page }) => {
  test.setTimeout(120000);
  await page.goto('/');
  await page
    .getByLabel('Import PDF file', { exact: true })
    .setInputFiles('tests/fixtures/large.pdf');
  await expect(page.locator('[data-page="1"][data-rendered=true]')).toBeVisible();
  await page.getByLabel('Back to library').click();
  const pending = page.waitForEvent('download');
  await page.getByText('Export backup', { exact: true }).click();
  const data = JSON.parse(await readFile((await (await pending).path())!, 'utf8'));
  data.version = 2;
  data.ink = Array.from({ length: 5000 }, (_, i) => ({
    id: crypto.randomUUID(),
    page: (i % 1000) + 1,
    documentId: data.documents[0].id,
    createdAt: i,
    brush: 'pen',
    width: 3,
    color: '#2056d7',
    points: Array.from({ length: 32 }, (_, j) =>
      j % 2 === 0 ? 12000 + 500 * j : 40000 + Math.trunc(i / 1000) * 500,
    ),
  }));
  const start = Date.now();
  await page.getByLabel('Import annotation backup', { exact: true }).setInputFiles({
    name: 'drawings.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(data)),
  });
  await expect(page.getByText(/Restored 5000/)).toBeVisible({ timeout: 60000 });
  const restored = Date.now();
  await page.locator('.document-open').click();
  await expect(page.locator(surface + ' [data-stroke]')).toHaveCount(5);
  const opened = Date.now();
  await page.getByLabel('Page number', { exact: true }).fill('1000');
  await page.getByLabel('Page number', { exact: true }).press('Enter');
  await expect(page.locator('[data-page="1000"] [data-stroke]')).toHaveCount(5);
  const jump = Date.now() - opened;
  await expect(page.locator(surface)).toHaveCount(0);
  await expect(page.locator('[data-page="999"] [data-stroke]')).toHaveCount(5);
  expect(await page.locator('[data-stroke]').count()).toBe(10);
  console.log(
    'INK',
    JSON.stringify({ restoreMs: restored - start, openMs: opened - restored, jumpMs: jump }),
  );
});
