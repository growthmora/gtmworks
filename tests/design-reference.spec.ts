import { test, expect } from './fresh-seed';

// The approved prototype lives in design-reference-layout/ for builders only; the product never serves it (#285).
test('the production build answers 404 for the design reference', async ({ request }) => {
  // Next drops a trailing slash with a permanent redirect to the same path, which must itself be missing.
  const folder = await request.get('/design-reference-layout/', { maxRedirects: 0 });
  expect([308, 404]).toContain(folder.status());
  if (folder.status() === 308) expect(folder.headers().location).toBe('/design-reference-layout');
  for (const path of ['/design-reference-layout', '/design-reference-layout/app/index.html', '/design-reference-layout/system/data.js', '/design-reference-layout/SHA256SUMS']) {
    const response = await request.get(path, { maxRedirects: 0 });
    expect(response.status(), path).toBe(404);
  }
});
