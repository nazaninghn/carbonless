'use client';

import { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { useLanguage } from '@/lib/i18n/LanguageContext';
import { useDashboardData } from '@/lib/hooks/useDashboardData';
import DashboardSidebar from '@/components/dashboard/DashboardSidebar';
import DashboardHeader from '@/components/dashboard/DashboardHeader';
import CommandPalette from '@/components/dashboard/CommandPalette';
import { ToastProvider } from '@/components/ToastProvider';
import DashboardOverview from '@/components/dashboard/DashboardOverview';
import ReviewTab from '@/components/dashboard/ReviewTab';
import SettingsTab from '@/components/dashboard/SettingsTab';
import Image from 'next/image';
import { InventoryAssistant } from '@/components/dashboard/CarbonAIPage';
import QuestionnairePageTab from '@/components/dashboard/QuestionnairePageTab';
import CarbonAILauncher from '@/components/dashboard/CarbonAILauncher';
import LeaveWorkspaceGuard from '@/components/dashboard/LeaveWorkspaceGuard';
import ReportingTab from '@/components/dashboard/ReportingTab';
import EmissionsTab from '@/components/dashboard/EmissionsTab';
import { getPermissions } from '@/lib/permissions';
import ReductionTargetsTab from '@/components/dashboard/ReductionTargetsTab';
import BenchmarkTab from '@/components/dashboard/BenchmarkTab';
import HowItWorksTab from '@/components/dashboard/HowItWorksTab';
import ErrorBoundary from '@/components/ErrorBoundary';
import { api } from '@/lib/utils/api';
import { computeLocalSummaryFromFields } from '@/lib/carboniq/emission-factors';
import { openChat, OPEN_CHAT_EVENT } from '@/lib/openChat';
import { rememberedYear, rememberYear, defaultReportingYear, isReportingYear, tokenUserId } from '@/lib/activeYear';
import { inventoriesForYear, pickInventory, rememberedInventory, rememberInventory } from '@/lib/activeInventory';

function PreviewBanner({ tr }) {
  return (
    <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
      <span className="text-base shrink-0">👁</span>
      <div className="flex-1 min-w-0">
        <p className="text-[12px] font-bold text-amber-800">
          {tr ? 'Önizleme verisi gösteriliyor' : 'Showing chatbot preview data'}
        </p>
        <p className="text-[10.5px] text-amber-600/80 mt-0.5">
          {tr
            ? 'Chatbot\'ta girdiğiniz veriler  -  sunucuya henüz kaydedilmedi.'
            : 'Data you entered in the chatbot  -  not yet saved to the server.'}
        </p>
      </div>
      <a
        href="/dashboard/workspace"
        className="shrink-0 rounded-lg btn-dark px-3 py-1.5 text-[11px] font-bold transition whitespace-nowrap"
      >
        {tr ? 'Çalışma Alanı →' : 'Workspace →'}
      </a>
    </div>
  );
}

export default function DashboardPage() {
  const { t, language, changeLanguage } = useLanguage();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [activeTab, setActiveTab] = useState('dashboard');
  const [startupResolved, setStartupResolved] = useState(false);

  // Check startup mode from select page (client-only, after hydration)
  useEffect(() => {
    try {
      const mode = localStorage.getItem('carbonless_startup_mode');
      if (mode === 'ai') {
        setActiveTab('ai_carbon');
        localStorage.setItem('carbonless_active_tab', 'ai_carbon');
      } else if (mode === 'dashboard') {
        // Explicit choice on the select page always wins over a stale saved tab
        // (e.g. the user was last on the AI tab in a previous session).
        setActiveTab('dashboard');
        localStorage.setItem('carbonless_active_tab', 'dashboard');
      } else {
        const savedTab = localStorage.getItem('carbonless_active_tab');
        if (savedTab) setActiveTab(savedTab);
      }
      if (mode) localStorage.removeItem('carbonless_startup_mode');
    } catch {}
    setStartupResolved(true);
  }, []);

  // Remember the active tab so a page refresh stays where the user was
  useEffect(() => {
    if (!startupResolved) return;
    try { localStorage.setItem('carbonless_active_tab', activeTab); } catch {}
  }, [activeTab, startupResolved]);
  // The header's reporting year. Every change (the picker, an inventory being
  // filled, a deep link) is remembered per user; until the startup effect
  // below resolves it, the calendar year stands in.
  const [selectedYear, setSelectedYearState] = useState(() => new Date().getFullYear());
  const yearUserRef = useRef(null);
  const yearSettledRef = useRef(false);
  // The data below is loaded once the year is known: loading the calendar
  // year first and the real one after doubled every request of the page.
  const [yearReady, setYearReady] = useState(false);
  const setSelectedYear = useCallback((next) => {
    yearSettledRef.current = true;
    setYearReady(true);
    setSelectedYearState(prev => {
      const year = typeof next === 'function' ? next(prev) : next;
      if (typeof window !== 'undefined') rememberYear(yearUserRef.current, year, window.localStorage);
      return year;
    });
  }, []);

  // A link from an e-mail or notice ("/dashboard?tab=review",
  // "?tab=emissions&year=2025") opens that page, not whatever tab was open
  // last. The query is then dropped so a reload keeps the user's own choice.
  const DEEP_LINK_TABS = ['dashboard', 'questionnaire', 'emissions', 'review', 'reduction',
    'reporting', 'settings', 'benchmark', 'how_it_works', 'ai_carbon'];
  useEffect(() => {
    if (!startupResolved || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const tab = params.get('tab');
    const year = Number(params.get('year'));
    if (!tab && !year) return;
    if (tab && DEEP_LINK_TABS.includes(tab)) setActiveTab(tab);
    if (params.get('chat')) openChat(params.get('chat'));
    // "?tab=settings&section=security": open that part of Settings.
    if (tab === 'settings' && params.get('section')) {
      try { sessionStorage.setItem('carbonless_settings_section', params.get('section')); } catch { /* opens on Profile */ }
    }
    if (year >= 1990 && year <= new Date().getFullYear()) setSelectedYear(year);
    // Keep the entry's state (the router's, and the leave-guard's mark): only the query goes.
    window.history.replaceState(window.history.state, '', window.location.pathname);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startupResolved]);

  // Several inventories can share a reporting year, so the year alone does not say which one the
  // dashboard shows. The server lists them (GET /api/questionnaire/); the choice below is only a
  // preference (validated against that list) and every scoped request carries the inventory_id.
  const [inventoryReports, setInventoryReports] = useState([]);
  const [inventoriesLoaded, setInventoriesLoaded] = useState(false);
  const [inventoryChoice, setInventoryChoice] = useState(null);
  const loadInventories = useCallback(async () => {
    try {
      const res = await api.listReports();
      const data = res.ok ? await res.json() : null;
      if (data) setInventoryReports(Array.isArray(data.reports) ? data.reports : []);
    } catch { /* the previous list stays */ } finally {
      setInventoriesLoaded(true);
    }
  }, []);
  useEffect(() => { if (yearReady) loadInventories(); }, [yearReady, selectedYear, loadInventories]);
  const yearInventories = useMemo(
    () => inventoriesForYear(inventoryReports, selectedYear), [inventoryReports, selectedYear]);
  const selectedInventoryId = useMemo(() => pickInventory(
    inventoryReports, selectedYear, inventoryChoice,
    typeof window === 'undefined' ? null : rememberedInventory(yearUserRef.current, selectedYear, window.localStorage),
  ), [inventoryReports, selectedYear, inventoryChoice]);
  // The inventory the dashboard was showing disappeared (deleted elsewhere): say so and name what is
  // shown now, instead of switching without a word. Cleared when the user picks one.
  const [inventoryNotice, setInventoryNotice] = useState(null);
  const shownInventoryRef = useRef(null);
  useEffect(() => {
    if (!inventoriesLoaded) return;
    const prev = shownInventoryRef.current;
    const idOf = (r) => Number(r.report_id);
    if (prev && prev.year === selectedYear && prev.id !== selectedInventoryId
        && !inventoryReports.some(r => idOf(r) === prev.id)) {
      setInventoryNotice({
        title: prev.title,
        now: yearInventories.find(r => idOf(r) === selectedInventoryId)?.title || null,
      });
    }
    const cur = inventoryReports.find(r => idOf(r) === selectedInventoryId);
    shownInventoryRef.current = selectedInventoryId ? { id: selectedInventoryId, year: selectedYear, title: cur?.title || '' } : null;
  }, [inventoryReports, inventoriesLoaded, selectedInventoryId, selectedYear, yearInventories]);
  const changeInventory = useCallback((id) => {
    setInventoryNotice(null);
    setInventoryChoice(id);
    if (typeof window !== 'undefined') rememberInventory(yearUserRef.current, selectedYear, id, window.localStorage);
  }, [selectedYear]);

  // Data from hook
  const {
    user, summary, entries, factors, targets, customRequests,
    questionnaireProfile, unreadCount, facilityList, loading,
    setUnreadCount, fetchData,
  } = useDashboardData(yearReady && inventoriesLoaded ? selectedYear : null, selectedInventoryId);
  const perms = getPermissions(user);

  // Open on the year the user worked on last, else on their most recently
  // updated inventory's year — not on the calendar year, which showed a 2025
  // inventory's user empty 2026 pages after every refresh. The user is read
  // from the stored session (not the profile request), so the year is known
  // before the page's data is loaded.
  useEffect(() => {
    const userId = tokenUserId(window.localStorage);
    yearUserRef.current = userId;
    const deepLink = Number(new URLSearchParams(window.location.search).get('year'));
    if (yearSettledRef.current || isReportingYear(deepLink)) { setYearReady(true); return; }
    const remembered = rememberedYear(userId, window.localStorage);
    if (remembered) { setSelectedYearState(remembered); setYearReady(true); return; }
    api.listReports()
      .then(res => (res.ok ? res.json() : null))
      .then(data => {
        if (yearSettledRef.current || !data) return;
        const year = defaultReportingYear(data.reports);
        if (isReportingYear(year)) setSelectedYearState(year);
      })
      .catch(() => {})
      .finally(() => setYearReady(true));
  }, []);

  // loading = true only on first render; subsequent fetches use `refreshing`
  // so the page never flashes/flickers on refresh

  // Sync chatbot preview data → dashboard when no real backend data exists
  const [localSummary, setLocalSummary] = useState(null);
  useEffect(() => {
    if (loading) return;
    if (summary) {
      // Real backend data has arrived — the local preview is no longer needed
      // and would otherwise linger and show stale numbers on a future visit.
      setLocalSummary(null);
      try { localStorage.removeItem('ciq_preview_fields'); } catch {}
      return;
    }
    try {
      const raw = localStorage.getItem('ciq_preview_fields');
      if (!raw) return;
      setLocalSummary(computeLocalSummaryFromFields(JSON.parse(raw)));
    } catch {}
  }, [loading, summary]);
  const effectiveSummary = summary || localSummary;
  const isPreviewMode = !summary && !!localSummary;

  // Add Entry form (showAddForm shared with DashboardOverview)
  const [showAddForm, setShowAddForm] = useState(false);
  // Set by the command palette's "New reduction target"; the targets tab opens
  // its form and clears it.
  const [targetFormRequested, setTargetFormRequested] = useState(false);
  const [selectedCountry, setSelectedCountry] = useState('turkey');
  // Emission sources follow the company's headquarters: the Turkish factor
  // set for a company in Turkey, the global set (country grids, DEFRA travel
  // factors…) for one based elsewhere. `companyCountry` (ISO code) also puts
  // that country's own grid first in the electricity list.
  const [companyCountry, setCompanyCountry] = useState('');
  useEffect(() => {
    let cancelled = false;
    api.getCompanyDetail()
      .then(res => (res.ok ? res.json() : null))
      .then(data => {
        if (cancelled || !data) return;
        const code = String(data.country_of_headquarters || '').trim().toUpperCase();
        const turkish = !code || ['TR', 'TUR', 'TURKEY', 'TÜRKIYE', 'TÜRKİYE', 'TURKIYE'].includes(code);
        setCompanyCountry(code);
        setSelectedCountry(turkish ? 'turkey' : 'global');
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  // AI mode ('ai_carbon'): a full-screen view, without the dashboard's
  // sidebar, of the Carbon Inventory with the AI assistant docked beside it
  // (open on entry). Inside the dashboard, the Karbon Envanteri tab has the
  // same assistant as a drawer.
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [assistantPrefill, setAssistantPrefill] = useState(null);
  // true while an inventory's questionnaire is open in AI mode: the mode's own header (logo, AI Analyzer / Dashboard
  // switch, language, user) is then taken out of the layout so the workspace gets the whole screen.
  const [inQuestionnaire, setInQuestionnaire] = useState(false);
  // Closed by default: the chat opens from the floating Carbon AI button (or from
  // a link/event that asks for it). It floats over every dashboard section and
  // stays open (and keeps its conversation) while the user moves between them.
  // A link to one chat (the support team's answer) opens the assistant.
  useEffect(() => {
    const open = () => { setActiveTab('ai_carbon'); setTimeout(() => setAssistantOpen(true), 0); };
    window.addEventListener(OPEN_CHAT_EVENT, open);
    return () => window.removeEventListener(OPEN_CHAT_EVENT, open);
  }, []);

  // Events from the inventory and its pages: open the assistant (with an
  // optional message start) or switch tab.
  useEffect(() => {
    function handleAssistant(e) {
      const text = e.detail?.prefill;
      if (text) setAssistantPrefill({ text, key: Date.now() });
      setActiveTab(prev => (prev === 'questionnaire' || prev === 'ai_carbon' ? prev : 'questionnaire'));
      setAssistantOpen(e.detail?.open !== false);
    }
    function handleNavigate(e) {
      const tab = e.detail?.tab;
      if (tab) setActiveTab(tab);
      // Open the reports on the inventory's own reporting year, not whatever
      // year the header happened to show.
      const year = Number(e.detail?.year);
      if (year) setSelectedYear(year);
    }
    // Filling an inventory: the dashboard follows that inventory's year, so
    // each answer shows up in the totals as it is saved.
    function handleEmissionsUpdated(e) {
      const year = Number(e.detail?.year);
      if (e.detail?.source === 'inventory' && year >= 1990 && year <= new Date().getFullYear()) {
        setSelectedYear(year);
        if (e.detail?.inventoryId) changeInventoryRef.current?.(Number(e.detail.inventoryId), year);
      }
      // An inventory deleted, renamed or progressed: the list (and so the choice) is read again.
      loadInventoriesRef.current?.();
    }
    window.addEventListener('carbonless:assistant', handleAssistant);
    window.addEventListener('carboniq-navigate', handleNavigate);
    window.addEventListener('carbonless:emissions-updated', handleEmissionsUpdated);
    // An inventory started or opened: its year becomes the dashboard's.
    function handleActiveInventory(e) {
      const year = Number(e.detail?.year);
      if (year >= 1990 && year <= new Date().getFullYear()) setSelectedYear(year);
      if (e.detail?.inventoryId) changeInventoryRef.current?.(Number(e.detail.inventoryId), year);
      loadInventoriesRef.current?.();
    }
    window.addEventListener('carbonless:active-inventory', handleActiveInventory);
    return () => {
      window.removeEventListener('carbonless:active-inventory', handleActiveInventory);
      window.removeEventListener('carbonless:emissions-updated', handleEmissionsUpdated);
      window.removeEventListener('carbonless:assistant', handleAssistant);
      window.removeEventListener('carboniq-navigate', handleNavigate);
    };
  }, [setSelectedYear]);

  // The event handlers above are registered once; they reach the current functions through refs.
  const changeInventoryRef = useRef(null);
  const loadInventoriesRef = useRef(null);
  changeInventoryRef.current = (id, year) => {
    setInventoryChoice(id);
    if (typeof window !== 'undefined') rememberInventory(yearUserRef.current, year, id, window.localStorage);
  };
  loadInventoriesRef.current = loadInventories;

  const handleLogout = useCallback(() => {
    api.logout();
  }, []);
  // The leave dialog's Log Out: if the logout request fails, the user stays signed in and is told so.
  const handleLeaveLogout = useCallback(() => api.logout({ strict: true }), []);

  // Don't render anything until startup mode is resolved (prevents flash)
  if (!startupResolved) {
    return (
      <div className="min-h-screen bg-[#F5F5F5] flex items-center justify-center">
        <div className="h-6 w-6 rounded-full border-2 border-[#2ABD41] border-t-transparent animate-spin" />
      </div>
    );
  }

  // Every company membership was switched off by an admin: no workspace to
  // show, so say so instead of an empty dashboard whose buttons all fail.
  if (user?.access_revoked) {
    const tr = language === 'tr';
    return (
      <div className="min-h-screen bg-[#F1FCF2] flex items-center justify-center p-4 text-[#072C0E]">
        <div role="alert" className="w-full max-w-md rounded-3xl border border-[#072C0E]/10 bg-white p-8 text-center shadow-sm">
          <h1 className="text-lg font-bold">{tr ? 'Şirket erişiminiz kapatıldı' : 'Your company access was turned off'}</h1>
          <p className="mt-3 text-sm leading-6 text-[#072C0E]/60">
            {tr
              ? 'Şirketinizin yöneticisi hesabınızı ekipte devre dışı bıraktı; şu an verileri göremez veya giremezsiniz. Erişiminizin yeniden açılması için şirket sahibi ya da yöneticinizle iletişime geçin.'
              : "Your company's admin has deactivated your account in the team, so you can't see or enter data right now. Contact your company owner or admin to get access again."}
          </p>
          <p className="mt-2 text-xs text-[#072C0E]/45">{user.email}</p>
          <button onClick={handleLogout} className="mt-6 rounded-full btn-dark px-6 py-2.5 text-sm font-bold">
            {tr ? 'Çıkış yap' : 'Sign out'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <ToastProvider language={language}>
    <div className="dashboard-android-fix h-screen overflow-hidden bg-[#F4F7F4] text-[#072C0E] flex font-inter">
      {/* First Tab stop: jump past the sidebar and header (17 stops) to the
          page content. Shown only while focused. */}
      <a href="#main-content"
        onClick={(e) => { e.preventDefault(); document.getElementById('main-content')?.focus(); }}
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[300] focus:rounded-full focus:bg-[#072C0E] focus:px-4 focus:py-2 focus:text-sm focus:font-bold focus:text-white">
        {language === 'tr' ? 'İçeriğe geç' : 'Skip to content'}
      </a>
      {/* Sidebar */}
      <DashboardSidebar
        language={language}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        user={user}
        sidebarOpen={sidebarOpen}
        setSidebarOpen={setSidebarOpen}
        onLogout={handleLogout}
      />

      {/* Main */}
      <div className="min-w-0 max-w-full flex-1 flex flex-col min-h-0">
        <DashboardHeader
          language={language}
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          selectedYear={selectedYear}
          setSelectedYear={setSelectedYear}
          yearInventories={yearInventories}
          selectedInventoryId={selectedInventoryId}
          onInventoryChange={changeInventory}
          selectedCountry={selectedCountry}
          setSelectedCountry={setSelectedCountry}
          unreadCount={unreadCount}
          setUnreadCount={setUnreadCount}
          setSidebarOpen={setSidebarOpen}
          onLanguageChange={changeLanguage}
          user={user}
        />

        <main id="main-content" tabIndex={-1} className={`w-full min-w-0 max-w-full flex-1 min-h-0 overflow-y-auto overflow-x-hidden outline-none ${
          `p-3 sm:p-3.5 lg:p-4 lg:pb-4 ${activeTab === 'questionnaire' ? 'pb-40 sm:pb-40 max-lg:[@media(max-height:640px)]:pb-[5.25rem]' : 'pb-24 sm:pb-24'} max-lg:[@media(max-height:480px)]:!pb-3`
        }`}>
          {inventoryNotice && (
            <div role="status" className="mx-auto mb-3 flex w-full max-w-[1380px] items-start justify-between gap-3 rounded-2xl border border-[#F5C26B]/60 bg-[#FFF8E6] px-4 py-3 text-[13px] text-[#6B4A00]">
              <span>
                {language === 'tr'
                  ? `“${inventoryNotice.title || 'Envanter'}” artık yok (başka bir yerde silinmiş olabilir). ${inventoryNotice.now ? `Şimdi “${inventoryNotice.now}” gösteriliyor; başka bir envanter için üstteki seçiciyi kullanın.` : 'Bu yıl için envanter kalmadı.'}`
                  : `“${inventoryNotice.title || 'The inventory'}” no longer exists (it may have been deleted elsewhere). ${inventoryNotice.now ? `Now showing “${inventoryNotice.now}”; use the selector at the top to choose another.` : 'No inventory is left for this year.'}`}
              </span>
              <button type="button" aria-label={language === 'tr' ? 'Kapat' : 'Dismiss'} onClick={() => setInventoryNotice(null)} className="shrink-0 font-bold text-[#6B4A00]/60 hover:text-[#6B4A00]">×</button>
            </div>
          )}
          {/* Slim top bar  -  only on very first load, no layout shift */}
          {loading && (
            <div className="fixed top-0 left-0 right-0 z-[100] h-[2px] overflow-hidden bg-[#2ABD41]/15">
              <div className="h-full animate-[shimmer_1s_ease-in-out_infinite] bg-[#2ABD41] rounded-full" style={{ width: '40%' }} />
            </div>
          )}
          <div className="mx-auto w-full min-w-0 max-w-[1560px] h-full flex flex-col min-h-0 overflow-x-clip">

          {/* ===== DASHBOARD TAB ===== */}
          {activeTab === 'dashboard' && (
            <ErrorBoundary language={language}>
              {loading ? (
                <div className="flex min-h-[50vh] items-center justify-center">
                  <div className="h-6 w-6 rounded-full border-2 border-[#2ABD41] border-t-transparent animate-spin" />
                </div>
              ) : (
                <>
                  {isPreviewMode && <PreviewBanner tr={language === 'tr'} />}
                  <DashboardOverview
                    language={language}
                    selectedYear={selectedYear}
                    summary={effectiveSummary}
                    entries={entries}
                    targets={targets}
                    facilityList={facilityList}
                    questionnaireProfile={questionnaireProfile}
                    setActiveTab={setActiveTab}
                    setShowAddForm={setShowAddForm}
                    onYearChange={setSelectedYear}
                    canApprove={perms.canApprove}
                    canEdit={perms.canEdit}
                    member={user}
                    inventory={yearInventories.find(r => Number(r.report_id) === Number(selectedInventoryId)) || null}
                    inventoryId={selectedInventoryId}
                    yearInventoryCount={yearInventories.length}
                  />
                </>
              )}
            </ErrorBoundary>
          )}

          {/* ===== QUESTIONNAIRE TAB ===== */}
          {activeTab === 'questionnaire' && (
            <ErrorBoundary language={language}>
              <QuestionnairePageTab language={language} />
            </ErrorBoundary>
          )}

          {/* ===== EMISSIONS TAB ===== */}
          {activeTab === 'emissions' && (
            <ErrorBoundary language={language}>
              <EmissionsTab
                language={language}
                selectedYear={selectedYear}
                selectedCountry={selectedCountry}
                companyCountry={companyCountry}
                entries={entries}
                factors={factors}
                facilityList={facilityList}
                customRequests={customRequests}
                currentUsername={user?.username}
                canApprove={perms.canApprove}
                questionnaireProfile={questionnaireProfile}
                showAddForm={showAddForm}
                setShowAddForm={setShowAddForm}
                setActiveTab={setActiveTab}
                fetchData={fetchData}
                canEdit={perms.canEdit}
                yearsWithData={effectiveSummary?.years_with_data ?? []}
                unassignedRecords={effectiveSummary?.unassigned_records ?? null}
                factorStandard={effectiveSummary?.factor_standard ?? ''}
                offStandardNotes={effectiveSummary?.off_standard_notes ?? []}
                onYearChange={setSelectedYear}
              />
            </ErrorBoundary>
          )}

          {/* ===== REVIEW TAB ===== */}
          {activeTab === 'review' && (
            <ErrorBoundary language={language}>
              <ReviewTab language={language} fetchData={fetchData} canApprove={perms.canApprove} canEdit={perms.canEdit} />
            </ErrorBoundary>
          )}

          {/* ===== REDUCTION TARGETS TAB ===== */}
          {activeTab === 'reduction' && (
            <ErrorBoundary language={language}>
              <ReductionTargetsTab
                language={language}
                targets={targets}
                summary={effectiveSummary}
                fetchData={fetchData}
                canEdit={perms.canApprove}
                selectedYear={selectedYear}
                onYearChange={setSelectedYear}
                formRequested={targetFormRequested}
                onFormRequestHandled={() => setTargetFormRequested(false)}
              />
            </ErrorBoundary>
          )}

          {/* ===== REPORTING TAB ===== */}
          {activeTab === 'reporting' && (
            <ErrorBoundary language={language}>
              <ReportingTab language={language} selectedYear={selectedYear} inventoryId={selectedInventoryId} onYearChange={setSelectedYear} summary={effectiveSummary} entries={entries} targets={targets} questionnaireProfile={questionnaireProfile} />
            </ErrorBoundary>
          )}

          {/* ===== SETTINGS TAB ===== */}
          {activeTab === 'settings' && (
            <ErrorBoundary language={language}>
              <SettingsTab language={language} user={user} fetchData={fetchData} />
            </ErrorBoundary>
          )}

          {/* ===== BENCHMARK TAB ===== */}
          {activeTab === 'benchmark' && (
            <ErrorBoundary language={language}>
              <BenchmarkTab
                language={language}
                summary={effectiveSummary}
                questionnaireProfile={questionnaireProfile}
              />
            </ErrorBoundary>
          )}

          {/* ===== HOW IT WORKS TAB ===== */}
          {activeTab === 'how_it_works' && (
            <ErrorBoundary language={language}>
              <HowItWorksTab language={language} setActiveTab={setActiveTab} perms={perms} />
            </ErrorBoundary>
          )}

          </div>
        </main>
      </div>

      {/* ===== AI MODE  -  the inventory, full screen; Carbon AI is the floating button ===== */}
      {activeTab === 'ai_carbon' && (
        <div className="fixed inset-0 z-[85] flex flex-col bg-green-50">
          {/* `hidden` (display: none) takes the header out of the layout while the questionnaire is open, so the workspace below
              (flex-1) really grows into its 68px; it is back as soon as the user returns to My Inventories. */}
          <div data-testid="ai-mode-header" className={`${inQuestionnaire ? 'hidden' : 'flex'} h-[68px] shrink-0 items-center justify-between gap-2 border-b border-white/70 bg-white/75 px-3 shadow-[0_1px_0_rgba(7,44,14,0.04)] backdrop-blur-xl sm:px-6`}>
            <div className="flex min-w-0 items-center gap-2.5">
              <Image src="/carbonless.webp" alt="Carbonless" width={36} height={36} className="h-9 w-9 object-contain" />
              <span className="hidden text-[15px] font-bold text-[#175022] sm:inline">Carbonless AI</span>
            </div>
            <div className="flex items-center gap-0.5 rounded-full border border-white/80 bg-smoke/80 p-1">
              <span className="rounded-full bg-primary px-3.5 py-1.5 text-[12px] font-semibold text-[#072C0E] shadow-sm sm:px-6 sm:text-[13px]">
                {language === 'tr' ? 'AI Hesaplayıcı' : 'AI Analyzer'}
              </span>
              <button
                onClick={() => setActiveTab('dashboard')}
                className="rounded-full px-3.5 py-1.5 text-[12px] font-semibold text-[#072C0E]/50 transition hover:bg-white/80 hover:text-[#072C0E] sm:px-6 sm:text-[13px]"
              >
                {language === 'tr' ? 'Kontrol Paneli' : 'Dashboard'}
              </button>
            </div>
            <div className="flex shrink-0 items-center gap-2 sm:gap-3">
              {/* Language toggle — top-right, so you don't have to switch to the
                  Dashboard tab to change the language. Uses the shared context. */}
              <div className="flex items-center gap-0.5 rounded-full border border-white/80 bg-smoke/80 p-0.5">
                {['tr', 'en'].map(l => (
                  <button
                    key={l}
                    type="button"
                    onClick={() => changeLanguage(l)}
                    aria-pressed={language === l}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide transition sm:px-3 sm:py-1.5 ${
                      language === l ? 'bg-white text-[#175022] shadow-sm' : 'text-[#072C0E]/40 hover:text-[#072C0E]'
                    }`}
                  >
                    {l}
                  </button>
                ))}
              </div>
              {user && (
                <div className="hidden items-center gap-2 sm:flex">
                  <span aria-hidden="true" className="flex h-9 w-9 items-center justify-center rounded-full bg-primary text-[12px] font-bold text-[#072C0E]">
                    {(`${user.first_name || ''} ${user.last_name || ''}`.trim() || user.username || user.email || '?')
                      .split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase()}
                  </span>
                  <span className="hidden max-w-[140px] truncate text-[13px] font-medium text-[#072C0E]/70 lg:inline">
                    {`${user.first_name || ''} ${user.last_name || ''}`.trim() || user.username}
                  </span>
                </div>
              )}
            </div>
          </div>
          <div className="flex min-h-0 flex-1">
            <div className={`flex min-w-0 flex-1 flex-col overflow-y-auto px-3 pb-[84px] sm:px-6 sm:pb-6 ${inQuestionnaire ? 'pt-3 sm:pt-4' : 'pt-3 sm:pt-5'}`}>
              <ErrorBoundary language={language}>
                <QuestionnairePageTab language={language} onWorkspaceChange={setInQuestionnaire} />
              </ErrorBoundary>
            </div>
          </div>
        </div>
      )}

      {/* ===== CARBON AI  -  one assistant: a floating panel over every dashboard
          section, opened from the round button. Kept mounted while closed so the
          conversation is not lost. ===== */}
      <ErrorBoundary language={language}>
        <InventoryAssistant
          floating
          open={assistantOpen}
          onClose={() => setAssistantOpen(false)}
          prefill={assistantPrefill}
          language={language}
          summary={effectiveSummary}
          entries={entries}
          targets={targets}
          fetchData={fetchData}
          inventoryId={selectedInventoryId}
        />
      </ErrorBoundary>
      <CarbonAILauncher
        open={assistantOpen}
        onToggle={() => setAssistantOpen(v => !v)}
        language={language}
        className={`${activeTab === 'ai_carbon' ? 'bottom-5' : 'bottom-20 lg:bottom-5'} max-lg:[@media(max-height:480px)]:!bottom-3 ${activeTab === 'questionnaire' ? 'max-lg:[@media(max-height:640px)]:hidden' : ''}`}
      />

      {/* Browser Back on the Dashboard or the AI Analyzer asks "Do you want to leave?" (Stay / Log Out). */}
      <LeaveWorkspaceGuard language={language} onLogout={handleLeaveLogout} />

      {/* Command Palette ⌘K */}
      <CommandPalette
        language={language}
        setActiveTab={setActiveTab}
        entries={entries}
        setShowAddForm={setShowAddForm}
        onAddTarget={() => setTargetFormRequested(true)}
        canEdit={perms.canEdit}
      />
    </div>
    </ToastProvider>
  );
}
