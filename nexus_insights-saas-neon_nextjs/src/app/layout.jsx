import '@/styles/globals.css';
// Inter is served from the repository's own dependency (@fontsource-variable/inter), not downloaded from
// Google Fonts at build time: a build must not fail because a font server answered oddly. The stylesheet
// carries every subset with its unicode-range (latin-ext is what Turkish needs: ğ Ğ ş Ş ı İ), one variable
// file for weights 100-900, font-display: swap. The family is named in globals.css (--font-inter).
import '@fontsource-variable/inter';
import { LanguageProvider } from '@/lib/i18n/LanguageContext';
import PageTitle from '@/components/PageTitle';
import SessionIdleGuard from '@/components/SessionIdleGuard';
import { PAGES, SITE_URL, pageMetadata } from '@/lib/seo';


// each public route has its own title, description and address (lib/seo.js); this is the landing page's, and the default
export const metadata = {
  metadataBase: new URL(SITE_URL),
  ...pageMetadata('/'),
  authors: [{ name: 'Carbonless' }],
  creator: 'Carbonless',
  icons: { icon: '/icon-96.png', apple: '/icon-96.png' },
  robots: { index: true, follow: true },
};

const JSON_LD = {
  '@context': 'https://schema.org',
  '@graph': [
    { '@type': 'Organization', '@id': `${SITE_URL}/#organization`, name: 'Carbonless', url: SITE_URL, logo: `${SITE_URL}/carbonless.png` },
    { '@type': 'WebSite', '@id': `${SITE_URL}/#website`, name: 'Carbonless', url: SITE_URL, inLanguage: ['en', 'tr'], publisher: { '@id': `${SITE_URL}/#organization` } },
    { '@type': 'SoftwareApplication', name: 'Carbonless', url: SITE_URL, applicationCategory: 'BusinessApplication', operatingSystem: 'Web',
      description: PAGES['/'].description.en, offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' }, publisher: { '@id': `${SITE_URL}/#organization` } },
  ],
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://api.fontshare.com" />
        <link rel="preconnect" href="https://cdn.fontshare.com" crossOrigin="anonymous" />
        {/* Trying General Sans for the hero headline — Fontshare CDN */}
        <link href="https://api.fontshare.com/v2/css?f[]=general-sans@700&display=swap" rel="stylesheet" />
      </head>
      <body className="font-inter antialiased min-h-screen overflow-x-clip">
        <LanguageProvider>
          <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD) }} />
          <PageTitle />
          <SessionIdleGuard />
          {children}
        </LanguageProvider>
      </body>
    </html>
  );
}
