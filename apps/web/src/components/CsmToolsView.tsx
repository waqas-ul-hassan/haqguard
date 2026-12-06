import { useMemo, useState } from 'react';
import {
  CSM_682_INSTALLMENT_PRESETS,
  CSM_853_RCO_PRESETS,
  NET_BILLING_NAEPP_RATE,
  QR_SCAM_PRESETS,
  auditInstallmentMarkup,
  auditPaymentCutoff,
  auditRcoFee,
  auditTenantProtection,
  auditVacantSSShield,
  compareBillWithCsmProRata,
  compareSolarRegimes,
  evaluateSolarNetBilling,
  parseNumericInput,
  verifySubsidyUrlOrMessage,
  type BillAuditInput,
  type PaymentCutoffInput,
  type SupportedLocale
} from '@haqguard/core';
import {
  AlertOctagon,
  Calculator,
  Clock,
  Home,
  LayoutGrid,
  ShieldAlert,
  ShieldCheck,
  SunMedium,
  UserCheck
} from 'lucide-react';
import { BdiNum, NumericInput, PkrAmount } from './Bdi.js';

interface CsmToolsViewProps {
  locale: SupportedLocale;
  input: BillAuditInput;
  onChangeInput?: (next: BillAuditInput) => void;
}

type CsmToolTabId = 'all' | 'solar' | 'scam' | 'installments' | 'rco' | 'shields';

export function CsmToolsView({ locale, input, onChangeInput }: CsmToolsViewProps) {
  const isUrdu = locale === 'ur';
  const [activeTab, setActiveTab] = useState<CsmToolTabId>('solar');

  // 1. Installment Markup Auditor state
  const [principalPkr, setPrincipalPkr] = useState('18000');
  const [installmentNum, setInstallmentNum] = useState('1');
  const [daysElapsedInst, setDaysElapsedInst] = useState('30');
  const [chargedMarkupPkr, setChargedMarkupPkr] = useState('2520');
  const [paidOnTime, setPaidOnTime] = useState(true);
  const [revisedBillIssued, setRevisedBillIssued] = useState(false);

  // 2. Statutory RCO Fee state
  const [arrearPkr, setArrearPkr] = useState('15000');
  const [meterRemovedEro, setMeterRemovedEro] = useState(false);
  const [chargedRcoPkr, setChargedRcoPkr] = useState('2000');

  // 3. Payment Cutoff state
  const [payChannel, setPayChannel] = useState<PaymentCutoffInput['channel']>('nayapay');
  const [dueDateStr, setDueDateStr] = useState('2026-06-15');
  const [paidDateStr, setPaidDateStr] = useState('2026-06-15');
  const [paidHourPkt, setPaidHourPkt] = useState('22');

  // 4. Subsidy Scam QR/Link state
  const [scamInput, setScamInput] = useState('https://css.pitc.com.pk/subsidy');

  // 5. Solar Net-Billing & ToU state
  const [solarLoadKw, setSolarLoadKw] = useState(String(Math.max(5, input.sanctionedLoadKw)));
  const [proposedSolarKw, setProposedSolarKw] = useState(String(Math.max(5, input.sanctionedLoadKw)));
  const [naeppBuybackRate, setNaeppBuybackRate] = useState(() => String(NET_BILLING_NAEPP_RATE));
  const [solarMdiKw, setSolarMdiKw] = useState('4');
  const [solarPeakImport, setSolarPeakImport] = useState('120');
  const [solarOffPeakImport, setSolarOffPeakImport] = useState('260');
  const [solarOffPeakExport, setSolarOffPeakExport] = useState('320');
  const [grandfathered, setGrandfathered] = useState(true);
  const [capacityMod, setCapacityMod] = useState(false);

  // 6. CSM 4.3.6 Vacant / "SS" & 8.2.9 Tenant Protection state
  const [ssVacantChecked, setSsVacantChecked] = useState(
    () => input.isVacantPremises || input.meterStatusCode === 'SS'
  );
  const [ssArrearsPkr, setSsArrearsPkr] = useState(() =>
    String((input.billedDetectionOrAveragePaisa || 450_000) / 100)
  );
  const [tenantNoCnic, setTenantNoCnic] = useState(() => input.isTenantWithoutLandlordCnic);
  const [pendingComplaint, setPendingComplaint] = useState(
    () => input.hasPendingWrittenComplaint
  );

  const vacantAudit = useMemo(() => {
    const vacantInput: BillAuditInput = {
      ...input,
      billedUnits: 0,
      billedTotalPaisa: undefined,
      meterStatusCode: ssVacantChecked ? 'SS' : input.meterStatusCode,
      isVacantPremises: ssVacantChecked,
      billedDetectionOrAveragePaisa: Math.max(
        0,
        Math.round((parseNumericInput(ssArrearsPkr) ?? 0) * 100)
      )
    };
    const comp = compareBillWithCsmProRata(vacantInput);
    return {
      expectedMinPaisa: comp.expected.totalPayablePaisa,
      finding: auditVacantSSShield(vacantInput, comp)
    };
  }, [input, ssVacantChecked, ssArrearsPkr]);

  const tenantAudit = useMemo(
    () =>
      auditTenantProtection({
        ...input,
        isTenantWithoutLandlordCnic: tenantNoCnic,
        hasPendingWrittenComplaint: pendingComplaint
      }),
    [input, tenantNoCnic, pendingComplaint]
  );

  const installmentAudit = useMemo(
    () =>
      auditInstallmentMarkup({
        principalPaisa: Math.max(0, Math.round((parseNumericInput(principalPkr) ?? 18000) * 100)),
        totalInstallments: 3,
        installmentNumber: Math.max(1, Math.round(parseNumericInput(installmentNum) ?? 1)),
        daysElapsedInInstallment: Math.max(1, Math.round(parseNumericInput(daysElapsedInst) ?? 30)),
        chargedMarkupPaisa: Math.max(0, Math.round((parseNumericInput(chargedMarkupPkr) ?? 0) * 100)),
        paidOnTime,
        computerizedRevisedBillIssued: revisedBillIssued
      }),
    [principalPkr, installmentNum, daysElapsedInst, chargedMarkupPkr, paidOnTime, revisedBillIssued]
  );

  const rcoAudit = useMemo(
    () =>
      auditRcoFee({
        arrearAmountPaisa: Math.max(0, Math.round((parseNumericInput(arrearPkr) ?? 15000) * 100)),
        meterRemovedWithEro: meterRemovedEro,
        chargedRcoFeePaisa: Math.max(0, Math.round((parseNumericInput(chargedRcoPkr) ?? 0) * 100))
      }),
    [arrearPkr, meterRemovedEro, chargedRcoPkr]
  );

  const paymentCutoff = useMemo(() => {
    const hourNum = Math.max(0, Math.min(23, Math.round(parseNumericInput(paidHourPkt) ?? 22)));
    const cleanDate = /^\d{4}-\d{2}-\d{2}$/.test(paidDateStr) ? paidDateStr : '2026-06-15';
    const pktIso = `${cleanDate}T${String(hourNum).padStart(2, '0')}:15:00+05:00`;
    return auditPaymentCutoff({
      paidAtIso: pktIso,
      dueDateIso: dueDateStr,
      channel: payChannel,
      consumerRef: input.referenceNumber
    });
  }, [payChannel, dueDateStr, paidDateStr, paidHourPkt, input.referenceNumber]);

  const scamVerdict = useMemo(() => verifySubsidyUrlOrMessage(scamInput), [scamInput]);

  const solarResult = useMemo(
    () =>
      evaluateSolarNetBilling({
        sanctionedLoadKw: Math.max(5, parseNumericInput(solarLoadKw) ?? 10),
        mdiKw: Math.max(0, parseNumericInput(solarMdiKw) ?? 4),
        peakImportUnits: Math.max(0, parseNumericInput(solarPeakImport) ?? 0),
        offPeakImportUnits: Math.max(0, parseNumericInput(solarOffPeakImport) ?? 0),
        offPeakExportUnits: Math.max(0, parseNumericInput(solarOffPeakExport) ?? 0),
        isExistingGrandfatheredSystem: grandfathered,
        plannedCapacityModification: capacityMod
      }),
    [
      solarLoadKw,
      solarMdiKw,
      solarPeakImport,
      solarOffPeakImport,
      solarOffPeakExport,
      grandfathered,
      capacityMod
    ]
  );

  const solarComparison = useMemo(
    () =>
      compareSolarRegimes({
        sanctionedLoadKw: Math.max(1, parseNumericInput(solarLoadKw) ?? 10),
        proposedSolarKw: Math.max(0, parseNumericInput(proposedSolarKw) ?? 10),
        mdiKw: Math.max(0, parseNumericInput(solarMdiKw) ?? 4),
        peakImportUnits: Math.max(0, parseNumericInput(solarPeakImport) ?? 0),
        offPeakImportUnits: Math.max(0, parseNumericInput(solarOffPeakImport) ?? 0),
        offPeakExportUnits: Math.max(0, parseNumericInput(solarOffPeakExport) ?? 0),
        naeppBuybackRatePkrPerUnit: Math.max(0, parseNumericInput(naeppBuybackRate) ?? NET_BILLING_NAEPP_RATE),
        installedBeforeFeb9_2026: grandfathered,
        plannedCapacityModification: capacityMod
      }),
    [
      solarLoadKw,
      proposedSolarKw,
      solarMdiKw,
      solarPeakImport,
      solarOffPeakImport,
      solarOffPeakExport,
      naeppBuybackRate,
      grandfathered,
      capacityMod
    ]
  );

  const subTabs: Array<{
    id: CsmToolTabId;
    labelEn: string;
    labelUr: string;
    icon: typeof SunMedium;
  }> = [
    { id: 'all', labelEn: 'All Tools', labelUr: 'تمام ٹولز', icon: LayoutGrid },
    { id: 'solar', labelEn: 'Solar 2026 vs Legacy', labelUr: 'سولر 2026 بمقابلہ پرانا', icon: SunMedium },
    { id: 'scam', labelEn: 'Scam QR Scanner', labelUr: 'فراڈ QR سکینر', icon: AlertOctagon },
    { id: 'installments', labelEn: 'Installments (6.8.2)', labelUr: 'اقساط (6.8.2)', icon: Calculator },
    { id: 'rco', labelEn: 'RCO Fee (8.5.3)', labelUr: 'RCO فیس (8.5.3)', icon: ShieldAlert },
    {
      id: 'shields',
      labelEn: 'Payment, Vacant & Tenant Shields',
      labelUr: 'ادائیگی، خالی گھر و کرایہ دار تحفظ',
      icon: ShieldCheck
    }
  ];

  const isVisible = (id: Exclude<CsmToolTabId, 'all'>) => activeTab === 'all' || activeTab === id;

  return (
    <div className="space-y-6 text-start">
      {/* Sub-Navigation Pill Bar */}
      <div
        data-testid="csm-subnav"
        role="tablist"
        aria-label={isUrdu ? 'CSM قانونی ٹولز مینو' : 'CSM Citizen Tools Navigation'}
        className="hg-surface flex flex-wrap items-center gap-2 rounded-2xl border-2 p-2.5 shadow-sm"
      >
        {subTabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              data-testid={`csm-tab-${tab.id}`}
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-extrabold transition ${
                isActive
                  ? 'hg-accent border-transparent shadow-sm'
                  : 'hg-surface-alt hover:border-indigo-500'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{isUrdu ? tab.labelUr : tab.labelEn}</span>
            </button>
          );
        })}
      </div>

      {/* Main Tool Grid (Inactive sections stay mounted in DOM via hidden class) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* 1. Solar Net-Billing (S.R.O. 251/547(I)/2026) & 3-Phase ToU Guide */}
        <section
          className={
            isVisible('solar')
              ? 'hg-surface space-y-5 rounded-2xl border-2 p-5 shadow-sm sm:p-6 lg:col-span-12'
              : 'hidden'
          }
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <SunMedium className="h-5 w-5 shrink-0" aria-hidden="true" />
              <h2 className="text-lg font-bold">
                {isUrdu ? (
                  <>
                    سولر نیٹ بلنگ اور <BdiNum>3</BdiNum>-فیز <BdiNum>ToU</BdiNum> گائیڈ
                  </>
                ) : (
                  'Solar Net-Billing & 3-Phase ToU Calculator / Guide'
                )}
              </h2>
            </div>
            <div className="flex flex-wrap gap-1.5 text-xs font-bold">
              {solarResult.sros.map((sro) => (
                <span key={sro} className="hg-accent-soft rounded-full border px-2.5 py-0.5">
                  <BdiNum>{sro}</BdiNum>
                </span>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
            <div>
              <label htmlFor="sol-load" className="mb-1 block text-xs font-bold">
                {isUrdu ? (
                  <>
                    لوڈ (<BdiNum>kW &gt;=5</BdiNum>)
                  </>
                ) : (
                  'Load (kW >=5)'
                )}
              </label>
              <NumericInput id="sol-load" value={solarLoadKw} onChangeValue={setSolarLoadKw} />
            </div>
            <div>
              <label htmlFor="sol-proposed-kw" className="mb-1 block text-xs font-bold">
                {isUrdu ? (
                  <>
                    مجوزہ سولر (<BdiNum>kW</BdiNum>)
                  </>
                ) : (
                  'Solar Cap (kW)'
                )}
              </label>
              <NumericInput
                id="sol-proposed-kw"
                value={proposedSolarKw}
                onChangeValue={setProposedSolarKw}
              />
            </div>
            <div>
              <label htmlFor="sol-mdi" className="mb-1 block text-xs font-bold">
                <BdiNum>MDI (kW)</BdiNum>
              </label>
              <NumericInput id="sol-mdi" value={solarMdiKw} onChangeValue={setSolarMdiKw} />
            </div>
            <div>
              <label htmlFor="sol-peak" className="mb-1 block text-xs font-bold">
                {isUrdu ? (
                  <>
                    پیک درآمد (<BdiNum>kWh</BdiNum>)
                  </>
                ) : (
                  'Peak Import'
                )}
              </label>
              <NumericInput id="sol-peak" value={solarPeakImport} onChangeValue={setSolarPeakImport} />
            </div>
            <div>
              <label htmlFor="sol-off-in" className="mb-1 block text-xs font-bold">
                {isUrdu ? 'آف پیک درآمد' : 'Off-Peak Import'}
              </label>
              <NumericInput
                id="sol-off-in"
                value={solarOffPeakImport}
                onChangeValue={setSolarOffPeakImport}
              />
            </div>
            <div>
              <label htmlFor="sol-off-out" className="mb-1 block text-xs font-bold">
                {isUrdu ? 'آف پیک برآمد' : 'Off-Peak Export'}
              </label>
              <NumericInput
                id="sol-off-out"
                value={solarOffPeakExport}
                onChangeValue={setSolarOffPeakExport}
              />
            </div>
            <div>
              <label htmlFor="sol-naepp-rate" className="mb-1 block text-xs font-bold">
                {isUrdu ? (
                  <>
                    NAEPP بائے بیک (<BdiNum>Rs</BdiNum>)
                  </>
                ) : (
                  'NAEPP Rate (Rs)'
                )}
              </label>
              <NumericInput
                id="sol-naepp-rate"
                value={naeppBuybackRate}
                onChangeValue={setNaeppBuybackRate}
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-3 text-xs font-semibold">
            <label className="hg-surface-alt flex items-center gap-2 rounded-lg border p-2.5">
              <input
                type="checkbox"
                checked={grandfathered}
                onChange={(e) => setGrandfathered(e.target.checked)}
              />
              <span>
                {isUrdu ? 'پرانا نیٹ میٹرنگ معاہدہ موجود ہے' : 'Existing Grandfathered System'}
              </span>
            </label>
            <label className="hg-surface-alt flex items-center gap-2 rounded-lg border p-2.5">
              <input
                type="checkbox"
                checked={capacityMod}
                onChange={(e) => setCapacityMod(e.target.checked)}
              />
              <span>
                {isUrdu ? 'انورٹر / لوڈ میں توسیع کی منصوبہ بندی' : 'Planned Capacity Modification'}
              </span>
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="hg-surface-alt rounded-xl border p-3.5 text-xs">
              <div className="opacity-75">
                {isUrdu ? (
                  <>
                    ToU فکسڈ چارج (<BdiNum>max 50%, MDI</BdiNum>)
                  </>
                ) : (
                  'ToU Fixed (max 50% load, MDI)'
                )}
              </div>
              <div className="mt-1 text-lg font-extrabold">
                <PkrAmount paisa={solarResult.fixedChargePaisa} /> (
                <BdiNum>{solarResult.chargeableLoadKw} kW</BdiNum>)
              </div>
            </div>
            <div className="hg-surface-alt rounded-xl border p-3.5 text-xs">
              <div className="opacity-75">
                {isUrdu ? 'شام پیک درآمد لاگت' : 'Evening Peak Import Cost'}
              </div>
              <div className="mt-1 text-lg font-extrabold">
                <PkrAmount paisa={solarResult.peakImportCostPaisa} />
              </div>
            </div>
            <div
              className={`rounded-xl border-2 p-3.5 text-xs ${
                solarResult.grandfatheredProtected ? 'hg-accent-soft' : 'hg-warn-soft'
              }`}
            >
              <div className="font-bold">
                {isUrdu ? 'گرینڈ فادرنگ تحفظ:' : 'Grandfathering Status:'}
              </div>
              <div className="mt-1 text-base font-extrabold">
                {solarResult.grandfatheredProtected
                  ? isUrdu
                    ? 'محفوظ (گنجائش تبدیل نہ کریں)'
                    : 'PROTECTED (No Capacity Mod)'
                  : isUrdu
                    ? 'نئے نیٹ بلنگ نرخ لاگو'
                    : 'SUBJECT TO NEW NET-BILLING'}
              </div>
            </div>
          </div>

          {/* Side-by-Side 2026 Net-Billing vs Legacy Net-Metering Comparator */}
          <div data-testid="solar-regime-comparator" className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="hg-surface-alt rounded-xl border-2 border-indigo-500 p-4 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-extrabold">
                  {isUrdu ? (
                    <>
                      <BdiNum>2026</BdiNum> نیٹ بلنگ نظام
                    </>
                  ) : (
                    '2026 Net-Billing Regime'
                  )}
                </span>
                <span className="hg-accent rounded-full px-2.5 py-0.5 text-[11px] font-bold">
                  <BdiNum>{solarComparison.netBilling2026.sro}</BdiNum> ·{' '}
                  <BdiNum>{solarComparison.netBilling2026.contractTermYears}</BdiNum>{' '}
                  {isUrdu ? 'سال' : 'yr'}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <div className="opacity-75">{isUrdu ? 'کل درآمدی بل' : 'Gross Import'}</div>
                  <div className="font-bold">
                    <PkrAmount paisa={solarComparison.netBilling2026.grossImportPaisa} />
                  </div>
                </div>
                <div>
                  <div className="opacity-75">
                    {isUrdu ? 'برآمد کریڈٹ' : 'Export Credit'} (
                    <PkrAmount
                      paisa={solarComparison.netBilling2026.naeppBuybackRatePaisa}
                      showDecimals
                    />
                    /{isUrdu ? 'یونٹ' : 'u'})
                  </div>
                  <div className="font-bold">
                    -<PkrAmount paisa={solarComparison.netBilling2026.exportCreditPaisa} />
                  </div>
                </div>
              </div>
              <div className="border-t pt-2 flex items-center justify-between text-sm font-extrabold">
                <span>{isUrdu ? 'قابلِ ادائیگی بل:' : 'Net Payable:'}</span>
                <PkrAmount paisa={solarComparison.netBilling2026.netPayablePaisa} showDecimals />
              </div>
            </div>

            <div
              className={`rounded-xl border-2 p-4 space-y-2 ${
                solarComparison.legacyNetMetering.grandfatheredProtected
                  ? 'hg-accent-soft'
                  : 'hg-warn-soft'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-extrabold">
                  {isUrdu ? 'پرانا نیٹ میٹرنگ نظام' : 'Legacy Net-Metering'}
                </span>
                <span className="rounded-full border px-2.5 py-0.5 text-[11px] font-bold">
                  <BdiNum>{solarComparison.legacyNetMetering.sros.join(' + ')}</BdiNum> ·{' '}
                  <BdiNum>{solarComparison.legacyNetMetering.contractTermYears}</BdiNum>{' '}
                  {isUrdu ? 'سال' : 'yr'}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <div className="opacity-75">{isUrdu ? 'خالص آف پیک یونٹس' : 'Net Off-Peak Units'}</div>
                  <div className="font-bold">
                    <BdiNum>{solarComparison.legacyNetMetering.netOffPeakUnits} kWh</BdiNum>
                  </div>
                </div>
                <div>
                  <div className="opacity-75">
                    {isUrdu ? 'اضافی برآمد کریڈٹ (NAPPP)' : 'Surplus Export Credit'} (
                    <PkrAmount
                      paisa={solarComparison.legacyNetMetering.napppBuybackRatePaisa}
                      showDecimals
                    />
                    /{isUrdu ? 'یونٹ' : 'u'})
                  </div>
                  <div className="font-bold">
                    -<PkrAmount paisa={solarComparison.legacyNetMetering.surplusExportCreditPaisa} />
                  </div>
                </div>
              </div>
              <div className="border-t pt-2 flex items-center justify-between text-sm font-extrabold">
                <span>{isUrdu ? 'قابلِ ادائیگی بل:' : 'Net Payable:'}</span>
                <PkrAmount paisa={solarComparison.legacyNetMetering.netPayablePaisa} showDecimals />
              </div>
            </div>
          </div>

          <div className="hg-surface-alt flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-bold">
            <span>
              {isUrdu
                ? 'نیٹ بلنگ بمقابلہ پرانا نیٹ میٹرنگ ماہانہ فرق:'
                : '2026 Net-Billing vs Legacy Monthly Impact:'}
            </span>
            <span>
              <PkrAmount paisa={solarComparison.monthlyDifferencePaisa} /> / {isUrdu ? 'ماہ' : 'mo'} (
              <PkrAmount paisa={solarComparison.annualDifferencePaisa} /> / {isUrdu ? 'سال' : 'yr'})
            </span>
          </div>

          {(isUrdu ? solarComparison.warningsUr : solarComparison.warningsEn).length > 0 && (
            <div
              data-testid="solar-regime-warnings"
              className="hg-danger-soft rounded-xl border-2 p-3 text-xs space-y-1"
            >
              {(isUrdu ? solarComparison.warningsUr : solarComparison.warningsEn).map((w) => (
                <p key={w} className="font-bold">
                  ⚠ {w}
                </p>
              ))}
            </div>
          )}

          <ul data-testid="csm-solar-result" className="list-disc ps-5 text-xs space-y-1">
            {(isUrdu ? solarResult.guidanceUr : solarResult.guidanceEn).map((g) => (
              <li key={g}>{g}</li>
            ))}
          </ul>
        </section>

        {/* 2. 2026 Subsidy QR & Phishing Scam Verifier */}
        <section
          className={
            isVisible('scam')
              ? `hg-surface space-y-4 rounded-2xl border-2 p-5 shadow-sm sm:p-6 ${
                  activeTab === 'all' ? 'lg:col-span-6' : 'lg:col-span-12'
                }`
              : 'hidden'
          }
        >
          <div className="flex items-center gap-2">
            <AlertOctagon className="h-5 w-5 shrink-0" aria-hidden="true" />
            <h2 className="text-lg font-bold">
              {isUrdu ? (
                <>
                  <BdiNum>2026</BdiNum> سبسڈی QR / لنک فراڈ چیکر
                </>
              ) : (
                '2026 Subsidy QR & Link Scam Verifier'
              )}
            </h2>
          </div>

          <div
            className="flex flex-wrap gap-2"
            role="group"
            aria-label={isUrdu ? 'QR فراڈ کے نمونے' : 'QR Scam Presets'}
          >
            {QR_SCAM_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                data-testid={`qr-scam-preset-${preset.id}`}
                onClick={() => setScamInput(preset.payload)}
                className="hg-surface-alt min-h-[44px] rounded-full border px-3 py-1.5 text-xs font-bold hover:border-indigo-500"
              >
                {isUrdu ? preset.labelUr : preset.labelEn}
              </button>
            ))}
          </div>

          <textarea
            id="scam-verifier-input"
            rows={3}
            dir="ltr"
            value={scamInput}
            onChange={(e) => setScamInput(e.target.value)}
            placeholder={
              isUrdu
                ? 'ایس ایم ایس پیغام یا QR لنک یہاں پیسٹ کریں...'
                : 'Paste SMS text or QR URL here...'
            }
            className="hg-surface w-full rounded-xl border-2 p-3 text-xs font-medium"
          />

          <div
            data-testid="csm-scam-result"
            className={`rounded-xl border-2 p-3.5 text-xs space-y-1 ${
              scamVerdict.verdict === 'SAFE_OFFICIAL'
                ? 'hg-accent-soft'
                : scamVerdict.verdict === 'SUSPICIOUS_SCAM'
                  ? 'hg-danger-soft'
                  : 'hg-warn-soft'
            }`}
          >
            <div className="flex items-center gap-1.5 font-extrabold">
              <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                {isUrdu
                  ? scamVerdict.verdict === 'SAFE_OFFICIAL'
                    ? 'مستند سرکاری لنک'
                    : scamVerdict.verdict === 'SUSPICIOUS_SCAM'
                      ? 'مشکوک / فراڈ کا خطرہ'
                      : 'غیر مصدقہ بیرونی لنک'
                  : scamVerdict.verdict}
              </span>
            </div>
            {(isUrdu ? scamVerdict.redFlagsUr : scamVerdict.redFlagsEn).length === 0 ? (
              <p>
                {isUrdu ? 'مستند سرکاری ڈومین کی تصدیق ہو گئی: ' : 'Verified official host: '}
                <BdiNum>{scamVerdict.allowlistedHostMatched}</BdiNum>
              </p>
            ) : (
              <ul className="list-disc ps-4 space-y-0.5">
                {(isUrdu ? scamVerdict.redFlagsUr : scamVerdict.redFlagsEn).map((flag) => (
                  <li key={flag}>{flag}</li>
                ))}
              </ul>
            )}
          </div>
        </section>

        {/* 3. CSM 6.8.2 Installment Markup Auditor */}
        <section
          className={
            isVisible('installments')
              ? `hg-surface space-y-4 rounded-2xl border-2 p-5 shadow-sm sm:p-6 ${
                  activeTab === 'all' ? 'lg:col-span-6' : 'lg:col-span-12'
                }`
              : 'hidden'
          }
        >
          <div className="flex items-center gap-2">
            <Calculator className="h-5 w-5 shrink-0 text-indigo-600" aria-hidden="true" />
            <h2 className="text-lg font-bold">
              {isUrdu ? (
                <>
                  اقساط مارک اپ آڈیٹر (<BdiNum>CSM 6.8.2 &amp; 6.8.4</BdiNum>)
                </>
              ) : (
                'Installment Markup Auditor (CSM 6.8.2 & 6.8.4)'
              )}
            </h2>
          </div>

          <div
            className="flex flex-wrap gap-1.5"
            role="group"
            aria-label={isUrdu ? 'اقساط کے نمونے' : 'Installment Presets'}
          >
            {CSM_682_INSTALLMENT_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                data-testid={`csm-682-preset-${preset.id}`}
                onClick={() => {
                  setPrincipalPkr(String(Math.round(preset.input.principalPaisa / 100)));
                  setInstallmentNum(String(preset.input.installmentNumber));
                  setDaysElapsedInst(String(preset.input.daysElapsedInInstallment));
                  setChargedMarkupPkr(
                    String(Number((preset.input.chargedMarkupPaisa / 100).toFixed(2)))
                  );
                  setPaidOnTime(preset.input.paidOnTime);
                  setRevisedBillIssued(preset.input.computerizedRevisedBillIssued);
                }}
                className="hg-surface-alt min-h-[44px] rounded-full border px-2.5 py-1 text-[11px] font-bold hover:border-indigo-500"
              >
                {isUrdu ? preset.labelUr : preset.labelEn}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div>
              <label htmlFor="inst-principal" className="mb-1 block text-xs font-bold">
                {isUrdu ? (
                  <>
                    اصل رقم (<BdiNum>Rs</BdiNum>)
                  </>
                ) : (
                  'Principal (PKR)'
                )}
              </label>
              <NumericInput id="inst-principal" value={principalPkr} onChangeValue={setPrincipalPkr} />
            </div>
            <div>
              <label htmlFor="inst-num" className="mb-1 block text-xs font-bold">
                {isUrdu ? 'قسط نمبر' : 'Installment #'}
              </label>
              <NumericInput
                id="inst-num"
                integerOnly
                value={installmentNum}
                onChangeValue={setInstallmentNum}
              />
            </div>
            <div>
              <label htmlFor="inst-days" className="mb-1 block text-xs font-bold">
                {isUrdu ? 'دن' : 'Days'}
              </label>
              <NumericInput
                id="inst-days"
                integerOnly
                value={daysElapsedInst}
                onChangeValue={setDaysElapsedInst}
              />
            </div>
            <div>
              <label htmlFor="inst-charged" className="mb-1 block text-xs font-bold">
                {isUrdu ? 'وصول شدہ مارک اپ' : 'Charged Markup'}
              </label>
              <NumericInput
                id="inst-charged"
                value={chargedMarkupPkr}
                onChangeValue={setChargedMarkupPkr}
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-3 text-xs font-semibold">
            <label className="hg-surface-alt flex items-center gap-2 rounded-lg border p-2.5">
              <input
                type="checkbox"
                checked={paidOnTime}
                onChange={(e) => setPaidOnTime(e.target.checked)}
              />
              <span>{isUrdu ? 'وقت پر ادائیگی' : 'Paid On Time'}</span>
            </label>
            <label className="hg-surface-alt flex items-center gap-2 rounded-lg border p-2.5">
              <input
                type="checkbox"
                checked={revisedBillIssued}
                onChange={(e) => setRevisedBillIssued(e.target.checked)}
              />
              <span>
                {isUrdu ? (
                  <>
                    کمپیوٹرائزڈ نظرثانی بل جاری (<BdiNum>CSM 6.8.4</BdiNum>)
                  </>
                ) : (
                  'Computerized Revised Bill Issued'
                )}
              </span>
            </label>
          </div>

          <div
            data-testid="csm-installment-result"
            className={`rounded-xl border-2 p-3.5 text-xs space-y-1 ${
              installmentAudit.overchargePaisa > 0 ? 'hg-danger-soft' : 'hg-accent-soft'
            }`}
          >
            <div className="font-bold">
              {isUrdu ? 'متوقع قانونی مارک اپ: ' : 'Legal Expected Markup: '}
              <PkrAmount paisa={installmentAudit.expectedMarkupPaisa} showDecimals /> |{' '}
              {isUrdu ? 'زائد وصولی: ' : 'Overcharge: '}
              <PkrAmount paisa={installmentAudit.overchargePaisa} showDecimals />
            </div>
            <p>{isUrdu ? installmentAudit.finding.summaryUr : installmentAudit.finding.summaryEn}</p>
          </div>
        </section>

        {/* 4. CSM 8.5.3 Statutory RCO Fee Check */}
        <section
          className={
            isVisible('rco')
              ? `hg-surface space-y-4 rounded-2xl border-2 p-5 shadow-sm sm:p-6 ${
                  activeTab === 'all' ? 'lg:col-span-6' : 'lg:col-span-12'
                }`
              : 'hidden'
          }
        >
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-5 w-5 shrink-0 text-rose-600" aria-hidden="true" />
            <h2 className="text-lg font-bold">
              {isUrdu ? (
                <>
                  آر سی او (RCO) فیس آڈیٹر (<BdiNum>CSM 8.5.3</BdiNum>)
                </>
              ) : (
                'Statutory RCO Fee Auditor (CSM 8.5.3)'
              )}
            </h2>
          </div>

          <div
            className="flex flex-wrap gap-1.5"
            role="group"
            aria-label={isUrdu ? 'RCO فیس کے نمونے' : 'RCO Fee Presets'}
          >
            {CSM_853_RCO_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                data-testid={`csm-853-preset-${preset.id}`}
                onClick={() => {
                  setArrearPkr(String(Math.round(preset.input.arrearAmountPaisa / 100)));
                  setMeterRemovedEro(preset.input.meterRemovedWithEro);
                  setChargedRcoPkr(String(Math.round(preset.input.chargedRcoFeePaisa / 100)));
                }}
                className="hg-surface-alt min-h-[44px] rounded-full border px-2.5 py-1 text-[11px] font-bold hover:border-indigo-500"
              >
                {isUrdu ? preset.labelUr : preset.labelEn}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="rco-arrear" className="mb-1 block text-xs font-bold">
                {isUrdu ? (
                  <>
                    بقایا رقم (<BdiNum>Rs</BdiNum>)
                  </>
                ) : (
                  'Arrear Amount (PKR)'
                )}
              </label>
              <NumericInput id="rco-arrear" value={arrearPkr} onChangeValue={setArrearPkr} />
            </div>
            <div>
              <label htmlFor="rco-charged" className="mb-1 block text-xs font-bold">
                {isUrdu ? (
                  <>
                    طلب کردہ RCO فیس (<BdiNum>Rs</BdiNum>)
                  </>
                ) : (
                  'Charged RCO Fee (PKR)'
                )}
              </label>
              <NumericInput id="rco-charged" value={chargedRcoPkr} onChangeValue={setChargedRcoPkr} />
            </div>
          </div>

          <label className="hg-surface-alt flex items-center gap-2 rounded-lg border p-2.5 text-xs font-semibold">
            <input
              id="rco-ero-checkbox"
              type="checkbox"
              checked={meterRemovedEro}
              onChange={(e) => setMeterRemovedEro(e.target.checked)}
            />
            <span>
              {isUrdu ? (
                <>
                  ERO کے تحت میٹر واقعی اتارا گیا تھا (ورنہ فیس <BdiNum>Rs 0</BdiNum>)
                </>
              ) : (
                <>
                  Meter was physically removed under an ERO (<BdiNum>Rs 0</BdiNum> otherwise)
                </>
              )}
            </span>
          </label>

          <div
            data-testid="csm-rco-result"
            className={`rounded-xl border-2 p-3.5 text-xs space-y-1 ${
              rcoAudit.overchargePaisa > 0 ? 'hg-danger-soft' : 'hg-accent-soft'
            }`}
          >
            <div className="font-bold">
              {isUrdu ? 'قانونی RCO فیس: ' : 'Statutory RCO Fee: '}
              <PkrAmount paisa={rcoAudit.statutoryFeePaisa} /> |{' '}
              {isUrdu ? 'زائد فیس: ' : 'Overcharge: '}
              <PkrAmount paisa={rcoAudit.overchargePaisa} />
            </div>
            <p>{isUrdu ? rcoAudit.finding.summaryUr : rcoAudit.finding.summaryEn}</p>
          </div>
        </section>

        {/* 5a. CSM 10.3.1(d) Bank Scroll / Wallet Cutoff PKT Check */}
        <section
          className={
            isVisible('shields')
              ? `hg-surface space-y-4 rounded-2xl border-2 p-5 shadow-sm sm:p-6 ${
                  activeTab === 'all' ? 'lg:col-span-6' : 'lg:col-span-12'
                }`
              : 'hidden'
          }
        >
          <div className="flex items-center gap-2">
            <Clock className="h-5 w-5 shrink-0" aria-hidden="true" />
            <h2 className="text-lg font-bold">
              {isUrdu ? (
                <>
                  بینک اسکرول / والٹ کٹ آف چیک (<BdiNum>CSM 10.3.1(d)</BdiNum>)
                </>
              ) : (
                'Lost Bank Scroll / Wallet PKT Cutoff (CSM 10.3.1(d))'
              )}
            </h2>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div>
              <label htmlFor="pay-channel" className="mb-1 block text-xs font-bold">
                {isUrdu ? 'ذریعہ ادائیگی' : 'Channel'}
              </label>
              <select
                id="pay-channel"
                value={payChannel}
                onChange={(e) => setPayChannel(e.target.value as PaymentCutoffInput['channel'])}
                className="hg-surface min-h-[44px] w-full rounded-xl border-2 px-2 py-2 text-xs font-semibold"
              >
                <option value="nayapay">NayaPay</option>
                <option value="jazzcash">JazzCash</option>
                <option value="easypaisa">EasyPaisa</option>
                <option value="raast">Raast / 1LINK</option>
                <option value="bank_branch">{isUrdu ? 'بینک برانچ' : 'Bank Branch'}</option>
              </select>
            </div>
            <div>
              <label htmlFor="pay-due" className="mb-1 block text-xs font-bold">
                {isUrdu ? 'آخری تاریخ' : 'Due Date'}
              </label>
              <input
                id="pay-due"
                type="date"
                dir="ltr"
                value={dueDateStr}
                onChange={(e) => setDueDateStr(e.target.value)}
                className="num-ltr hg-surface min-h-[44px] w-full rounded-xl border-2 px-2 py-2 text-xs font-semibold"
              />
            </div>
            <div>
              <label htmlFor="pay-date" className="mb-1 block text-xs font-bold">
                {isUrdu ? 'ادائیگی کی تاریخ' : 'Paid Date'}
              </label>
              <input
                id="pay-date"
                type="date"
                dir="ltr"
                value={paidDateStr}
                onChange={(e) => setPaidDateStr(e.target.value)}
                className="num-ltr hg-surface min-h-[44px] w-full rounded-xl border-2 px-2 py-2 text-xs font-semibold"
              />
            </div>
            <div>
              <label htmlFor="pay-hour" className="mb-1 block text-xs font-bold">
                {isUrdu ? (
                  <>
                    PKT گھنٹہ (<BdiNum>0-23</BdiNum>)
                  </>
                ) : (
                  'PKT Hour (0-23)'
                )}
              </label>
              <NumericInput id="pay-hour" integerOnly value={paidHourPkt} onChangeValue={setPaidHourPkt} />
            </div>
          </div>

          <div
            data-testid="csm-cutoff-result"
            className={`rounded-xl border-2 p-3.5 text-xs space-y-2 ${
              paymentCutoff.doNotDoublePay ? 'hg-warn-soft' : 'hg-surface-alt'
            }`}
          >
            <p className="font-bold">{isUrdu ? paymentCutoff.alertUr : paymentCutoff.alertEn}</p>
            <p className="hg-surface rounded-lg border p-2.5 font-medium">
              {isUrdu ? paymentCutoff.waiverDraftUr : paymentCutoff.waiverDraftEn}
            </p>
          </div>
        </section>

        {/* 5b. CSM 4.3.6 Vacant / "SS" Shield */}
        <section
          className={
            isVisible('shields')
              ? 'hg-surface space-y-4 rounded-2xl border-2 p-5 shadow-sm sm:p-6 lg:col-span-6'
              : 'hidden'
          }
        >
          <div className="flex items-center gap-2">
            <Home className="h-5 w-5 shrink-0" aria-hidden="true" />
            <h2 className="text-lg font-bold">
              {isUrdu ? (
                <>
                  خالی گھر / صفر یونٹ (SS) تحفظ (<BdiNum>CSM 4.3.6</BdiNum>)
                </>
              ) : (
                'Vacant / "SS" 0-Unit Detection Shield (CSM 4.3.6)'
              )}
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="hg-surface-alt flex items-center gap-2 rounded-lg border p-2.5 text-xs font-semibold">
              <input
                id="csm-vacant-checkbox"
                type="checkbox"
                checked={ssVacantChecked}
                onChange={(e) => {
                  setSsVacantChecked(e.target.checked);
                  onChangeInput?.({
                    ...input,
                    isVacantPremises: e.target.checked,
                    meterStatusCode: e.target.checked ? 'SS' : 'NORMAL'
                  });
                }}
              />
              <span>
                {isUrdu ? 'مکان خالی / میٹر SS ہے' : 'Premises Vacant / Meter Marked "SS"'}
              </span>
            </label>
            <div>
              <label htmlFor="csm-vacant-arrears" className="mb-1 block text-xs font-bold">
                {isUrdu ? (
                  <>
                    اوسط / ڈیٹیکشن بقایا (<BdiNum>Rs</BdiNum>)
                  </>
                ) : (
                  'Charged Detection/Average (PKR)'
                )}
              </label>
              <NumericInput
                id="csm-vacant-arrears"
                value={ssArrearsPkr}
                onChangeValue={(val) => {
                  setSsArrearsPkr(val);
                  const num = parseNumericInput(val);
                  onChangeInput?.({
                    ...input,
                    billedDetectionOrAveragePaisa: num !== null ? Math.round(num * 100) : 0
                  });
                }}
              />
            </div>
          </div>

          <div
            data-testid="csm-vacant-result"
            className={`rounded-xl border-2 p-3.5 text-xs space-y-1 ${
              vacantAudit.finding?.severity === 'violation' ? 'hg-danger-soft' : 'hg-accent-soft'
            }`}
          >
            <div className="font-bold">
              {isUrdu ? 'قانونی کم از کم چارج: ' : 'Statutory Minimum Charge: '}
              <PkrAmount paisa={vacantAudit.expectedMinPaisa} showDecimals />
            </div>
            <p>
              {vacantAudit.finding
                ? isUrdu
                  ? vacantAudit.finding.summaryUr
                  : vacantAudit.finding.summaryEn
                : isUrdu
                  ? 'خالی گھر یا SS حالت منتخب کر کے غیر قانونی ڈیٹیکشن چارج چیک کریں۔'
                  : 'Enable Vacant / "SS" above to audit unlawful arbitrary detection or average billing.'}
            </p>
          </div>
        </section>

        {/* 5c. CSM 8.2.9 Tenant Disconnection Protection */}
        <section
          className={
            isVisible('shields')
              ? 'hg-surface space-y-4 rounded-2xl border-2 p-5 shadow-sm sm:p-6 lg:col-span-6'
              : 'hidden'
          }
        >
          <div className="flex items-center gap-2">
            <UserCheck className="h-5 w-5 shrink-0" aria-hidden="true" />
            <h2 className="text-lg font-bold">
              {isUrdu ? (
                <>
                  کرایہ دار اور زیرِ التوا شکایت تحفظ (<BdiNum>CSM 8.2.9</BdiNum>)
                </>
              ) : (
                'Tenant & Disconnection Protection (CSM 8.2.9)'
              )}
            </h2>
          </div>

          <div className="flex flex-wrap gap-3 text-xs font-semibold">
            <label className="hg-surface-alt flex items-center gap-2 rounded-lg border p-2.5">
              <input
                id="csm-tenant-checkbox"
                type="checkbox"
                checked={tenantNoCnic}
                onChange={(e) => {
                  setTenantNoCnic(e.target.checked);
                  onChangeInput?.({
                    ...input,
                    isTenantWithoutLandlordCnic: e.target.checked
                  });
                }}
              />
              <span>
                {isUrdu
                  ? 'کرایہ دار (مالک مکان CNIC کے بغیر)'
                  : 'Tenant Without Landlord CNIC'}
              </span>
            </label>
            <label className="hg-surface-alt flex items-center gap-2 rounded-lg border p-2.5">
              <input
                id="csm-pending-complaint-checkbox"
                type="checkbox"
                checked={pendingComplaint}
                onChange={(e) => {
                  setPendingComplaint(e.target.checked);
                  onChangeInput?.({
                    ...input,
                    hasPendingWrittenComplaint: e.target.checked
                  });
                }}
              />
              <span>
                {isUrdu
                  ? 'تحریری بل شکایت زیرِ التوا ہے'
                  : 'Pending Written Billing Complaint'}
              </span>
            </label>
          </div>

          <div
            data-testid="csm-tenant-result"
            className="hg-accent-soft rounded-xl border-2 p-3.5 text-xs space-y-1"
          >
            <div className="font-bold">
              {tenantAudit ? (
                isUrdu ? (
                  tenantAudit.titleUr
                ) : (
                  tenantAudit.titleEn
                )
              ) : isUrdu ? (
                <>
                  <BdiNum>NEPRA CSM 8.2.9</BdiNum> کرایہ دار تحفظ
                </>
              ) : (
                'NEPRA CSM 8.2.9 Disconnection Bar'
              )}
            </div>
            <p>
              {tenantAudit
                ? isUrdu
                  ? tenantAudit.summaryUr
                  : tenantAudit.summaryEn
                : isUrdu
                  ? 'تحریری بل شکایت زیرِ التوا ہونے تک بجلی منقطع نہیں کی جا سکتی۔ کرایہ دار مالک کے CNIC کے بغیر شکایت درج کر سکتا ہے۔'
                  : 'Supply cannot be disconnected while a written billing complaint is pending; tenants can file using tenancy agreement + Ref No. without landlord CNIC.'}
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
