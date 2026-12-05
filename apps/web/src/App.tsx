import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  APP_INFO,
  I18N_DICTIONARY,
  NEPRA_DATA,
  runHaqGuardAudit,
  type BillAuditInput,
  type SupportedLocale
} from '@haqguard/core';
import {
  Accessibility,
  Calculator,
  Check,
  ChevronDown,
  CloudSun,
  Compass,
  FileText,
  FolderArchive,
  Languages,
  MonitorSmartphone,
  Scale,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  WifiOff
} from 'lucide-react';
import { BdiNum } from './components/Bdi.js';
import { BillAuditorView } from './components/BillAuditorView.js';
import { CddShieldView } from './components/CddShieldView.js';
import { CsmToolsView } from './components/CsmToolsView.js';
import { DevicePreviewShell } from './components/DevicePreviewShell.js';
import { EventFirewallView } from './components/EventFirewallView.js';
import { HeroBanner } from './components/HeroBanner.js';
import { HumanApprovalDialog } from './components/HumanApprovalDialog.js';
import { JudgeTourBanner } from './components/JudgeTourBanner.js';
import { ParentModeView } from './components/ParentModeView.js';
import { VaultAndPacketView } from './components/VaultAndPacketView.js';
import type { StampedMeterProof } from './lib/photoStamper.js';
import { BILL_PRESETS } from './lib/presets.js';
import {
  createDexieVaultAdapter,
  createVaultService,
  type VaultCaseRecord,
  type VaultCaseStatus,
  type VaultStorageAdapter
} from './lib/vault.js';

export type AppTab = 'audit' | 'cdd' | 'firewall' | 'csm' | 'vault';

export default function App({ vaultAdapter }: { vaultAdapter?: VaultStorageAdapter } = {}) {
  const [locale, setLocale] = useState<SupportedLocale>('en');
  const [sunlight, setSunlight] = useState(false);
  const [parentMode, setParentMode] = useState(false);
  const [activeTab, setActiveTab] = useState<AppTab>('audit');
  const [input, setInput] = useState<BillAuditInput>(BILL_PRESETS[0]!.input);

  const [stampedPhoto, setStampedPhoto] = useState<StampedMeterProof | null>(null);
  const [approvedSealCode, setApprovedSealCode] = useState<string | null>(null);
  const [approvalDialogOpen, setApprovalDialogOpen] = useState(false);
  const [approvalBusy, setApprovalBusy] = useState(false);

  const [vaultCases, setVaultCases] = useState<VaultCaseRecord[]>([]);
  const [tourStep, setTourStep] = useState<number | null>(null);
  const [clearCount, setClearCount] = useState(0);
  const [previewRequested, setPreviewRequested] = useState(false);
  const [previewNonce, setPreviewNonce] = useState(0);
  const [toolsMenuOpen, setToolsMenuOpen] = useState(false);

  const { isPreviewParam, isPreviewFrame } = useMemo(() => {
    if (typeof window === 'undefined') {
      return { isPreviewParam: false, isPreviewFrame: false };
    }
    const params = new URLSearchParams(window.location.search);
    return {
      isPreviewParam: params.get('preview') === '1',
      isPreviewFrame: params.get('previewFrame') === '1'
    };
  }, []);

  const mainShellRef = useRef<HTMLDivElement | null>(null);
  const approvalInFlightRef = useRef(false);
  const toolsMenuRef = useRef<HTMLDivElement | null>(null);
  const toolsMenuBtnRef = useRef<HTMLButtonElement | null>(null);
  const vaultService = useMemo(
    () => createVaultService(vaultAdapter ?? createDexieVaultAdapter()),
    [vaultAdapter]
  );

  const refreshVault = useCallback(async () => {
    try {
      const list = await vaultService.listCases();
      setVaultCases(list);
    } catch {
      // Ignore IndexedDB unavailability in constrained headless views
    }
  }, [vaultService]);

  useEffect(() => {
    void refreshVault();
  }, [refreshVault]);

  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = locale === 'ur' ? 'rtl' : 'ltr';
  }, [locale]);

  useEffect(() => {
    if (sunlight) {
      document.documentElement.setAttribute('data-contrast', 'sunlight');
    } else {
      document.documentElement.removeAttribute('data-contrast');
    }
  }, [sunlight]);

  useEffect(() => {
    if (!toolsMenuOpen) return;
    function handlePointerDown(event: PointerEvent) {
      const target = event.target;
      if (target instanceof Node && toolsMenuRef.current && !toolsMenuRef.current.contains(target)) {
        setToolsMenuOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setToolsMenuOpen(false);
        toolsMenuBtnRef.current?.focus();
      }
    }
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [toolsMenuOpen]);

  const prelimAudit = useMemo(
    () => runHaqGuardAudit(input, { highContrast: sunlight }),
    [input, sunlight]
  );
  const isHumanApproved =
    approvedSealCode !== null &&
    approvedSealCode === prelimAudit.sealCode &&
    !prelimAudit.complaintGate.complaintLocked;

  const audit = useMemo(
    () => runHaqGuardAudit(input, { humanApproved: isHumanApproved, highContrast: sunlight }),
    [input, isHumanApproved, sunlight]
  );

  const isUrdu = locale === 'ur';
  const t = I18N_DICTIONARY[locale];

  const switchTab = useCallback((nextTab: AppTab) => {
    const doc = document as Document & {
      startViewTransition?: (callback: () => void) => void;
    };
    if (typeof doc.startViewTransition === 'function') {
      doc.startViewTransition(() => {
        setActiveTab(nextTab);
      });
    } else {
      setActiveTab(nextTab);
    }
  }, []);

  const focusUnitsInput = useCallback(() => {
    const el = document.getElementById('units-input');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.focus();
    }
  }, []);

  function handleOpenApprovalGate() {
    if (audit.complaintGate.complaintLocked) return;
    setApprovalDialogOpen(true);
  }

  async function handleConfirmApproval() {
    if (approvalInFlightRef.current) return;
    approvalInFlightRef.current = true;
    setApprovalBusy(true);
    try {
      await vaultService.saveApprovedCaseIdempotently({
        audit: prelimAudit,
        input,
        stampedPhotoSha256: stampedPhoto?.sha256Hex,
        stampedPhotoDataUrl: stampedPhoto?.pngDataUrl
      });
      setApprovedSealCode(prelimAudit.sealCode);
      setApprovalDialogOpen(false);
      setActiveTab('vault');
      await refreshVault();
    } finally {
      approvalInFlightRef.current = false;
      setApprovalBusy(false);
    }
  }

  async function handleUpdateCaseStatus(sealCode: string, status: VaultCaseStatus) {
    await vaultService.updateStatus(sealCode, status);
    await refreshVault();
  }

  function handleLoadCase(record: VaultCaseRecord) {
    setInput(record.input);
    setApprovedSealCode(record.sealCode);
    setParentMode(false);
    setActiveTab('vault');
  }

  async function handleImportBackup(rawJson: string): Promise<number> {
    const count = await vaultService.importBackupJson(rawJson);
    await refreshVault();
    return count;
  }

  async function handleClearAndExit() {
    await vaultService.clearAndWipeAll();
    setStampedPhoto(null);
    setApprovedSealCode(null);
    setApprovalDialogOpen(false);
    setParentMode(false);
    setTourStep(null);
    setToolsMenuOpen(false);
    setInput(BILL_PRESETS[0]!.input);
    setActiveTab('audit');
    setVaultCases([]);
    setClearCount((c) => c + 1);
  }

  function handleSelectTourStep(idx: number) {
    setTourStep(idx);
    if (idx === 0) {
      setParentMode(false);
      setInput(BILL_PRESETS[0]!.input);
      setActiveTab('audit');
    } else if (idx === 1) {
      setParentMode(false);
      setInput(BILL_PRESETS[1]!.input);
      setActiveTab('firewall');
    } else if (idx === 2) {
      setParentMode(false);
      setActiveTab('cdd');
    } else if (idx === 3) {
      setParentMode(true);
    }
  }

  const navItems: Array<{ id: AppTab; label: string; icon: typeof Calculator }> = [
    { id: 'audit', label: t.tabAudit, icon: Calculator },
    { id: 'cdd', label: t.tabCdd, icon: CloudSun },
    { id: 'firewall', label: t.tabFirewall, icon: Scale },
    { id: 'csm', label: t.tabCsmTools, icon: FileText },
    { id: 'vault', label: t.tabVault, icon: FolderArchive }
  ];

  const guidedSteps: Array<{
    num: string;
    tab: AppTab;
    label: string;
  }> = [
    { num: '01', tab: 'audit', label: t.guidedStep1 },
    { num: '02', tab: 'cdd', label: t.guidedStep2 },
    { num: '03', tab: 'vault', label: t.guidedStep3 }
  ];

  const guidedStepIndex =
    activeTab === 'audit' ? 0 : activeTab === 'vault' ? 2 : 1;

  const hasActiveHeaderTool = sunlight || tourStep !== null;

  return (
    <>
      {!isPreviewFrame && (previewRequested || isPreviewParam) && (
        <DevicePreviewShell key={previewNonce} initialOpen />
      )}
      <div ref={mainShellRef} className="min-h-screen overflow-x-hidden px-2.5 py-3 sm:px-6 sm:py-4">
        <div className="mx-auto max-w-6xl space-y-4">
          {/* Uncluttered Sticky Glass Header */}
          <header className="hg-glass-header no-print sticky top-2 z-30 flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-3 py-2 sm:top-3 sm:gap-4 sm:px-5 sm:py-3">
            <div className="flex min-w-0 items-center gap-2 sm:gap-3">
              <div className="hg-accent flex h-8 w-8 shrink-0 items-center justify-center rounded-xl shadow-sm sm:h-11 sm:w-11">
                <ShieldCheck className="h-5 w-5 sm:h-6 sm:w-6" aria-hidden="true" />
              </div>
              <div className="min-w-0 text-start">
                <div className="flex items-center gap-2">
                  <h1 className="truncate text-sm font-extrabold tracking-tight sm:text-xl">
                    {isUrdu ? (
                      APP_INFO.urduName
                    ) : (
                      <>
                        <span>{APP_INFO.name}</span>{' '}
                        <span className="hidden sm:inline font-urdu-ui text-sm font-bold hg-muted">
                          ({APP_INFO.urduName})
                        </span>
                      </>
                    )}
                  </h1>
                  <span className="hg-accent-soft hidden lg:inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold">
                    <WifiOff className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span>{t.offlineReadyBadge}</span>
                  </span>
                </div>
                <p className="hidden sm:block truncate text-xs hg-muted">
                  {t.appSubtitle} • <BdiNum>{NEPRA_DATA.meta.sro}</BdiNum>
                </p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1 sm:gap-2">
              <button
                type="button"
                data-testid="parent-mode-toggle"
                onClick={() => setParentMode((prev) => !prev)}
                className={`inline-flex min-h-[44px] items-center gap-1 rounded-full border px-2.5 py-2 text-[11px] font-extrabold transition sm:gap-1.5 sm:px-3.5 sm:text-xs ${
                  parentMode ? 'hg-accent border-transparent' : 'hg-surface-alt hover:border-indigo-500'
                }`}
              >
                <Accessibility className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" aria-hidden="true" />
                <span className={isUrdu ? 'font-urdu-ui' : ''}>{t.toggleParentMode}</span>
              </button>

              <button
                type="button"
                data-testid="language-toggle"
                onClick={() => setLocale((prev) => (prev === 'en' ? 'ur' : 'en'))}
                className="hg-surface-alt inline-flex min-h-[44px] items-center gap-1 rounded-full border px-2.5 py-2 text-[11px] font-extrabold transition hover:border-indigo-500 sm:gap-1.5 sm:px-3.5 sm:text-xs"
              >
                <Languages className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" aria-hidden="true" />
                <span>{t.toggleLanguage}</span>
              </button>

              {/* Grouped Tools/View Menu (items kept mounted via CSS hidden for reliable DOM queries) */}
              <div ref={toolsMenuRef} className="relative">
                <button
                  ref={toolsMenuBtnRef}
                  type="button"
                  data-testid="header-tools-menu-btn"
                  aria-expanded={toolsMenuOpen}
                  aria-haspopup="menu"
                  aria-controls="header-tools-panel"
                  aria-label={t.headerToolsAriaLabel}
                  onClick={() => setToolsMenuOpen((prev) => !prev)}
                  className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-full border px-2.5 py-2 text-[11px] font-extrabold transition sm:px-3.5 sm:text-xs ${
                    toolsMenuOpen || hasActiveHeaderTool
                      ? 'hg-accent border-transparent'
                      : 'hg-surface-alt hover:border-indigo-500'
                  }`}
                >
                  <SlidersHorizontal className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className={`hidden sm:inline ${isUrdu ? 'font-urdu-ui' : ''}`}>
                    {t.headerToolsMenu}
                  </span>
                  {hasActiveHeaderTool && (
                    <span
                      aria-hidden="true"
                      className="h-2 w-2 shrink-0 rounded-full bg-amber-400"
                    />
                  )}
                  <ChevronDown
                    className={`hidden h-3.5 w-3.5 shrink-0 transition-transform sm:inline ${
                      toolsMenuOpen ? 'rotate-180' : ''
                    }`}
                    aria-hidden="true"
                  />
                </button>

                <div
                  id="header-tools-panel"
                  data-testid="header-tools-panel"
                  role="menu"
                  aria-label={t.headerToolsAriaLabel}
                  className={
                    toolsMenuOpen
                      ? 'hg-surface absolute end-0 top-full z-40 mt-2 flex w-56 flex-col gap-1.5 rounded-2xl border-2 p-2 shadow-xl'
                      : 'hidden'
                  }
                >
                  <button
                    type="button"
                    role="menuitem"
                    data-testid="sunlight-toggle"
                    onClick={() => {
                      setSunlight((prev) => !prev);
                      setToolsMenuOpen(false);
                    }}
                    className={`inline-flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-start text-xs font-extrabold transition ${
                      sunlight
                        ? 'hg-accent border-transparent'
                        : 'hg-surface-alt hover:border-indigo-500'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2">
                      <Sun className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className={isUrdu ? 'font-urdu-ui' : ''}>{t.toggleSunlight}</span>
                    </span>
                    {sunlight && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                  </button>

                  {!isPreviewFrame && (
                    <button
                      type="button"
                      role="menuitem"
                      data-testid="devices-preview-btn"
                      onClick={() => {
                        setPreviewRequested(true);
                        setPreviewNonce((n) => n + 1);
                        setToolsMenuOpen(false);
                      }}
                      className="hg-surface-alt inline-flex min-h-[44px] w-full items-center gap-2 rounded-xl border px-3 py-2 text-start text-xs font-extrabold transition hover:border-indigo-500"
                    >
                      <MonitorSmartphone className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className={isUrdu ? 'font-urdu-ui' : ''}>{t.headerDevicesBtn}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    role="menuitem"
                    data-testid="tour-toggle-btn"
                    onClick={() => {
                      handleSelectTourStep(tourStep === null ? 0 : tourStep);
                      setToolsMenuOpen(false);
                    }}
                    className={`inline-flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-start text-xs font-extrabold transition ${
                      tourStep !== null
                        ? 'hg-accent border-transparent'
                        : 'hg-surface-alt hover:border-indigo-500'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2">
                      <Compass className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className={isUrdu ? 'font-urdu-ui' : ''}>{t.judgeTourBtn}</span>
                    </span>
                    {tourStep !== null && (
                      <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>
            </div>
          </header>

          {/* 60-Second SOFTCOM'27 Judge Tour */}
          {tourStep !== null && (
            <JudgeTourBanner
              stepIndex={tourStep}
              locale={locale}
              onSelectStep={handleSelectTourStep}
              onClose={() => {
                setTourStep(null);
                setParentMode(false);
                setApprovalDialogOpen(false);
              }}
            />
          )}

          {/* Compact Obsidian-Indigo Hero Banner (shown on Bill Auditor landing when not in Parent Mode) */}
          {!parentMode && activeTab === 'audit' && (
            <HeroBanner
              locale={locale}
              onStartAudit={() => {
                switchTab('audit');
                globalThis.setTimeout(focusUnitsInput, 60);
              }}
              onProtect200={() => switchTab('cdd')}
              onLoadSample={() => {
                setInput(BILL_PRESETS[0]!.input);
                switchTab('audit');
                globalThis.setTimeout(focusUnitsInput, 60);
              }}
            />
          )}

          {/* 3-Step Guided Progress Rail + Navigation Tabs (hidden in Simple Parent Mode & Print) */}
          {!parentMode && (
            <div className="no-print space-y-2.5">
              <div
                aria-label={t.guidedStepsAriaLabel}
                data-testid="guided-progress-rail"
                className="hg-surface relative grid grid-cols-3 rounded-2xl border-2 p-1.5 shadow-sm"
              >
                <div
                  aria-hidden="true"
                  style={{
                    width: 'calc((100% - 0.75rem) / 3)',
                    insetInlineStart: `calc(0.375rem + ${guidedStepIndex} * ((100% - 0.75rem) / 3))`
                  }}
                  className="hg-accent pointer-events-none absolute inset-y-1.5 rounded-xl shadow-sm transition-[inset-inline-start] duration-300 ease-out"
                />
                {guidedSteps.map((step, idx) => {
                  const isStepActive = idx === guidedStepIndex;
                  return (
                    <button
                      key={step.num}
                      type="button"
                      data-testid={`guided-step-${step.num}`}
                      onClick={() => switchTab(step.tab)}
                      className={`relative z-10 inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-2 py-2 text-xs font-extrabold transition-colors sm:text-sm ${
                        isStepActive ? 'text-white' : 'hg-muted hover:text-indigo-600'
                      }`}
                    >
                      <BdiNum className="rounded-md bg-black/15 px-1.5 py-0.5 text-[11px]">
                        {step.num}
                      </BdiNum>
                      <span className={`truncate ${isUrdu ? 'font-urdu-ui' : ''}`}>{step.label}</span>
                    </button>
                  );
                })}
              </div>

              <nav
                aria-label={t.primaryNavAriaLabel}
                className="hg-surface flex flex-wrap gap-2 rounded-2xl border-2 p-2 shadow-sm"
              >
                {navItems.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      data-testid={`nav-tab-${item.id}`}
                      onClick={() => switchTab(item.id)}
                      className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition ${
                        isActive ? 'hg-accent' : 'hg-surface-alt hover:border-indigo-500'
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </nav>
            </div>
          )}

          {/* Active View */}
          <main className="min-w-0">
            {parentMode ? (
              <ParentModeView
                locale={locale}
                input={input}
                audit={audit}
                onChangeInput={setInput}
                onOpenCdd={() => {
                  setParentMode(false);
                  switchTab('cdd');
                }}
                onOpenAuditor={() => {
                  setParentMode(false);
                  switchTab('audit');
                }}
                onExitParentMode={() => setParentMode(false)}
              />
            ) : activeTab === 'audit' ? (
              <BillAuditorView
                key={`auditor-${clearCount}`}
                locale={locale}
                input={input}
                audit={audit}
                onChangeInput={setInput}
                onNavigateTab={switchTab}
                onOpenApprovalGate={handleOpenApprovalGate}
              />
            ) : activeTab === 'cdd' ? (
              <CddShieldView
                locale={locale}
                utility={input.utility}
                referenceNumber={input.referenceNumber}
                sanctionedLoadKw={input.sanctionedLoadKw}
                isFiler={input.isFiler}
              />
            ) : activeTab === 'firewall' ? (
              <EventFirewallView locale={locale} input={input} audit={audit} />
            ) : activeTab === 'csm' ? (
              <CsmToolsView locale={locale} input={input} onChangeInput={setInput} />
            ) : (
              <VaultAndPacketView
                locale={locale}
                sunlight={sunlight}
                input={input}
                audit={audit}
                stampedPhoto={stampedPhoto}
                vaultCases={vaultCases}
                onStampedPhotoChange={setStampedPhoto}
                onOpenApprovalGate={handleOpenApprovalGate}
                onUpdateCaseStatus={handleUpdateCaseStatus}
                onLoadCase={handleLoadCase}
                onExportBackup={() => vaultService.exportBackupJson()}
                onImportBackup={handleImportBackup}
                onClearAndExit={handleClearAndExit}
              />
            )}
          </main>

          {/* Compliance Footer */}
          <footer className="hg-surface no-print rounded-2xl border-2 p-4 text-start text-xs hg-muted">
            {t.disclaimer}
          </footer>
        </div>
      </div>

      {/* Native <dialog> Human Approval Gate */}
      <HumanApprovalDialog
        isOpen={approvalDialogOpen}
        locale={locale}
        audit={audit}
        mainShellRef={mainShellRef}
        busy={approvalBusy}
        onCancel={() => setApprovalDialogOpen(false)}
        onConfirmApprove={handleConfirmApproval}
      />
    </>
  );
}
