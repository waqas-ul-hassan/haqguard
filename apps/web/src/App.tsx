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
  CloudSun,
  Compass,
  FileText,
  FolderArchive,
  Languages,
  Scale,
  ShieldCheck,
  Sun,
  WifiOff
} from 'lucide-react';
import { BdiNum } from './components/Bdi.js';
import { BillAuditorView } from './components/BillAuditorView.js';
import { CddShieldView } from './components/CddShieldView.js';
import { CsmToolsView } from './components/CsmToolsView.js';
import { EventFirewallView } from './components/EventFirewallView.js';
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
  type VaultCaseStatus
} from './lib/vault.js';

export type AppTab = 'audit' | 'cdd' | 'firewall' | 'csm' | 'vault';

export default function App() {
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

  const mainShellRef = useRef<HTMLDivElement | null>(null);
  const vaultService = useMemo(() => createVaultService(createDexieVaultAdapter()), []);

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

  const prelimAudit = useMemo(() => runHaqGuardAudit(input), [input]);
  const isHumanApproved =
    approvedSealCode !== null &&
    approvedSealCode === prelimAudit.sealCode &&
    !prelimAudit.complaintGate.complaintLocked;

  const audit = useMemo(
    () => runHaqGuardAudit(input, { humanApproved: isHumanApproved }),
    [input, isHumanApproved]
  );

  const isUrdu = locale === 'ur';
  const t = I18N_DICTIONARY[locale];

  function handleOpenApprovalGate() {
    if (audit.complaintGate.complaintLocked) return;
    setApprovalDialogOpen(true);
  }

  async function handleConfirmApproval() {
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
    setInput(BILL_PRESETS[0]!.input);
    setActiveTab('audit');
    setVaultCases([]);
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

  return (
    <>
      <div ref={mainShellRef} className="min-h-screen px-4 py-5 sm:px-6">
        <div className="mx-auto max-w-6xl space-y-5">
          {/* Top Header */}
          <header className="hg-surface no-print flex flex-wrap items-center justify-between gap-4 rounded-2xl border-2 p-4 shadow-sm">
            <div className="flex items-center gap-3">
              <div className="hg-accent flex h-12 w-12 items-center justify-center rounded-xl">
                <ShieldCheck className="h-7 w-7" aria-hidden="true" />
              </div>
              <div className="text-start">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-xl font-extrabold tracking-tight">
                    {isUrdu ? APP_INFO.urduName : `${APP_INFO.name} (${APP_INFO.urduName})`}
                  </h1>
                  <span className="hg-accent-soft inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold">
                    <WifiOff className="h-3 w-3" aria-hidden="true" />
                    <span>{t.offlineReadyBadge}</span>
                  </span>
                </div>
                <p className="text-xs hg-muted">
                  {t.appSubtitle} • <BdiNum>{NEPRA_DATA.meta.sro}</BdiNum>
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleSelectTourStep(tourStep === null ? 0 : tourStep)}
                className={`inline-flex items-center gap-1.5 rounded-xl border-2 px-3.5 py-2 text-xs font-extrabold ${
                  tourStep !== null ? 'hg-accent' : 'hg-surface-alt'
                }`}
              >
                <Compass className="h-4 w-4" aria-hidden="true" />
                <span>{t.judgeTourBtn}</span>
              </button>

              <button
                type="button"
                onClick={() => setParentMode((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 rounded-xl border-2 px-3.5 py-2 text-xs font-extrabold ${
                  parentMode ? 'hg-accent' : 'hg-surface-alt'
                }`}
              >
                <Accessibility className="h-4 w-4" aria-hidden="true" />
                <span>{t.toggleParentMode}</span>
              </button>

              <button
                type="button"
                onClick={() => setSunlight((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 rounded-xl border-2 px-3.5 py-2 text-xs font-extrabold ${
                  sunlight ? 'hg-accent' : 'hg-surface-alt'
                }`}
              >
                <Sun className="h-4 w-4" aria-hidden="true" />
                <span>{t.toggleSunlight}</span>
              </button>

              <button
                type="button"
                onClick={() => setLocale((prev) => (prev === 'en' ? 'ur' : 'en'))}
                className="hg-surface-alt inline-flex items-center gap-1.5 rounded-xl border-2 px-3.5 py-2 text-xs font-extrabold"
              >
                <Languages className="h-4 w-4" aria-hidden="true" />
                <span>{t.toggleLanguage}</span>
              </button>
            </div>
          </header>

          {/* 60-Second SOFTCOM'27 Judge Tour */}
          {tourStep !== null && (
            <JudgeTourBanner
              stepIndex={tourStep}
              locale={locale}
              onSelectStep={handleSelectTourStep}
              onClose={() => setTourStep(null)}
            />
          )}

          {/* Navigation Tabs (hidden in Simple Parent Mode & Print) */}
          {!parentMode && (
            <nav
              aria-label="Primary sections"
              className="hg-surface no-print flex flex-wrap gap-2 rounded-2xl border-2 p-2 shadow-sm"
            >
              {navItems.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition ${
                      isActive ? 'hg-accent' : 'hg-surface-alt hover:border-emerald-700'
                    }`}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          )}

          {/* Active View */}
          <main>
            {parentMode ? (
              <ParentModeView
                locale={locale}
                input={input}
                audit={audit}
                onChangeInput={setInput}
                onOpenCdd={() => {
                  setParentMode(false);
                  setActiveTab('cdd');
                }}
                onExitParentMode={() => setParentMode(false)}
              />
            ) : activeTab === 'audit' ? (
              <BillAuditorView
                locale={locale}
                input={input}
                audit={audit}
                onChangeInput={setInput}
                onNavigateTab={setActiveTab}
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
              <CsmToolsView locale={locale} input={input} />
            ) : (
              <VaultAndPacketView
                locale={locale}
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
