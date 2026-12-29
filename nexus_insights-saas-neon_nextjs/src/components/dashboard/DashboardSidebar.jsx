'use client';
import { roleLabel } from '@/lib/permissions';
import { useState, useCallback, useEffect } from 'react';
import {
  LayoutDashboard, Leaf, TrendingDown, FileText, Settings, LogOut, X,
  ClipboardCheck, ClipboardList, Bot, ChevronRight, MoreHorizontal, BarChart2, Sparkles, Compass,
  Building2, ChevronsUpDown, Check, Loader2,
} from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import ConfirmDialog from '@/components/ConfirmDialog';
import { api } from '@/lib/utils/api';

// -- Nav items -----------------------------------------------------------------
const NAV_ITEMS = [
  { key: 'dashboard',      icon: LayoutDashboard, tr: 'Kontrol Paneli',    en: 'Dashboard',       trS: 'Panel',    enS: 'Home',      section: 'main' },
  { key: 'questionnaire',  icon: ClipboardList,   tr: 'Karbon Envanteri',  en: 'Carbon Inventory', trS: 'Envanter', enS: 'Inventory', section: 'main' },
  { key: 'ai_carbon',      icon: Bot,             tr: 'AI Asistan',        en: 'AI Assistant',         trS: 'AI',       enS: 'AI',        section: 'main' },
  { key: 'emissions',      icon: Leaf,            tr: 'Emisyon Yönetimi',  en: 'Emissions',       trS: 'Emisyon',  enS: 'Emissions', section: 'data' },
  { key: 'reduction',      icon: TrendingDown,    tr: 'Azaltma Hedefleri', en: 'Targets',         trS: 'Hedefler', enS: 'Targets',   section: 'data' },
  { key: 'reporting',      icon: FileText,        tr: 'Raporlama',         en: 'Reports',         trS: 'Rapor',    enS: 'Reports',   section: 'data' },
  { key: 'benchmark',      icon: BarChart2,       tr: 'Benchmark',         en: 'Benchmark',       trS: 'Kiyas',    enS: 'Benchmark', section: 'data' },
  { key: 'review',         icon: ClipboardCheck,  tr: 'Onay Bekleyenler',  en: 'Review',          trS: 'Onay',     enS: 'Review',    section: 'manage' },
  { key: 'settings',       icon: Settings,        tr: 'Ayarlar',           en: 'Settings',        trS: 'Ayarlar',  enS: 'Settings',  section: 'manage' },
  { key: 'how_it_works',   icon: Compass,         tr: 'Nasıl Çalışır?',    en: 'How it Works',    trS: 'Rehber',   enS: 'Guide',     section: 'help' },
];

// Bottom nav shows the most-used tabs
const BOTTOM_NAV_KEYS = ['dashboard', 'questionnaire', 'emissions', 'reporting', 'ai_carbon'];
const BOTTOM_ITEMS = NAV_ITEMS.filter(i => BOTTOM_NAV_KEYS.includes(i.key));

export default function DashboardSidebar({
  language, activeTab, setActiveTab, user, sidebarOpen, setSidebarOpen, onLogout,
}) {
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [companies, setCompanies] = useState([]);
  const [showCompanyMenu, setShowCompanyMenu] = useState(false);
  const [switchingId, setSwitchingId] = useState(null);
  const tr = language === 'tr';

  // Only relevant for users with more than one active company membership
  // (e.g. accepted an invite while still owning their own company) — most
  // users have exactly one, so this stays invisible for them.
  useEffect(() => {
    let cancelled = false;
    api.getMyCompanies()
      .then(res => res.ok ? res.json() : [])
      .then(data => { if (!cancelled) setCompanies(Array.isArray(data) ? data : []); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const currentCompany = companies.find(c => c.is_current);

  const handleSwitchCompany = useCallback(async (companyId) => {
    if (switchingId) return;
    setSwitchingId(companyId);
    try {
      const res = await api.switchCompany(companyId);
      if (res.ok) {
        // Full reload so every already-fetched piece of dashboard/emissions/
        // questionnaire state re-fetches under the new company context —
        // partial in-place refresh would risk stale data mixing between
        // companies.
        window.location.reload();
      }
    } finally {
      setSwitchingId(null);
      setShowCompanyMenu(false);
    }
  }, [switchingId]);

  const closeSidebar = useCallback(() => setSidebarOpen(false), [setSidebarOpen]);
  const navigate     = useCallback((key) => { setActiveTab(key); closeSidebar(); }, [setActiveTab, closeSidebar]);

  const mainItems   = NAV_ITEMS.filter(i => i.section === 'main');
  const dataItems   = NAV_ITEMS.filter(i => i.section === 'data');
  const manageItems = NAV_ITEMS.filter(i => i.section === 'manage');
  const helpItems   = NAV_ITEMS.filter(i => i.section === 'help');

  function renderNavItem(item) {
    const Icon = item.icon;
    const isActive = activeTab === item.key;
    const isAI = item.key === 'ai_carbon';
    const isQuestionnaire = item.key === 'questionnaire';

    return (
      <button
        key={item.key}
        onClick={() => navigate(item.key)}
        aria-current={isActive ? 'page' : undefined}
        title={tr ? item.tr : item.en}
        className={`
          group flex min-h-[var(--app-nav-item-h)] w-full items-center gap-2 rounded-md px-1.5 py-0.5 text-left transition-colors duration-150
          ${isActive
            ? isAI
              ? 'btn-primary'
              : 'bg-[#1D9C31] text-white shadow-sm'
            : 'text-[#072C0E]/60 hover:bg-[#F1FCF2] hover:text-[#072C0E]'}
        `}
      >
        <div className={`flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded ${
          isActive
            ? 'bg-white/20'
            : isAI ? 'bg-[#2ABD41]/10' : isQuestionnaire ? 'bg-[#175022]/10' : 'bg-[#072C0E]/5'
        }`}>
          <Icon className={`h-[13px] w-[13px] ${
            isActive ? 'text-white' : isAI ? 'text-[#2ABD41]' : isQuestionnaire ? 'text-[#175022]' : 'text-[#072C0E]/50'
          }`} />
        </div>
        <span className={`min-w-0 flex-1 truncate text-[12.5px] ${isActive ? 'font-semibold' : 'font-medium'}`}>
          {tr ? item.tr : item.en}
        </span>
        {isAI && !isActive && (
          <span className="rounded-full bg-[#2ABD41]/10 px-1.5 py-px text-[8.5px] font-bold text-[#2ABD41]">
            AI
          </span>
        )}
        {isQuestionnaire && !isActive && (
          <span className="rounded-full bg-[#175022]/8 px-1.5 py-px text-[8.5px] font-bold text-[#175022]/70">
            ISO
          </span>
        )}
        {isActive && <ChevronRight className="h-3 w-3 shrink-0 opacity-60" />}
      </button>
    );
  }

  return (
    <>
      {/* ------------------- DESKTOP SIDEBAR ---------------------------- */}
      <aside
        aria-label={tr ? 'Ana gezinme' : 'Main navigation'}
        className={`
          fixed inset-y-0 left-0 z-50 w-[var(--app-sidebar-w)] bg-white
          border-r border-[#E6EDE7] transition-transform duration-300
          lg:static lg:translate-x-0
          ${sidebarOpen ? 'translate-x-0 shadow-[0_8px_40px_rgba(0,0,0,0.08)]' : '-translate-x-full'}
        `}
      >
        <div className="flex h-full flex-col">

          {/* Logo */}
          <div className="flex h-14 items-center justify-between border-b border-[#E6EDE7] px-4">
            <button
              onClick={() => navigate('dashboard')}
              className="flex min-w-0 items-center gap-2.5 max-lg:min-h-11"
            >
              <Image src="/carbonless.webp" alt="Carbonless" width={36} height={36} className="h-9 w-9 object-contain" />
              <span className="min-w-0 text-left leading-tight">
                <span className="block truncate text-[15px] font-bold tracking-tight text-[#0E2A14]">Carbonless</span>
                <span className="block truncate text-[10px] font-medium text-[#6B7A70]">{tr ? 'Karbon muhasebesi' : 'Carbon accounting'}</span>
              </span>
            </button>
            <button aria-label={tr ? 'Menüyü kapat' : 'Close menu'}
              onClick={closeSidebar}
              className="btn-icon btn-sm lg:hidden"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Nav */}
          <nav className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain px-2 py-2">
            {/* Dashboard section */}
            <div className="space-y-px">
              <p className="mb-0.5 px-1.5 text-[9.5px] font-bold uppercase tracking-[0.14em] text-[#072C0E]/35">
                {tr ? 'Kontrol Paneli' : 'Dashboard'}
              </p>
              {mainItems.filter(i => i.key !== 'ai_carbon').map(renderNavItem)}
            </div>

            {/* Data section */}
            <div className="space-y-px">
              <p className="mb-0.5 px-1.5 text-[9.5px] font-bold uppercase tracking-[0.14em] text-[#072C0E]/35">
                {tr ? 'Veri ve Raporlar' : 'Data & Reports'}
              </p>
              {dataItems.map(renderNavItem)}
            </div>

            {/* Management section */}
            <div className="space-y-px">
              <p className="mb-0.5 px-1.5 text-[9.5px] font-bold uppercase tracking-[0.14em] text-[#072C0E]/35">
                {tr ? 'Yönetim' : 'Management'}
              </p>
              {manageItems.map(renderNavItem)}
            </div>

            {/* Help section */}
            <div className="space-y-px">
              <p className="mb-0.5 px-1.5 text-[9.5px] font-bold uppercase tracking-[0.14em] text-[#072C0E]/35">
                {tr ? 'Yardım' : 'Help'}
              </p>
              {helpItems.map(renderNavItem)}
            </div>
          </nav>

          {/* Carbon AI card: a way into the assistant (shown when there is room) */}
          <div data-testid="sidebar-ai-card" className="mx-2 mb-2 hidden rounded-xl bg-[#0E2A14] p-3 text-white [@media(min-height:880px)]:block">
            <Sparkles className="h-3.5 w-3.5 text-[#51D766]" aria-hidden="true" />
            <p className="mt-1.5 text-[12px] font-semibold">{tr ? 'Carbon AI' : 'Carbon AI'}</p>
            <p className="mt-0.5 text-[11px] leading-4 text-white/65">
              {tr ? 'Envanterinizi açıklatın, azaltım fikirleri isteyin.' : 'Get your inventory explained and ask for reduction ideas.'}
            </p>
            <button type="button" onClick={() => window.dispatchEvent(new CustomEvent('carbonless:assistant', { detail: { open: true } }))}
              className="mt-2 w-full rounded-md bg-white px-2.5 py-1 max-lg:min-h-11 text-[11px] font-semibold text-[#0E2A14] transition hover:bg-[#F1FCF2]">
              {tr ? 'AI asistanı aç' : 'Open AI assistant'}
            </button>
          </div>

          {/* User footer */}
          <div className="shrink-0 border-t border-[#E6EDE7] p-2">
            <div className="mb-1 flex items-center gap-2 rounded-lg bg-[#F6FAF7] px-2 py-1.5">
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#072C0E] text-[11px] font-bold text-white">
                {user?.username?.[0]?.toUpperCase() || 'U'}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[12px] font-semibold leading-tight text-[#072C0E]" title={user?.username || undefined}>
                  {user?.username || (tr ? 'Kullanıcı' : 'User')}
                </p>
                <p className="truncate text-[10px] leading-tight text-[#072C0E]/45" title={user?.email || undefined}>{user?.email || ''}</p>
                {(user?.company_name || user?.role) && (
                  <p className="truncate text-[9.5px] font-semibold leading-tight text-[#1D9C31]" data-testid="sidebar-company">
                    {[user?.company_name, user?.role ? roleLabel(user.role, tr) : ''].filter(Boolean).join(' · ')}
                  </p>
                )}
              </div>
            </div>

            {/* Company switcher — only shown for users with access to more
                than one company (e.g. their own + one they were invited into) */}
            {companies.length > 1 && (
              <div className="relative mb-2">
                <button
                  onClick={() => setShowCompanyMenu(v => !v)}
                  className="flex w-full items-center gap-2 rounded-lg border border-[#DEFAE1] px-3 py-2 text-left transition hover:bg-[#F1FCF2]"
                >
                  <Building2 className="h-3.5 w-3.5 shrink-0 text-[#072C0E]/40" />
                  <span className="min-w-0 flex-1 truncate text-[11px] font-semibold text-[#072C0E]">
                    {currentCompany?.name || (tr ? 'Şirket seç' : 'Select company')}
                  </span>
                  <ChevronsUpDown className="h-3 w-3 shrink-0 text-[#072C0E]/30" />
                </button>

                {showCompanyMenu && (
                  <div className="absolute bottom-full left-0 z-10 mb-1 w-full rounded-lg border border-[#DEFAE1] bg-white py-1 shadow-lg">
                    {companies.map(c => (
                      <button
                        key={c.id}
                        onClick={() => handleSwitchCompany(c.id)}
                        disabled={switchingId !== null}
                        className="flex w-full items-center gap-2 px-3 py-2 text-left text-[11px] font-medium text-[#072C0E] transition hover:bg-[#F1FCF2] disabled:opacity-50"
                      >
                        {switchingId === c.id ? (
                          <Loader2 className="h-3 w-3 shrink-0 animate-spin text-[#072C0E]/40" />
                        ) : c.is_current ? (
                          <Check className="h-3 w-3 shrink-0 text-[#2ABD41]" />
                        ) : (
                          <span className="h-3 w-3 shrink-0" />
                        )}
                        <span className="min-w-0 flex-1 truncate">{c.name}</span>
                        <span className="shrink-0 text-[9px] uppercase text-[#072C0E]/30">{roleLabel(c.role, tr)}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            <button
              onClick={() => setShowLogoutConfirm(true)}
              className="flex h-7 max-lg:h-11 w-full items-center justify-center gap-1.5 rounded-md px-2 text-[11px] font-semibold text-red-500/80 transition hover:bg-red-50 hover:text-red-600"
            >
              <LogOut className="h-3 w-3" />
              {tr ? 'Çıkış' : 'Logout'}
            </button>
          </div>
        </div>
      </aside>

      {/* Sidebar backdrop (mobile only) */}
      {sidebarOpen && (
        <button
          type="button"
          aria-label={tr ? 'Kenar çubuğunu kapat' : 'Close sidebar'}
          onClick={closeSidebar}
          className="fixed inset-0 z-40 bg-black/20 backdrop-blur-sm lg:hidden"
        />
      )}

      {/* ------------------- MOBILE BOTTOM NAV -------------------------- */}
      <nav
        aria-label={tr ? 'Mobil gezinme' : 'Mobile navigation'}
        className="
          fixed bottom-0 left-0 right-0 z-40 [@media(max-height:480px)]:hidden
          border-t border-[#DEFAE1]
          bg-white/95 backdrop-blur-sm
          lg:hidden
        "
        style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
      >
        <div className="flex items-stretch">

          {BOTTOM_ITEMS.map((item) => {
            const Icon     = item.icon;
            const isActive = activeTab === item.key;
            const isAI     = item.key === 'ai_carbon';

            return (
              <button
                key={item.key}
                onClick={() => navigate(item.key)}
                aria-current={isActive ? 'page' : undefined}
                className={`
                  relative flex flex-1 flex-col items-center gap-0.5 py-2.5
                  transition-all duration-200
                  ${isActive ? '' : 'opacity-50 hover:opacity-80'}
                `}
              >
                {/* Active indicator */}
                {isActive && (
                  <span className={`absolute left-1/2 top-0 h-0.5 w-8 -translate-x-1/2 rounded-full ${
                    isAI ? 'bg-[#2ABD41]' : 'bg-[#072C0E]'
                  }`} />
                )}

                <div
                  className={`
                    flex items-center justify-center rounded-xl transition-all duration-200
                    ${isAI
                      ? `h-9 w-9 ${isActive
                          ? 'bg-[#2ABD41] shadow-md shadow-[#2ABD41]/25'
                          : 'bg-[#2ABD41]/10'}`
                      : `h-7 w-7 ${isActive ? 'bg-[#072C0E]/8' : ''}`
                    }
                  `}
                >
                  <Icon
                    className={`h-4 w-4 transition-all ${
                      isAI && isActive ? 'text-[#072C0E]'
                      : isAI ? 'text-[#2ABD41]'
                      : isActive ? 'text-[#072C0E]'
                      : 'text-[#072C0E]/40'
                    }`}
                  />
                </div>

                <span className={`text-[9px] font-bold leading-none tracking-wide ${
                  isActive ? 'text-[#072C0E]' : 'text-[#072C0E]/35'
                }`}>
                  {tr ? item.trS : item.enS}
                </span>
              </button>
            );
          })}

          {/* More button */}
          <button
            onClick={() => setSidebarOpen(true)}
            className={`
              relative flex flex-1 flex-col items-center gap-0.5 py-2.5 transition
              ${['settings', 'review', 'benchmark', 'how_it_works'].includes(activeTab) ? '' : 'opacity-50 hover:opacity-80'}
            `}
          >
            {['settings', 'review', 'benchmark', 'how_it_works'].includes(activeTab) && (
              <span className="absolute left-1/2 top-0 h-0.5 w-8 -translate-x-1/2 rounded-full bg-[#072C0E]" />
            )}
            <div className="flex h-7 w-7 items-center justify-center rounded-xl">
              <MoreHorizontal className={`h-4 w-4 ${
                ['settings', 'review', 'benchmark', 'how_it_works'].includes(activeTab) ? 'text-[#072C0E]' : 'text-[#072C0E]/40'
              }`} />
            </div>
            <span className={`text-[9px] font-bold leading-none tracking-wide ${
              ['settings', 'review', 'benchmark', 'how_it_works'].includes(activeTab) ? 'text-[#072C0E]' : 'text-[#072C0E]/35'
            }`}>
              {tr ? 'Daha' : 'More'}
            </span>
          </button>
        </div>
      </nav>

      {/* Logout confirm dialog */}
      <ConfirmDialog
        open={showLogoutConfirm}
        type="danger"
        title={tr ? 'Oturumu kapat' : 'Sign out'}
        message={tr
          ? 'Hesabınızdan çıkış yapılacak. Devam etmek istiyor musunuz?'
          : 'You will be signed out of your account. Do you want to continue?'}
        confirmText={tr ? 'Çıkış yap' : 'Sign out'}
        cancelText={tr ? 'İptal' : 'Cancel'}
        onConfirm={() => { setShowLogoutConfirm(false); onLogout(); }}
        onCancel={() => setShowLogoutConfirm(false)}
      />
    </>
  );
}
