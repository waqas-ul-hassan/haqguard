import { NEPRA_DATA } from './data.js';

export type SupportedLocale = 'en' | 'ur';

const en = {
  appTitle: 'HaqGuard',
  appSubtitle: 'Offline NEPRA Electricity Bill Auditor & Citizen Shield',
  disclaimer:
    'Independent citizen utility-literacy tool. Not affiliated with WAPDA, NEPRA, PITC, or any DISCO. Never enter CNICs or OTPs.',
  toggleLanguage: 'اردو',
  toggleSunlight: 'Sunlight 21:1',
  toggleParentMode: 'Parent Mode',
  judgeTourBtn: '60s Judge Tour',
  headerToolsMenu: 'Tools',
  headerToolsAriaLabel: 'View and accessibility tools',
  headerDevicesBtn: 'Devices',
  offlineReadyBadge: '100% Offline Zero-AI Core Ready',
  tabAudit: 'Bill Auditor',
  tabCdd: 'CDD Predictor',
  tabFirewall: 'Event & 2nd Meter',
  tabCsmTools: 'CSM Tools & Scam',
  tabVault: 'Case Vault',
  parentCardCheckBill: 'Check My Bill',
  parentCardSave200: 'Save 200-Unit Limit',
  parentCardSpeakNumbers: 'Speak Numbers (Urdu / English)',
  voiceReadAloud: 'Read Verdict Aloud',
  traceHeading: 'Neuro-Symbolic Agent Tool-Use Trace',
  humanGateTitle: 'Human Approval Gate (Mandatory)',
  humanGateBody:
    'HaqGuard never auto-submits complaints. Confirm your wall-meter reading and reference number are truthful before unlocking SDO / CCMS / Wafaqi Mohtasib drafts.',
  humanGateConfirm: 'I Confirm & Unlock Packet',
  humanGateCancel: 'Cancel',
  sdoPacketTitle: 'Official Billing Correction Application (Copy 1 & Copy 2 Diary Stamp)',
  sdoDiaryBoxTitle: 'Copy 2 — SDO Diary No. & Receiving Stamp / ڈائری نمبر اور وصولی مہر',
  wafaqiMohtasibHeading: `Day-${NEPRA_DATA.meta.wafaqiMohtasib.escalationDayThreshold} Wafaqi Mohtasib Escalation (Free, ${NEPRA_DATA.meta.wafaqiMohtasib.regionalOfficesCount} Offices, >${NEPRA_DATA.meta.wafaqiMohtasib.implementationRatePercent}% Implementation)`,
  complaintLockedBanner:
    'Anti-Abuse Guard: Complaint submission is locked because your meter reading, <=30 billing days, and tariff math match.',

  // Hero section
  heroTitle: 'Verify Your Electricity Bill Under NEPRA Law',
  heroSubtitle:
    'Audit slab math, >30-day pro-rata traps, and wall-meter readings 100% offline before paying or filing an SDO complaint.',
  heroBadgeSro: `${NEPRA_DATA.meta.sro} Verified`,
  heroBadgeOffline: 'Zero-AI Offline Core',
  heroSroVerifiedSuffix: 'Verified',
  heroOfflineCoreTag: 'Offline Core',
  heroCsmReadyTag: 'Ready',
  heroPrimaryCta: 'Check My Bill Now',
  heroSecondaryCta: 'Protect 200-Unit Limit',
  heroQuickAuditHint: 'No CNIC, no OTP, and no login required.',

  // Guided shell navigation
  guidedStepsAriaLabel: 'Guided workflow steps',
  primaryNavAriaLabel: 'Primary sections',
  guidedStep1: 'Audit Bill',
  guidedStep2: 'Protect 200-Unit Slab',
  guidedStep3: 'File SDO / CCMS Packet',

  // Progress rail
  progressRailTitle: '6-Step Neuro-Symbolic Audit Rail',
  progressStep1: 'Bill Perception',
  progressStep2: 'Digit Normalization',
  progressStep3: 'Wall-Meter Check',
  progressStep4: 'CSM Pro-Rata',
  progressStep5: 'NEPRA Tariff Math',
  progressStep6: 'Citizen Approval',
  progressStepDone: 'Completed',
  progressStepActive: 'In Progress',
  progressStepPending: 'Pending',

  // Voice fallback toasts
  voiceListening: 'Listening... Speak your units or reference number clearly.',
  voiceStopped: 'Voice capture stopped.',
  voiceUnsupportedToast:
    'Voice recognition is unavailable in this browser. Please type your numbers directly.',
  voicePermissionDeniedToast:
    'Microphone permission was denied. Switched to manual number entry.',
  voiceNoSpeechToast:
    'No clear speech detected. Please try again or enter digits manually.',
  voiceManualFallbackHint: 'Offline fallback active: manual and preset entry always work.',
  voiceParsedToast: 'Spoken numbers recognized and converted to standard digits.',

  // Diff bar
  diffBarTitle: 'Billed vs. NEPRA Expected Comparison',
  diffBilledLabel: 'Billed Amount',
  diffExpectedLabel: 'NEPRA Expected',
  diffVarianceLabel: 'Identified Variance',
  diffOverchargeDetected: 'Potential Overcharge Detected',
  diffFairBillConfirmed: 'Bill Matches NEPRA Tariff',
  diffUnitsNormalized: '30-Day Normalized Units',
  diffProvenanceAi: 'AI Extracted',
  diffProvenanceEdited: 'User Edited',
  diffProvenancePreset: 'Offline Preset',
  diffProvenanceManual: 'Manual Entry',

  // Appliance lab & CDD
  applianceLabTitle: 'Appliance Reduction Lab (Save 200-Unit Shield)',
  applianceLabSubtitle:
    'Simulate daily hour cuts on high-load appliances to stay at or below 200 units and avoid the 6-month cliff.',
  applianceRescueBtn: '1-Click Rescue <= 200 kWh',
  applianceResetBtn: 'Reset Cuts',
  applianceSavingsLabel: 'Estimated Monthly Savings',
  applianceProjectedUnits: 'Projected Month-End Units',
  applianceSafeLimit: '200-Unit Protected Limit',
  applianceCliffAvoided: '6-Month Protected Cliff Avoided',
  applianceIcsDownload: 'Download Day-25 & Day-30 Calendar Reminder (.ics)',

  // Solar comparator
  solarComparatorTitle: '2026 Solar Net-Billing vs. Legacy Net-Metering',
  solarComparatorSubtitle:
    'Compare S.R.O. 251(I)/2026 Net-Billing against grandfathered S.R.O. 892/2015 & S.R.O. 547(I)/2026 terms.',
  solarNetBilling2026: '2026 Net-Billing (5-Year Term)',
  solarLegacyNetMetering: 'Legacy Net-Metering (7-Year Grandfathered)',
  solarSanctionedCapWarning: 'Export exceeds 100% sanctioned load cap.',
  solarExpansionVoidWarning:
    'Warning: Expanding capacity may void pre-Feb 2026 grandfathering under Reg. 21(2).',
  solarAnnualSavingsLabel: 'Estimated Annual Net Credit',
  solarPaybackLabel: 'Estimated Payback Period',

  // Compliance drawer
  complianceDrawerTitle: 'PECA 2016 & NEPRA Compliance Shield',
  complianceDrawerSubtitle:
    'How HaqGuard protects citizen privacy and statutory accuracy.',
  complianceSroBadge: `Tariff Engine: ${NEPRA_DATA.meta.sro}`,
  complianceCsmBadge: 'Consumer Service Manual (Nov 2025)',
  compliancePecaBadge: 'PECA 2016 Safe (Zero Scraping / Zero Auto-Submit)',
  complianceZeroCnicNotice:
    'HaqGuard never asks for, stores, or transmits your CNIC, mobile OTP, or PITC credentials.',
  complianceNonAffiliationTitle: 'Independent Citizen Tool — Not a Government Portal',
  complianceCloseBtn: 'Close Compliance Drawer'
} as const;

export type TranslationKey = keyof typeof en;

const ur: Record<TranslationKey, string> = {
  appTitle: 'حق گارڈ',
  appSubtitle: 'آف لائن نیپرا بجلی بل آڈیٹر اور شہری تحفظ نظام',
  disclaimer:
    'یہ ایک آزاد شہری معاون ٹول ہے اور واپڈا، نیپرا، پی آئی ٹی سی یا کسی ڈسکو سے منسلک نہیں۔ شناختی کارڈ یا او ٹی پی ہرگز درج نہ کریں۔',
  toggleLanguage: 'English',
  toggleSunlight: 'دھوپ موڈ 21:1',
  toggleParentMode: 'والدین موڈ',
  judgeTourBtn: '60 سیکنڈ ٹور',
  headerToolsMenu: 'ٹولز',
  headerToolsAriaLabel: 'منظر اور سہولت کے ٹولز',
  headerDevicesBtn: 'ڈیوائسز',
  offlineReadyBadge: '100% آف لائن زیرو-اے آئی بنیادی نظام تیار',
  tabAudit: 'بل آڈیٹر',
  tabCdd: 'موسمی یونٹ پیش گوئی',
  tabFirewall: 'ایونٹ اور دوسرا میٹر',
  tabCsmTools: 'قانونی ٹولز اور فراڈ چیک',
  tabVault: 'کیس ریکارڈ',
  parentCardCheckBill: 'میرا بل چیک کریں',
  parentCardSave200: '200 یونٹ حد بچائیں',
  parentCardSpeakNumbers: 'آواز سے نمبر بتائیں (اردو / انگریزی)',
  voiceReadAloud: 'نتیجہ سنیں',
  traceHeading: 'نیورو سمبولک ایجنٹ ٹول ٹریس',
  humanGateTitle: 'انسانی منظوری کا لازمی مرحلہ',
  humanGateBody:
    'حق گارڈ خودکار شکایت جمع نہیں کرتا۔ سرکاری ایس ڈی او / سی سی ایم ایس / وفاقی محتسب درخواست کھولنے سے پہلے تصدیق کریں کہ میٹر ریڈنگ اور ریفرنس نمبر درست ہیں۔',
  humanGateConfirm: 'تصدیق کریں اور پیکیٹ کھولیں',
  humanGateCancel: 'منسوخ کریں',
  sdoPacketTitle: 'بجلی بل درستگی کی درخواست (کاپی 1 اور کاپی 2 ڈائری مہر)',
  sdoDiaryBoxTitle: 'کاپی 2 — ڈائری نمبر اور وصولی مہر / Diary No. & Receiving Stamp',
  wafaqiMohtasibHeading: `دن ${NEPRA_DATA.meta.wafaqiMohtasib.escalationDayThreshold} وفاقی محتسب اپیل (مفت، ${NEPRA_DATA.meta.wafaqiMohtasib.regionalOfficesCount} دفاتر، ${NEPRA_DATA.meta.wafaqiMohtasib.implementationRatePercent}% سے زائد عملدرآمد)`,
  complaintLockedBanner:
    'غلط شکایت روک تھام: آپ کی میٹر ریڈنگ، بل کے دن (30 یا کم) اور نیپرا حساب درست ہیں، اس لیے شکایت کا بٹن بند ہے۔',

  // ہیرو سیکشن
  heroTitle: 'نیپرا قانون کے مطابق اپنے بجلی بل کی تصدیق کریں',
  heroSubtitle:
    'بل ادا کرنے یا ایس ڈی او کو شکایت دینے سے پہلے سلیب حساب، 30 دن سے زائد پرو ریٹا اور میٹر ریڈنگ کی 100 فیصد آف لائن جانچ کریں۔',
  heroBadgeSro: `${NEPRA_DATA.meta.sro} کے مطابق تصدیق شدہ`,
  heroBadgeOffline: 'مکمل آف لائن بنیادی نظام',
  heroSroVerifiedSuffix: 'کے مطابق تصدیق شدہ',
  heroOfflineCoreTag: 'آف لائن بنیادی نظام',
  heroCsmReadyTag: 'تیار',
  heroPrimaryCta: 'ابھی میرا بل چیک کریں',
  heroSecondaryCta: '200 یونٹ حد بچائیں',
  heroQuickAuditHint: 'شناختی کارڈ، او ٹی پی یا لاگ ان کی کوئی ضرورت نہیں۔',

  // رہنما نیویگیشن مراحل
  guidedStepsAriaLabel: 'رہنما مراحل',
  primaryNavAriaLabel: 'بنیادی حصے',
  guidedStep1: 'بل کا آڈٹ',
  guidedStep2: '200 یونٹ سلیب بچائیں',
  guidedStep3: 'ایس ڈی او / CCMS درخواست',

  // پیش رفت ریل
  progressRailTitle: '6 مراحل پر مشتمل نیورو سمبولک آڈٹ',
  progressStep1: 'بل کی تفصیل',
  progressStep2: 'ہندسوں کی تصدیق',
  progressStep3: 'دیوار میٹر جانچ',
  progressStep4: 'پرو ریٹا قانون',
  progressStep5: 'نیپرا ٹیرف حساب',
  progressStep6: 'شہری کی منظوری',
  progressStepDone: 'مکمل',
  progressStepActive: 'جاری ہے',
  progressStepPending: 'باقی ہے',

  // آواز فال بیک اطلاعات
  voiceListening: 'سنا جا رہا ہے... براہ کرم اپنے یونٹ یا ریفرنس نمبر واضح بولیں۔',
  voiceStopped: 'آواز کی ریکارڈنگ بند ہو گئی۔',
  voiceUnsupportedToast:
    'اس براؤزر میں آواز کی سہولت دستیاب نہیں ہے۔ براہ کرم نمبر خود درج کریں۔',
  voicePermissionDeniedToast:
    'مائیکروفون کی اجازت نہیں ملی۔ براہ کرم نمبر خود ٹائپ کریں۔',
  voiceNoSpeechToast:
    'واضح آواز سنائی نہیں دی۔ دوبارہ کوشش کریں یا نمبر خود درج کریں۔',
  voiceManualFallbackHint: 'آف لائن متبادل دستیاب ہے: دستی اور نمونہ اندراج ہمیشہ کام کرتے ہیں۔',
  voiceParsedToast: 'بولی گئی رقم اور ہندسے کامیابی سے معیاری شکل میں تبدیل ہو گئے۔',

  // موازنہ بار (ڈف بار)
  diffBarTitle: 'بل شدہ رقم بمقابلہ نیپرا قانونی حساب',
  diffBilledLabel: 'بل پر درج رقم',
  diffExpectedLabel: 'نیپرا قانونی رقم',
  diffVarianceLabel: 'نشاندہی شدہ فرق',
  diffOverchargeDetected: 'اضافی بلنگ کی نشاندہی ہوئی ہے',
  diffFairBillConfirmed: 'بل نیپرا ٹیرف کے عین مطابق ہے',
  diffUnitsNormalized: '30 دن کے معیاری یونٹ',
  diffProvenanceAi: 'اے آئی سے اخذ شدہ',
  diffProvenanceEdited: 'صارف کا ترمیم شدہ',
  diffProvenancePreset: 'آف لائن نمونہ',
  diffProvenanceManual: 'دستی اندراج',

  // آلات بچت لیب
  applianceLabTitle: 'گھریلو آلات بچت لیب (200 یونٹ تحفظ)',
  applianceLabSubtitle:
    'زیادہ بجلی لینے والے آلات کے اوقات کم کر کے 200 یونٹ کے اندر رہیں اور 6 ماہ کے بھاری نقصان سے بچیں۔',
  applianceRescueBtn: '1 کلک بچت (200 یونٹ سے کم)',
  applianceResetBtn: 'کمی ری سیٹ کریں',
  applianceSavingsLabel: 'ماہانہ متوقع بچت',
  applianceProjectedUnits: 'مہینے کے آخر میں متوقع یونٹ',
  applianceSafeLimit: '200 یونٹ محفوظ حد',
  applianceCliffAvoided: '6 ماہ کا اضافی سلیب نقصان ٹل گیا',
  applianceIcsDownload: 'دن 25 اور دن 30 کی کیلنڈر یاددہانی ڈاؤن لوڈ کریں',

  // سولر موازنہ
  solarComparatorTitle: '2026 نیٹ بلنگ بمقابلہ پرانی نیٹ میٹرنگ',
  solarComparatorSubtitle:
    'ایس آر او 251(I)/2026 نیٹ بلنگ کا پرانی گرینڈ فادرڈ نیٹ میٹرنگ شرائط سے موازنہ کریں۔',
  solarNetBilling2026: '2026 نیٹ بلنگ (5 سالہ معاہدہ)',
  solarLegacyNetMetering: 'پرانی نیٹ میٹرنگ (7 سالہ تحفظ)',
  solarSanctionedCapWarning: 'برآمد شدہ یونٹ منظور شدہ لوڈ کی 100 فیصد حد سے زیادہ ہیں۔',
  solarExpansionVoidWarning:
    'انتباہ: سولر صلاحیت بڑھانے سے فروری 2026 سے پہلے کا قانونی تحفظ ختم ہو سکتا ہے۔',
  solarAnnualSavingsLabel: 'سالانہ متوقع خالص کریڈٹ',
  solarPaybackLabel: 'لاگت واپسی کی متوقع مدت',

  // قانونی و رازداری دراز
  complianceDrawerTitle: 'پیکا 2016 اور نیپرا قانونی تحفظ',
  complianceDrawerSubtitle:
    'حق گارڈ شہری کی رازداری اور قانونی درستگی کی حفاظت کیسے کرتا ہے۔',
  complianceSroBadge: `ٹیرف انجن: ${NEPRA_DATA.meta.sro}`,
  complianceCsmBadge: 'کنزیومر سروس مینول (نومبر 2025)',
  compliancePecaBadge: 'پیکا 2016 محفوظ (بغیر اسکریپنگ اور خودکار ارسال کے)',
  complianceZeroCnicNotice:
    'حق گارڈ کبھی بھی آپ کا شناختی کارڈ، موبائل او ٹی پی یا پی آئی ٹی سی لاگ ان نہیں مانگتا اور نہ محفوظ کرتا ہے۔',
  complianceNonAffiliationTitle: 'آزاد شہری ٹول — کوئی سرکاری پورٹل نہیں',
  complianceCloseBtn: 'قانونی تفصیل بند کریں'
};

export const I18N_DICTIONARY = {
  en,
  ur
} as const satisfies Record<SupportedLocale, Record<TranslationKey, string>>;

export type I18nKey = TranslationKey;
