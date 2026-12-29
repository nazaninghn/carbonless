import { PAGES, SITE_URL, languagesOf } from '@/lib/seo';

const full = path => `${SITE_URL}${path === '/' ? '' : path}`;

/* Every public page, and its Turkish address beside it. */
export default function sitemap() {
  return Object.keys(PAGES).filter(path => path !== '/login').flatMap(path => {
    const languages = languagesOf(path);
    if (!languages) return [{ url: full(path) }];
    const alternates = { languages: Object.fromEntries(Object.entries(languages).map(([lang, p]) => [lang, full(p)])) };
    return [languages.en, languages.tr].map(p => ({ url: full(p), alternates }));
  });
}
