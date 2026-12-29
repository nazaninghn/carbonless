import Page from '@/app/ai/page';
import { pageMetadata } from '@/lib/seo';

export const metadata = pageMetadata('/ai', 'tr');

/* the same page; the address makes it Turkish (LanguageContext) */
export default function TurkishPage() { return <Page />; }
