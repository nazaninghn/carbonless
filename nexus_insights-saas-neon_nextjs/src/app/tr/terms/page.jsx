import Page from '@/app/terms/page';
import { pageMetadata } from '@/lib/seo';

export const metadata = pageMetadata('/terms', 'tr');

/* the same page; the address makes it Turkish (LanguageContext) */
export default function TurkishPage() { return <Page />; }
