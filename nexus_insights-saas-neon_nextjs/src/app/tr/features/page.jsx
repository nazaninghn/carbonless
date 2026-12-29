import Page from '@/app/features/page';
import { pageMetadata } from '@/lib/seo';

export const metadata = pageMetadata('/features', 'tr');

/* the same page; the address makes it Turkish (LanguageContext) */
export default function TurkishPage() { return <Page />; }
