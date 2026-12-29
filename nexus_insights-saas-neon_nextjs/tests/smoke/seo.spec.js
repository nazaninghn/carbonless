/**
 * Smoke test — what a search engine reads: robots.txt, the sitemap, and one title, description and address per public page.
 */
const { test, expect } = require('@playwright/test');
const SITE = 'https://www.carbonless.info';
const PUBLIC = ['/', '/features', '/ai', '/about', '/contact', '/register', '/privacy', '/terms'];
const TURKISH = ['/', '/features', '/ai', '/about', '/contact', '/privacy', '/terms'];      // also served under /tr
const tr = path => `/tr${path === '/' ? '' : path}`;
const pick = (html, re) => [...html.matchAll(re)].map(m => m[1]);

test('robots.txt and sitemap.xml list the public pages and keep the dashboard out', async ({ request }) => {
  const robots = await (await request.get('/robots.txt')).text();
  expect(robots).toContain(`Sitemap: ${SITE}/sitemap.xml`);
  expect(robots).toContain('Disallow: /dashboard');
  const urls = pick(await (await request.get('/sitemap.xml')).text(), /<loc>(.*?)<\/loc>/g);
  expect(urls.map(u => u.replace(SITE, '') || '/').sort()).toEqual([...PUBLIC, ...TURKISH.map(tr)].sort());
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

test('each Turkish address is served in Turkish, with its own title and links to its English twin', async ({ request }) => {
  for (const path of TURKISH) {
    const en = await (await request.get(path)).text(), html = await (await request.get(tr(path))).text();
    const title = h => pick(h, /<title>(.*?)<\/title>/g)[0];
    expect(title(html), path).not.toBe(title(en));
    expect(html, path).toContain('<div lang="tr"');
    const legal = ['/privacy', '/terms'].includes(path);                       // these have no Header, only a link home
    expect(html, path).toContain(legal ? 'Ana Sayfaya Dön' : 'Giriş Yap');     // in Turkish before any script runs
    expect(html, path).not.toContain('>Log In<');
    expect(pick(html, /<link rel="canonical" href="(.*?)"/g), path).toEqual([SITE + tr(path)]);
    const alternates = h => Object.fromEntries([...h.matchAll(/<link rel="alternate" hrefLang="(.*?)" href="(.*?)"/g)].map(m => [m[1], m[2]]));
    const both = { en: path === '/' ? SITE : SITE + path, tr: SITE + tr(path), 'x-default': path === '/' ? SITE : SITE + path };
    expect(alternates(html), path).toEqual(both);
    expect(alternates(en), path).toEqual(both);
    expect(html, path).toContain(legal ? 'href="/tr"' : 'href="/tr/features"'); // its links stay in Turkish
  }
});

test('the language switch changes the address in place, and Turkish links stay Turkish', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => { if (!localStorage.getItem('language')) { localStorage.setItem('language', 'en'); localStorage.setItem('language_explicit', '1'); } });
  await page.goto('/ai');
  const nav = page.locator('header nav').first();
  await nav.getByRole('button', { name: 'Türkçeye geç' }).click();
  await expect(page).toHaveURL(/\/tr\/ai$/);
  await expect(page.locator('html')).toHaveAttribute('lang', 'tr');
  await nav.getByRole('link', { name: 'Özellikler' }).click();
  await expect(page).toHaveURL(/\/tr\/features$/);
  await expect(page).toHaveTitle(/Karbon Muhasebesi/);
  await page.reload();
  await expect(nav.getByRole('link', { name: 'Giriş Yap' })).toBeVisible();
  await nav.getByRole('button', { name: /English/ }).click();
  await expect(page).toHaveURL(/3000\/features$/);
  await expect(nav.getByRole('link', { name: 'Log In' })).toBeVisible();
  await nav.getByRole('link', { name: 'About', exact: true }).click();
  await expect(page).toHaveURL(/3000\/about$/);
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
});

test('a Turkish address stays Turkish for a visitor whose saved language is English, and leaves that choice alone', async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem('language', 'en'); localStorage.setItem('language_explicit', '1'); });
  await page.goto('/tr');
  await expect(page.getByTestId('hero-h1')).toContainText('Azaltın.');
  expect(await page.evaluate(() => localStorage.getItem('language'))).toBe('en');
});
