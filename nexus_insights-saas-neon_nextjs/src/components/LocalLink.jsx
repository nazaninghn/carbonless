'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { isTurkishPath, localizedHref } from '@/lib/i18n/routes';

/* From a Turkish address (/tr/…) links lead to Turkish addresses; from any other they are unchanged. */
export function useLocalHref() {
  const lang = isTurkishPath(usePathname() || '/') ? 'tr' : 'en';
  return href => localizedHref(href, lang);
}

export default function LocalLink({ href, ...props }) {
  const local = useLocalHref();
  return <Link href={local(href)} {...props} />;
}
