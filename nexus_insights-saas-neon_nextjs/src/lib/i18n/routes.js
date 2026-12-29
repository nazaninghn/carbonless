/* The Turkish addresses of the public pages: "/features" is also served, in Turkish, at "/tr/features". The rest of the
   site (sign-in, dashboard …) has one address and follows the visitor's language. */
export const LOCALIZED = ['/', '/features', '/ai', '/about', '/contact', '/privacy', '/terms'];

export const isTurkishPath = pathname => pathname === '/tr' || pathname.startsWith('/tr/');

/* "/tr/features" -> "/features", "/tr" -> "/"; any other path is returned as it is. */
export const basePath = pathname => (isTurkishPath(pathname) ? pathname.slice(3) || '/' : pathname);

/* The address of a page in a language; a query or a #section is kept. Pages without a Turkish address keep their own. */
export function localizedHref(href, lang) {
  const [, path, rest] = href.match(/^([^?#]*)(.*)$/);
  if (lang !== 'tr' || !LOCALIZED.includes(path)) return href;
  return `/tr${path === '/' ? '' : path}${rest}`;
}
