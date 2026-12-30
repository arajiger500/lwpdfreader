import { chromium } from '@playwright/test';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

// Supply one or two local production previews. Each run uses an isolated browser context.
const urls = process.argv.slice(2);
if (!urls.length) urls.push('http://127.0.0.1:4173');
const browser = await chromium.launch({
  executablePath:
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE === ''
      ? undefined
      : (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ?? '/usr/bin/chromium'),
  args: ['--no-sandbox'],
});
const results = [];
try {
  for (const fixture of (process.env.LWPDF_BENCHMARK_FILE ?? 'large.pdf').split(',')) {
    // Reverse the second round to reduce order effects on a shared host.
    for (const url of [...urls, ...urls.slice().reverse()]) {
      const page = await browser.newPage({ viewport: { width: 1180, height: 820 } });
      try {
        await page.goto(url);
        await page
          .getByLabel('Import PDF file', { exact: true })
          .setInputFiles(resolve('tests/fixtures', fixture));
        await page
          .locator('.pdf-page[data-page="1"][data-rendered="true"]')
          .waitFor({ timeout: 120000 });
        const samples = await page.evaluate(async () => {
          const input = document.querySelector('input[aria-label="Page number"]');
          const samples = [];
          for (let i = 0; i < 42; i++) {
            const n = 1 + ((i * 173 + 91) % 1499);
            const ms = await new Promise((resolve, reject) => {
              const timeout = setTimeout(
                () => reject(new Error('Page ' + n + ' did not render')),
                30000,
              );
              function ready(e) {
                if (e.detail.page !== n) return;
                document.removeEventListener('page-rendered', ready);
                clearTimeout(timeout);
                resolve(performance.now() - start);
              }
              document.addEventListener('page-rendered', ready);
              input.value = String(n);
              input.dispatchEvent(new Event('input', { bubbles: true }));
              const start = performance.now();
              input.form.requestSubmit();
            });
            if (i >= 2) samples.push(Math.round(ms * 10) / 10);
            await new Promise((resolve) => setTimeout(resolve, 160));
          }
          return samples;
        });
        const sorted = samples.slice().sort((a, b) => a - b);
        const result = {
          url,
          fixture,
          medianMs: Math.round((sorted[19] + sorted[20]) * 5) / 10,
          p95Ms: sorted[37],
          samples,
        };
        console.log(url, fixture, result.medianMs, result.p95Ms);
        results.push(result);
      } finally {
        await page.close();
      }
    }
  }
  await writeFile(
    'navigation-results.json',
    JSON.stringify(
      { browser: browser.version(), date: new Date().toISOString(), results },
      null,
      2,
    ) + '\n',
  );
} finally {
  await browser.close();
}
