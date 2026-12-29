import Page from '@/app/privacy/page';
import { pageMetadata } from '@/lib/seo';

export const metadata = pageMetadata('/privacy', 'tr');

/* the same page; the address makes it Turkish (LanguageContext) */
export default function TurkishPage() { return <Page />; }
