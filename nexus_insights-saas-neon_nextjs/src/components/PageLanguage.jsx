'use client';

import { useLanguage } from '@/lib/i18n/LanguageContext';

/* Marks the language of the pages under /tr in the served HTML (the root <html lang> is one for the whole site and is
   corrected in the browser only). It adds no box to the layout. */
export default function PageLanguage({ children }) {
  const { language } = useLanguage();
  return <div lang={language} className="contents">{children}</div>;
}
