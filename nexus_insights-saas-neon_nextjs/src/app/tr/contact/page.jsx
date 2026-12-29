import Page from '@/app/contact/page';
import { pageMetadata } from '@/lib/seo';

export const metadata = pageMetadata('/contact', 'tr');

/* the same page; the address makes it Turkish (LanguageContext) */
export default function TurkishPage() { return <Page />; }
