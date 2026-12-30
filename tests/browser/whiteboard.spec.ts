import { test, expect } from './fixtures';
import { readFile } from 'node:fs/promises';

test('whiteboard stays pinned to a book point through rotation, edits and backup', async ({
  page,
}) => {
  await page.goto('/');
  await page
    .getByLabel('Import PDF file', { exact: true })
    .setInputFiles('tests/fixtures/study.pdf');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await page.locator('[data-page="1"][data-rendered="true"]').waitFor();
  await button('Toggle document sidebar').click();
  await button('Pin whiteboard').click();
  const target = button('Place whiteboard on page 1');
  await target.click({ position: { x: 120, y: 200 } });
  const dialog = page.getByRole('dialog', { name: 'Whiteboard' });
  const layer = dialog.locator('.ink-layer.active');
  await layer.click({ position: { x: 80, y: 100 } });
  await expect(dialog.locator('[data-stroke]')).toHaveCount(1);
  await button('Close whiteboard').click();
  const pin = page.locator('[data-page="1"] .board-pin');
  await expect(pin).toBeVisible();
  const start = await pin.evaluate((el) => {
    const p = el.getBoundingClientRect(),
      r = el.parentElement!.getBoundingClientRect();
    return [(p.x + p.width / 2 - r.x) / r.width, (p.y + p.height / 2 - r.y) / r.height];
  });
  await button('Rotate clockwise').click();
  await expect
    .poll(() =>
      pin.evaluate(
        (el) => parseFloat(el.style.top) / el.parentElement!.getBoundingClientRect().height,
      ),
    )
    .toBeCloseTo(start[0], 2);
  await pin.click();
  await expect(dialog.locator('[data-stroke]')).toHaveCount(1);
  await dialog.getByText('Done', { exact: true }).click();
  await button('Toggle document sidebar').click();
  const download = page.waitForEvent('download');
  await button('Export document backup').click();
  const backup = JSON.parse(await readFile((await (await download).path())!, 'utf8'));
  expect(backup.documents).toHaveLength(2);
  const board = backup.documents.find((d: { board?: unknown }) => d.board);
  expect(backup.ink[0].documentId).toBe(board.id);
  expect(board.board.anchors[0].x).toBeCloseTo(start[0], 2);
  expect(board.board.anchors[0].y).toBeCloseTo(1 - start[1], 2);
  await button('Back to library').click();
  await expect(page.locator('.document-row')).toHaveCount(1);
  await page.locator('.document-open').click();
  await pin.click();
  await expect(dialog.locator('[data-stroke]')).toHaveCount(1);
});
