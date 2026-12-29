import { PAGES, SITE_URL } from '@/lib/seo';

export default function sitemap() {
  return Object.keys(PAGES).filter(path => path !== '/login').map(path => ({ url: `${SITE_URL}${path === '/' ? '' : path}` }));
}
