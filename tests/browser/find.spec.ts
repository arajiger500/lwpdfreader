import { test, expect } from './fixtures';

test('find navigates PDF text, replaces stale results and leaves annotations untouched', async ({
  page,
}) => {
  await page.goto('/');
  await page
    .getByLabel('Import PDF file', { exact: true })
    .setInputFiles('tests/fixtures/study.pdf');
  await expect(page.locator('[data-page="1"][data-rendered=true]')).toBeVisible();
  await page.keyboard.press('Control+f');
  const input = page.getByLabel('Find text in PDF');
  await expect(input).toBeFocused();
  await input.fill('Biology IS');
  await input.press('Enter');
  await expect(page.locator('.find-bar')).toContainText('1 / 12');
  await expect(page.locator('[data-page="1"] .find-match').first()).toBeVisible();
  await page.getByLabel('Previous match').click();
  await expect(page.locator('[data-page="12"] .find-match').first()).toBeInViewport();
  await page.getByLabel('Next match').click();
  await expect(page.locator('[data-page="1"] .find-match').first()).toBeInViewport();
  await input.fill('[invalid regex');
  await input.press('Enter');
  await expect(page.locator('.find-bar')).toContainText('No matches');
  await expect(page.locator('.find-match')).toHaveCount(0);
  await input.fill('Page 3. Biology');
  await input.press('Enter');
  await expect(page.locator('[data-page="3"] .find-match').first()).toBeInViewport();
  await input.press('Escape');
  await expect(page.locator('.find-match')).toHaveCount(0);
  await expect(page.locator('.highlight')).toHaveCount(0);
  await expect(page.getByLabel('Page number', { exact: true })).toHaveValue('3');
});
