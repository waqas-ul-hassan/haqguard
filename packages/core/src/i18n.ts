import { NEPRA_DATA } from './data.js';

export type SupportedLocale = 'en' | 'ur';

export const I18N_DICTIONARY = {
  en: {
    appTitle: 'HaqGuard',
    appSubtitle: 'Offline NEPRA Electricity Bill Auditor & Citizen Shield',
    disclaimer:
      'Independent citizen utility-literacy tool. Not affiliated with WAPDA, NEPRA, PITC, or any DISCO. Never enter CNICs or OTPs.',
    toggleLanguage: 'اردو',
    toggleSunlight: 'Sunlight 21:1',
    toggleParentMode: 'Parent Mode',
    judgeTourBtn: '60s Judge Tour',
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
      'Anti-Abuse Guard: Complaint submission is locked because your meter reading, <=30 billing days, and tariff math match.'
  },
  ur: {
    appTitle: 'حق گارڈ',
    appSubtitle: 'آف لائن نیپرا بجلی بل آڈیٹر اور شہری تحفظ نظام',
    disclaimer:
      'یہ ایک آزاد شہری معاون ٹول ہے اور واپڈا، نیپرا، پی آئی ٹی سی یا کسی ڈسکو سے منسلک نہیں۔ شناختی کارڈ یا او ٹی پی ہرگز درج نہ کریں۔',
    toggleLanguage: 'English',
    toggleSunlight: 'دھوپ موڈ 21:1',
    toggleParentMode: 'والدین موڈ',
    judgeTourBtn: '60 سیکنڈ ٹور',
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
      'غلط شکایت روک تھام: آپ کی میٹر ریڈنگ، بل کے دن (30 یا کم) اور نیپرا حساب درست ہیں، اس لیے شکایت کا بٹن بند ہے۔'
  }
} as const satisfies Record<SupportedLocale, Record<string, string>>;

export type I18nKey = keyof typeof I18N_DICTIONARY.en;
