'use client';

import { useEffect, useRef, useState } from 'react';
import Link, { useLocalHref } from '@/components/LocalLink';
import Image from 'next/image';
import { Menu, X } from 'lucide-react';
import { useLanguage } from '@/lib/i18n/LanguageContext';

/* About and AI are full dedicated pages now (more room to explain each than
   a homepage anchor ever had); How it Works/Pricing/FAQ stay as homepage
   anchors since they don't warrant their own page. From any other page an
   anchor lands on "/" and jumps to the section; from the homepage itself the
   browser just updates the hash in place (no reload, same path).
   `desktop: true` marks the curated subset shown in the horizontal pill nav.
   Pricing is deliberately left off the desktop set — not something to lead
   with — but stays reachable from the mobile dropdown and the footer. */
const NAV_ITEMS = [
  { key: 'home', href: '/', en: 'Home', tr: 'Ana Sayfa', desktop: false },
  { key: 'features', href: '/features', en: 'Features', tr: 'Özellikler', desktop: true },
  { key: 'about', href: '/about', en: 'About', tr: 'Hakkında', desktop: true },
  { key: 'ai', href: '/ai', en: 'AI', tr: 'AI', desktop: true },
  { key: 'faq', href: '/#faq', en: 'FAQ', tr: 'SSS', desktop: true },
];

/* Dinnect-style floating pill navbar — shared across every page so the
   header doesn't change identity when navigating from the homepage into
   /about, /features or /contact. `wide` stretches the pill to max-w-5xl
   (homepage-only, passed from page.jsx) so it lines up edge-to-edge with
   the hero's hanging hand images sitting right below it; every other page
   keeps the compact, content-hugging pill. */
export default function Header({ wide = false }) {
  const { language: lang, changeLanguage } = useLanguage();
  const localHref = useLocalHref();

  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);

  // the header is sticky (it follows the page); once the page has scrolled, the pill gets a touch more shadow and border
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    let raf = 0;
    const update = () => { raf = 0; setScrolled(window.scrollY > 8); };
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(update); };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { window.removeEventListener('scroll', onScroll); if (raf) cancelAnimationFrame(raf); };
  }, []);
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = e => { if (e.key === 'Escape') setMenuOpen(false); };
    const onDown = e => { if (menuRef.current && !menuRef.current.contains(e.target)) setMenuOpen(false); };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('mousedown', onDown); };
  }, [menuOpen]);

  return (
    <header className="pointer-events-none sticky top-0 z-50 flex w-full justify-center px-3 max-[390px]:px-2 pt-4">
      <nav ref={menuRef} data-scrolled={scrolled ? 'true' : 'false'} className={`pointer-events-auto relative flex h-14 items-center gap-0.5 rounded-full border border-[#DEFAE1] bg-white/95 px-2 min-[320px]:max-[350px]:px-1 sm:px-3 shadow-[0_8px_30px_rgba(7,44,14,0.10)] backdrop-blur-md transition-[box-shadow,border-color,background-color] duration-300 motion-reduce:transition-none data-[scrolled=true]:border-[#B2F2BB] data-[scrolled=true]:bg-white/90 data-[scrolled=true]:shadow-[0_10px_34px_rgba(7,44,14,0.16)] ${wide ? 'w-full max-w-5xl justify-between' : 'max-w-full'}`}>
        {/* Logo */}
        <Link href="/" className="group flex min-h-11 shrink-0 items-center gap-2 min-[320px]:max-[350px]:gap-1.5 rounded-full px-2 max-[390px]:px-1 sm:px-3 py-1.5 transition-colors hover:bg-[#F1FCF2]">
          <Image src="/carbonless.webp" alt="Carbonless" width={32} height={32} className="h-7 w-7 min-[320px]:max-[350px]:h-6 min-[320px]:max-[350px]:w-6 sm:h-8 sm:w-8 object-contain transition-transform duration-300 group-hover:scale-110 group-hover:rotate-6" />
          <span className="max-[340px]:hidden text-[15px] min-[320px]:max-[350px]:text-[14px] sm:text-[16px] font-bold tracking-tight text-[#072C0E]">Carbonless</span>
        </Link>

        <div className="flex items-center gap-0.5">
          {/* Hamburger — the curated desktop nav is short enough to show from md up */}
          <button
            onClick={() => setMenuOpen(v => !v)}
            aria-label={menuOpen ? (lang === 'tr' ? 'Menüyü kapat' : 'Close menu') : (lang === 'tr' ? 'Menüyü aç' : 'Open menu')}
            aria-expanded={menuOpen}
            className="md:hidden btn-icon min-h-11 min-w-11 shrink-0 rounded-full"
          >
            {menuOpen ? <X className="h-[18px] w-[18px]" /> : <Menu className="h-[18px] w-[18px]" />}
          </button>

          {/* Divider */}
          <span className="hidden md:block mx-1 h-6 w-px bg-[#DEFAE1]" />

          {/* Nav links — curated subset; the full list still lives in the
              mobile dropdown below and in the footer, nothing is removed */}
          <div className="hidden md:flex items-center">
            {NAV_ITEMS.filter(item => item.desktop).map(item => (
              <a
                key={item.key}
                href={localHref(item.href)}
                className="whitespace-nowrap rounded-full px-3 py-2 max-lg:py-3 text-[13px] font-medium text-[#072C0E]/70 transition-all duration-200 hover:bg-[#F1FCF2] hover:text-[#072C0E]"
              >
                {lang === 'tr' ? item.tr : item.en}
              </a>
            ))}
          </div>

          {/* Divider */}
          <span className="hidden sm:block mx-1 h-6 w-px bg-[#DEFAE1]" />

          {/* Lang + Log In + CTA */}
          <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
            <button
              onClick={() => changeLanguage(lang === 'tr' ? 'en' : 'tr')}
              aria-label={lang === 'tr' ? 'Switch to English' : 'Türkçeye geç'}
              className="btn-tertiary min-h-11 min-w-11 rounded-full px-2 min-[320px]:max-[350px]:px-1.5 sm:px-2.5 py-1.5 text-[11px] sm:text-[12px] font-semibold uppercase"
            >
              {lang === 'tr' ? 'EN' : 'TR'}
            </button>
            <Link href="/login"
              className="hidden sm:block rounded-full px-3 py-1.5 text-[13px] font-medium text-[#072C0E]/70 transition-all duration-200 hover:bg-[#F1FCF2] hover:text-[#072C0E]">
              {lang === 'tr' ? 'Giriş Yap' : 'Log In'}
            </Link>
            <Link href="/register"
              className="ml-0.5 flex items-center justify-center min-[360px]:min-h-11 rounded-full btn-primary px-3.5 max-[390px]:px-3 min-[320px]:max-[350px]:px-2 sm:px-5 py-2 text-[11px] sm:text-[13px] font-bold transition-all duration-200 whitespace-nowrap">
              {lang === 'tr' ? 'Hesap Oluştur' : 'Create Account'}
            </Link>
          </div>
        </div>

        {/* Mobile dropdown panel — hangs below the pill, never clipped (no overflow-hidden on the nav); on a short screen (a phone in
            landscape) it is capped to the window and scrolls, so every link stays reachable */}
        {menuOpen && (
          <div className="md:hidden absolute left-0 right-0 top-full mt-2 max-h-[calc(100svh-6rem)] overflow-y-auto overscroll-contain rounded-2xl border border-[#DEFAE1] bg-white shadow-[0_16px_40px_rgba(7,44,14,0.14)]">
            {NAV_ITEMS.map(item => (
              <a key={item.key} href={localHref(item.href)} onClick={() => setMenuOpen(false)}
                className="block px-5 py-3 text-[14px] font-medium text-[#072C0E]/70 transition-colors hover:bg-[#F1FCF2] hover:text-[#072C0E] focus-visible:-outline-offset-2 focus-visible:rounded-2xl">
                {lang === 'tr' ? item.tr : item.en}
              </a>
            ))}
            <a href="/login" onClick={() => setMenuOpen(false)}
              className="block px-5 py-3 text-[14px] font-medium text-[#072C0E]/70 transition-colors hover:bg-[#F1FCF2] hover:text-[#072C0E] focus-visible:-outline-offset-2 focus-visible:rounded-2xl border-t border-[#DEFAE1]">
              {lang === 'tr' ? 'Giriş Yap' : 'Log In'}
            </a>
          </div>
        )}
      </nav>
    </header>
  );
}
