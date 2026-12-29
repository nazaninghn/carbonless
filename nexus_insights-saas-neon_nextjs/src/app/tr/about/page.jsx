import Page from '@/app/about/page';
import { pageMetadata } from '@/lib/seo';

export const metadata = pageMetadata('/about', 'tr');

/* the same page; the address makes it Turkish (LanguageContext) */
export default function TurkishPage() { return <Page />; }
