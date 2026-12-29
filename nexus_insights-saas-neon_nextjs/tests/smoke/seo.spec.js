/**
 * Smoke test — what a search engine reads: robots.txt, the sitemap, and one title, description and address per public page.
 */
const { test, expect } = require('@playwright/test');
const SITE = 'https://www.carbonless.info';
const PUBLIC = ['/', '/features', '/ai', '/about', '/contact', '/register', '/privacy', '/terms'];
const pick = (html, re) => [...html.matchAll(re)].map(m => m[1]);

test('robots.txt and sitemap.xml list the public pages and keep the dashboard out', async ({ request }) => {
  const robots = await (await request.get('/robots.txt')).text();
  expect(robots).toContain(`Sitemap: ${SITE}/sitemap.xml`);
  expect(robots).toContain('Disallow: /dashboard');
  const urls = pick(await (await request.get('/sitemap.xml')).text(), /<loc>(.*?)<\/loc>/g);
  expect(urls.map(u => u.replace(SITE, '') || '/').sort()).toEqual([...PUBLIC].sort());
});

test('every public page has its own title, description and canonical address in the served HTML', async ({ request }) => {
  const titles = new Set(), descriptions = new Set();
  for (const path of PUBLIC) {
    const html = await (await request.get(path)).text();
    const [title, ...more] = pick(html, /<title>(.*?)<\/title>/g);
    expect(more, path).toEqual([]);
    titles.add(title);
    descriptions.add(pick(html, /<meta name="description" content="(.*?)"/g)[0]);
    expect(pick(html, /<link rel="canonical" href="(.*?)"/g), path).toEqual([path === '/' ? SITE : SITE + path]);
    expect(pick(html, /(<meta name="viewport")/g).length, path).toBe(1);
  }
  expect(titles.size).toBe(PUBLIC.length);
  expect(descriptions.size).toBe(PUBLIC.length);
});

test('one-time pages are not indexed', async ({ request }) => {
  for (const path of ['/reset-password', '/verify-email', '/accept-invite', '/join', '/forgot-password']) {
    const html = await (await request.get(path)).text();
    expect(html, path).toContain('<meta name="robots" content="noindex, nofollow"/>');
    expect(html, path).not.toContain('rel="canonical"');
  }
});
