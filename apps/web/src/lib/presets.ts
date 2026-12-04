import type { BillAuditInput } from '@haqguard/core';

export interface BillPreset {
  id: string;
  labelEn: string;
  labelUr: string;
  badgeEn: string;
  badgeUr: string;
  input: BillAuditInput;
}

export const BILL_PRESETS: readonly BillPreset[] = [
  {
    id: 'pro_rata_trap',
    labelEn: 'CSM 6.1.1.1 Pro-Rata >30d Trap',
    labelUr: '35 دن کا پرو ریٹا جال (218 یونٹ)',
    badgeEn: 'Violation Demo',
    badgeUr: 'خلاف ورزی ڈیمو',
    input: {
      utility: 'LESCO',
      referenceNumber: '14231100458912',
      billingMonth: '2026-06',
      billingDays: 35,
      phase: 1,
      sanctionedLoadKw: 1,
      billedUnits: 218,
      previousReading: 4100,
      billCurrentReading: 4318,
      wallMeterReading: 4318,
      hasSixMonthProtectedHistory: true,
      twelveMonthMaxUnits: 195,
      isFiler: true,
      isCantonment: false,
      fpaPkrPerUnit: 0,
      qtaPkrPerUnit: -1.9857,
      billedTotalPaisa: 1_120_000,
      billedPtvFeePaisa: 3500,
      meterStatusCode: 'NORMAL',
      isVacantPremises: false,
      billedDetectionOrAveragePaisa: 0,
      isTenantWithoutLandlordCnic: false,
      hasPendingWrittenComplaint: false,
      isGenuineHomeEventSpike: false,
      extractionSource: 'manual'
    }
  },
  {
    id: 'genuine_event_lock',
    labelEn: 'Genuine Home Event (Anti-Abuse Lock)',
    labelUr: 'اصل تقریب کا بل (شکایت بند)',
    badgeEn: 'Anti-Abuse Lock',
    badgeUr: 'غلط شکایت روک',
    input: {
      utility: 'IESCO',
      referenceNumber: '09112233445566',
      billingMonth: '2026-06',
      billingDays: 30,
      phase: 1,
      sanctionedLoadKw: 1,
      billedUnits: 245,
      previousReading: 5000,
      billCurrentReading: 5245,
      wallMeterReading: 5245,
      hasSixMonthProtectedHistory: true,
      isFiler: true,
      isCantonment: false,
      fpaPkrPerUnit: 0,
      qtaPkrPerUnit: 0,
      billedPtvFeePaisa: 0,
      meterStatusCode: 'NORMAL',
      isVacantPremises: false,
      billedDetectionOrAveragePaisa: 0,
      isTenantWithoutLandlordCnic: false,
      hasPendingWrittenComplaint: false,
      isGenuineHomeEventSpike: true,
      extractionSource: 'manual'
    }
  },
  {
    id: 'wall_meter_inflation',
    labelEn: 'Wall-Meter Over-Reading (+50 kWh)',
    labelUr: 'دیوار میٹر سے زائد ریڈنگ',
    badgeEn: 'Meter Mismatch',
    badgeUr: 'ریڈنگ فرق',
    input: {
      utility: 'GEPCO',
      referenceNumber: '08223344556677',
      billingMonth: '2026-06',
      billingDays: 30,
      phase: 1,
      sanctionedLoadKw: 2,
      billedUnits: 240,
      previousReading: 5000,
      billCurrentReading: 5240,
      wallMeterReading: 5190,
      hasSixMonthProtectedHistory: true,
      isFiler: true,
      isCantonment: false,
      fpaPkrPerUnit: 0,
      qtaPkrPerUnit: 0,
      billedTotalPaisa: 980_000,
      billedPtvFeePaisa: 0,
      meterStatusCode: 'NORMAL',
      isVacantPremises: false,
      billedDetectionOrAveragePaisa: 0,
      isTenantWithoutLandlordCnic: false,
      hasPendingWrittenComplaint: false,
      isGenuineHomeEventSpike: false,
      extractionSource: 'manual'
    }
  },
  {
    id: 'vacant_ss_shield',
    labelEn: 'Vacant / "SS" 0-Unit Detection Shield',
    labelUr: 'بند گھر / صفر یونٹ ڈیٹیکشن تحفظ',
    badgeEn: 'CSM 4.3.6',
    badgeUr: 'قانون 4.3.6',
    input: {
      utility: 'PESCO',
      referenceNumber: '03112233445588',
      billingMonth: '2026-06',
      billingDays: 30,
      phase: 1,
      sanctionedLoadKw: 1,
      billedUnits: 0,
      hasSixMonthProtectedHistory: false,
      isFiler: true,
      isCantonment: false,
      fpaPkrPerUnit: 0,
      qtaPkrPerUnit: 0,
      billedTotalPaisa: 465_000,
      billedPtvFeePaisa: 0,
      meterStatusCode: 'SS',
      isVacantPremises: true,
      billedDetectionOrAveragePaisa: 450_000,
      isTenantWithoutLandlordCnic: true,
      hasPendingWrittenComplaint: true,
      isGenuineHomeEventSpike: false,
      extractionSource: 'manual'
    }
  }
];
