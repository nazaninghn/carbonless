/* Titles and descriptions of the public pages, in both languages: one place for the server's metadata (pageMetadata, in
   each route's layout.jsx) and for the browser tab, which follows the visitor's language (components/PageTitle.jsx).
   The pages in LOCALIZED have a Turkish address too (/tr/…); each names the other for the search engines (hreflang). */
import { LOCALIZED, localizedHref } from './i18n/routes';

export const SITE_URL = 'https://www.carbonless.info';     // carbonless.info redirects here

export const PAGES = {
  '/': {
    title: { en: 'Carbonless — AI-Powered Carbon Calculator', tr: 'Carbonless — Karbon Ayak İzi Hesaplama' },
    description: {
      en: 'Measure your carbon footprint with AI guidance. ISO 14064-1 compliant reports, DEFRA, IPCC and Turkish national emission factors, Scope 1-2-3 calculations. Free during beta.',
      tr: 'Karbon ayak izinizi yapay zekâ desteğiyle ölçün. ISO 14064-1 uyumlu raporlar, DEFRA, IPCC ve Türkiye ulusal emisyon faktörleri, Kapsam 1-2-3 hesaplamaları. Beta süresince ücretsiz.',
    },
  },
  '/features': {
    title: { en: 'Carbon Accounting Features: Scope 1, 2 & 3 · Carbonless', tr: 'Karbon Muhasebesi Özellikleri: Kapsam 1, 2 ve 3 · Carbonless' },
    description: {
      en: 'Guided carbon inventory, Scope 1, 2 and 3 calculations, DEFRA, IPCC and Turkish emission factors, reduction targets and ISO 14064-1 PDF reports on one platform.',
      tr: 'Adım adım karbon envanteri, Kapsam 1, 2 ve 3 hesaplamaları, DEFRA, IPCC ve Türkiye emisyon faktörleri, azaltım hedefleri ve ISO 14064-1 PDF raporları tek platformda.',
    },
  },
  '/ai': {
    title: { en: 'Carbonless AI: Carbon Accounting Assistant · Carbonless', tr: 'Carbonless AI: Karbon Muhasebesi Asistanı · Carbonless' },
    description: {
      en: 'Describe your fuel, electricity or transport data in plain language. Carbonless AI helps you classify it and record it in your carbon inventory.',
      tr: 'Yakıt, elektrik veya ulaşım verilerinizi günlük dille yazın. Carbonless AI bunları sınıflandırmanıza ve karbon envanterinize kaydetmenize yardımcı olur.',
    },
  },
  '/about': {
    title: { en: 'About Us · Carbonless', tr: 'Hakkımızda · Carbonless' },
    description: {
      en: 'Carbonless helps companies measure, report and reduce their greenhouse gas emissions in line with ISO 14064-1 and the GHG Protocol.',
      tr: 'Carbonless, şirketlerin sera gazı emisyonlarını ISO 14064-1 ve GHG Protokolü ile uyumlu olarak ölçmesine, raporlamasına ve azaltmasına yardımcı olur.',
    },
  },
  '/contact': {
    title: { en: 'Contact · Carbonless', tr: 'İletişim · Carbonless' },
    description: {
      en: 'Contact the Carbonless team with your questions about carbon footprint calculation, ISO 14064-1 reporting and the platform.',
      tr: 'Karbon ayak izi hesaplama, ISO 14064-1 raporlama ve platform hakkındaki sorularınız için Carbonless ekibiyle iletişime geçin.',
    },
  },
  '/register': {
    title: { en: 'Create a Free Account · Carbonless', tr: 'Ücretsiz Hesap Oluştur · Carbonless' },
    description: {
      en: 'Create your company account and start your carbon inventory. Every feature is free during the beta.',
      tr: 'Şirket hesabınızı oluşturun ve karbon envanterinize başlayın. Beta süresince tüm özellikler ücretsiz.',
    },
  },
  '/login': {
    title: { en: 'Sign In · Carbonless', tr: 'Giriş Yap · Carbonless' },
    description: { en: 'Sign in to your Carbonless account.', tr: 'Carbonless hesabınıza giriş yapın.' },
  },
  '/privacy': {
    title: { en: 'Privacy Policy · Carbonless', tr: 'Gizlilik Politikası · Carbonless' },
    description: { en: 'How Carbonless collects, uses and protects your account, company and emission data.', tr: 'Carbonless hesap, şirket ve emisyon verilerinizi nasıl toplar, kullanır ve korur.' },
  },
  '/terms': {
    title: { en: 'Terms of Use · Carbonless', tr: 'Kullanım Koşulları · Carbonless' },
    description: { en: 'The terms that apply when you use the Carbonless carbon inventory and reporting platform.', tr: 'Carbonless karbon envanteri ve raporlama platformunu kullanırken geçerli koşullar.' },
  },
};

/* The addresses of a page by language, or undefined when it has only one. */
export const languagesOf = path => (LOCALIZED.includes(path) ? { en: path, tr: localizedHref(path, 'tr'), 'x-default': path } : undefined);

/* The metadata of one public page in one language: its own title, description, address and share card. */
export function pageMetadata(path, lang = 'en') {
  const title = PAGES[path].title[lang], description = PAGES[path].description[lang], url = localizedHref(path, lang);
  const images = [{ url: '/og-image.jpg', width: 1200, height: 630, alt: 'Carbonless AI Carbon Calculator' }];
  return {
    title,
    description,
    alternates: { canonical: url, languages: languagesOf(path) },
    openGraph: { title, description, url, type: 'website', siteName: 'Carbonless', locale: lang === 'tr' ? 'tr_TR' : 'en_US', images },
    twitter: { card: 'summary_large_image', title, description, images: ['/og-image.jpg'] },
  };
}
