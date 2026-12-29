import Page from '@/app/page';
import { pageMetadata } from '@/lib/seo';

export const metadata = pageMetadata('/', 'tr');

/* the same page; the address makes it Turkish (LanguageContext) */
export default function TurkishPage() { return <Page />; }
