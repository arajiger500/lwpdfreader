import { test, expect } from './fixtures';
import { readFile } from 'node:fs/promises';

test('new notebook is editable, backed up and reconstructed without a separate original', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await page.goto('/');
  await page.getByText('New notebook', { exact: true }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Title').fill('Fizik');
  await dialog.getByRole('button', { name: 'Grid' }).click();
  await dialog.getByLabel('Pages').fill('3');
  await dialog.getByText('Create notebook').click();
  await expect(page.getByRole('button', { name: 'Pen', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  const svg = page.locator('[data-page="1"] .ink-layer');
  await expect(svg).toHaveClass(/active/);
  await svg.click({ position: { x: 60, y: 72 } });
  await expect(svg.locator('[data-stroke]')).toHaveCount(1);
  await page.getByLabel('Back to library').click();
  await expect(page.locator('.document-row')).toContainText('3 pages · Grid');
  const pending = page.waitForEvent('download');
  await page.getByText('Export backup', { exact: true }).click();
  const bytes = await readFile((await (await pending).path())!);
  await page.locator('.delete-document').click();
  await page.getByRole('button', { name: 'Remove document', exact: true }).click();
  await expect(page.locator('.document-row')).toHaveCount(0);
  await page.getByLabel('Import annotation backup', { exact: true }).setInputFiles({
    name: 'notebook.json',
    mimeType: 'application/json',
    buffer: bytes,
  });
  await page.locator('.document-open').click();
  await expect(svg.locator('[data-stroke]')).toHaveCount(1);
  await expect(page.locator('.reader-title')).toContainText('Fizik');
});
