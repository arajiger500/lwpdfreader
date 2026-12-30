import { test as base, webkit } from '@playwright/test';

// WebKit's ephemeral context rejects IndexedDB Blob writes, even for a one-byte Blob.
// Give each test a fresh temporary persistent profile, removed when the context closes.
export const test =
  process.env.LWPDF_WEBKIT === '1'
    ? base.extend({
        context: async ({ baseURL, viewport }, use) => {
          const context = await webkit.launchPersistentContext('', { baseURL, viewport });
          try {
            await use(context);
          } finally {
            await context.close();
          }
        },
      })
    : base;
export { expect, type Page } from '@playwright/test';
