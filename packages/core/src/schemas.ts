import { z } from 'zod';

export const UtilityCodeSchema = z.enum([
  'IESCO',
  'LESCO',
  'PESCO',
  'HAZECO',
  'GEPCO',
  'FESCO',
  'MEPCO',
  'HESCO',
  'SEPCO',
  'QESCO',
  'TESCO',
  'KE',
  'AJKED',
  'WPD_GB'
]);
export type UtilityCode = z.infer<typeof UtilityCodeSchema>;

export const TariffCategorySchema = z.enum(['lifeline', 'protected', 'unprotected', 'tou']);
export type TariffCategory = z.infer<typeof TariffCategorySchema>;

export const SlabSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  minUnits: z.number().int().nonnegative(),
  maxUnits: z.number().int().positive().nullable(),
  ratePaisa: z.number().int().nonnegative(),
  fixedChargePerKwPaisa: z.number().int().nonnegative()
});
export type TariffSlab = z.infer<typeof SlabSchema>;

export const UtilityInfoSchema = z.object({
  code: UtilityCodeSchema,
  nameEn: z.string().min(1),
  nameUr: z.string().min(1),
  system: z.enum(['pitc', 'ke', 'non-pitc']),
  billPortalRef: z.string().nullable(),
  refLengthMin: z.number().int().positive(),
  refLengthMax: z.number().int().positive(),
  smsShortcode: z.string().nullable(),
  whatsapp: z.string().nullable(),
  email: z.string().nullable(),
  muctApplicable: z.boolean(),
  noteEn: z.string().min(1),
  noteUr: z.string().min(1)
});
export type UtilityInfo = z.infer<typeof UtilityInfoSchema>;

export const ApplianceSpecSchema = z.object({
  id: z.string().min(1),
  nameEn: z.string().min(1),
  nameUr: z.string().min(1),
  watts: z.number().positive(),
  defaultCutHoursPerDay: z.number().nonnegative()
});
export type ApplianceSpec = z.infer<typeof ApplianceSpecSchema>;

export const CityClimateProfileSchema = z.object({
  id: z.string().min(1),
  nameEn: z.string().min(1),
  nameUr: z.string().min(1),
  lat: z.number(),
  lon: z.number(),
  monthlyAvgTempC: z.array(z.number()).length(12)
});
export type CityClimateProfile = z.infer<typeof CityClimateProfileSchema>;

export const NepraRegulatoryDataSchema = z.object({
  meta: z.object({
    sro: z.string().min(1),
    effectiveDate: z.string().min(1),
    currency: z.literal('PKR'),
    unit: z.literal('paisa'),
    phase: z.string().min(1),
    note: z.string().min(1),
    csmVersion: z.string().min(1),
    ptvFeeEffectiveZeroDate: z.string().min(1),
    solarNetBillingSros: z.array(z.string().min(1)).min(2),
    secondMeterClarificationRef: z.string().min(1),
    wafaqiMohtasib: z.object({
      escalationDayThreshold: z.number().int().positive(),
      regionalOfficesCount: z.number().int().positive(),
      implementationRatePercent: z.number().positive(),
      feePaisa: z.number().int().nonnegative()
    })
  }),
  tariffs: z.object({
    lifeline: z.object({
      maxSanctionedLoadKw: z.number().positive(),
      requiredPhase: z.literal(1),
      lookbackMonths: z.number().int().positive(),
      maxHistoricalUnits: z.number().int().positive(),
      telescopicPreviousSlabBenefit: z.literal(false),
      fcSurchargePaisaPerUnit: z.number().int().nonnegative(),
      fixedChargePerKwPaisa: z.number().int().nonnegative(),
      minCharge1PhPaisa: z.number().int().nonnegative(),
      minCharge3PhPaisa: z.number().int().nonnegative(),
      slabs: z.array(SlabSchema).min(2)
    }),
    protected: z.object({
      maxSanctionedLoadKwExclusive: z.number().positive(),
      consecutiveMonthsRequired: z.number().int().positive(),
      maxConsecutiveUnits: z.number().int().positive(),
      telescopicPreviousSlabBenefit: z.literal(true),
      fcSurchargePaisaPerUnit: z.number().int().nonnegative(),
      minCharge1PhPaisa: z.number().int().nonnegative(),
      minCharge3PhPaisa: z.number().int().nonnegative(),
      slabs: z.array(SlabSchema).min(2)
    }),
    unprotected: z.object({
      maxSanctionedLoadKwExclusive: z.number().positive(),
      telescopicPreviousSlabBenefit: z.literal(false),
      fcSurchargePaisaPerUnit: z.number().int().nonnegative(),
      minCharge1PhPaisa: z.number().int().nonnegative(),
      minCharge3PhPaisa: z.number().int().nonnegative(),
      slabs: z.array(SlabSchema).min(8)
    }),
    tou: z.object({
      minSanctionedLoadKw: z.number().positive(),
      peakRatePaisa: z.number().int().nonnegative(),
      offPeakRatePaisa: z.number().int().nonnegative(),
      fixedChargePerKwPaisa: z.number().int().nonnegative(),
      fixedChargeLoadRatio: z.number().positive(),
      fcSurchargePaisaPerUnit: z.number().int().nonnegative(),
      minCharge3PhPaisa: z.number().int().nonnegative()
    }),
    solar: z.object({
      netBillingNaeppRatePaisa: z.number().int().nonnegative(),
      legacyNetMeteringNapppRatePaisa: z.number().int().nonnegative(),
      netBillingSro: z.string().min(1),
      netBillingContractYears: z.number().int().positive(),
      legacyContractYears: z.number().int().positive(),
      legacySros: z.array(z.string().min(1)).min(2)
    })
  }),
  taxesAndSurcharges: z.object({
    electricityDutyBps: z.number().int().nonnegative(),
    gstBps: z.number().int().nonnegative(),
    sec235IncomeTaxBpsNonFiler: z.number().int().nonnegative(),
    sec235IncomeTaxBpsFiler: z.number().int().nonnegative(),
    sec235ThresholdPaisa: z.number().int().nonnegative(),
    ptvFeePaisa: z.number().int().nonnegative(),
    defaultFpaPkrPerUnit: z.number(),
    defaultQtaPkrPerUnit: z.number(),
    keMuctSlabs: z.array(
      z.object({
        minUnits: z.number().int().nonnegative(),
        maxUnits: z.number().int().nonnegative().nullable(),
        feePaisa: z.number().int().nonnegative()
      })
    )
  }),
  csmRules: z.object({
    standardBillingDays: z.number().int().positive(),
    wallMeterToleranceKwh: z.number().nonnegative(),
    rolloverDigitLengths: z.array(z.number().int().positive()).min(1),
    pktUtcOffsetMinutes: z.number().int(),
    bankClearingCutoffHourPkt: z.number().int(),
    walletCutoffHourPkt: z.number().int(),
    lpsWaiverSlaHours: z.number().int().positive(),
    installmentFirstOnTimeMarkupBps: z.number().int().nonnegative(),
    installmentAnnualMarkupBps: z.number().int().nonnegative(),
    daysInYear: z.number().int().positive(),
    rcoFeeSlabs: z.array(
      z.object({
        maxArrearPaisa: z.number().int().positive().nullable(),
        feePaisa: z.number().int().nonnegative()
      })
    ),
    officialAllowlistedHosts: z.array(z.string().min(1)).min(5),
    secondMeter: z.object({
      affidavitStampDutyPaisa: z.number().int().nonnegative(),
      urgentFeesPaisa: z.object({
        singlePhase: z.number().int().nonnegative(),
        threePhase: z.number().int().nonnegative()
      })
    }),
    shortenerHosts: z.array(z.string().min(1)),
    officialComplaintEmail: z.string().email(),
    officialCcComplaintEmail: z.string().email(),
    officialPitcSms: z.string().min(1),
    officialKeSms: z.string().min(1),
    officialKeWhatsapp: z.string().min(1),
    officialPescoWhatsapp: z.string().min(1)
  }),
  cddDefaults: z.object({
    baseTempC: z.number(),
    standardMonthDays: z.number().int().positive(),
    recommendedCheckWindowStartDay: z.number().int().positive(),
    recommendedCheckWindowEndDay: z.number().int().positive(),
    defaultBackupEventCostPaisa: z.number().int().nonnegative(),
    defaultSecondMeterConnectionCostPaisa: z.number().int().nonnegative(),
    appliances: z.array(ApplianceSpecSchema).min(6),
    cityClimateProfiles: z.array(CityClimateProfileSchema).min(10)
  }),
  utilities: z.array(UtilityInfoSchema).length(14)
});
export type NepraRegulatoryData = z.infer<typeof NepraRegulatoryDataSchema>;

export const McoReadingsSchema = z.object({
  oldMeterPrev: z.number().nonnegative(),
  oldMeterFinal: z.number().nonnegative(),
  newMeterInitial: z.number().nonnegative(),
  newMeterCurrent: z.number().nonnegative()
});
export type McoReadings = z.infer<typeof McoReadingsSchema>;

export const BillAuditInputSchema = z.object({
  utility: UtilityCodeSchema,
  referenceNumber: z.string().default(''),
  billingMonth: z.string().default('2026-06'),
  billingDays: z.number().int().positive().default(30),
  phase: z.union([z.literal(1), z.literal(3)]).default(1),
  sanctionedLoadKw: z.number().positive().default(1),
  mdiKw: z.number().nonnegative().optional(),
  billedUnits: z.number().nonnegative(),
  peakUnits: z.number().nonnegative().optional(),
  offPeakUnits: z.number().nonnegative().optional(),
  previousReading: z.number().nonnegative().optional(),
  billCurrentReading: z.number().nonnegative().optional(),
  wallMeterReading: z.number().nonnegative().optional(),
  mcoReadings: McoReadingsSchema.optional(),
  hasSixMonthProtectedHistory: z.boolean().default(false),
  sixMonthUnitsHistory: z.array(z.number().nonnegative()).max(6).optional(),
  twelveMonthMaxUnits: z.number().nonnegative().optional(),
  isFiler: z.boolean().default(true),
  includeProvincialED: z.boolean().optional(),
  isCantonment: z.boolean().default(false),
  fpaPkrPerUnit: z.number().default(0),
  qtaPkrPerUnit: z.number().default(0),
  adjPaisa: z.number().int().optional(),
  billedTotalPaisa: z.number().int().nonnegative().optional(),
  billedPtvFeePaisa: z.number().int().nonnegative().default(0),
  billedMuctPaisa: z.number().int().nonnegative().optional(),
  meterStatusCode: z.enum(['NORMAL', 'SS', 'DEFECTIVE', 'LOCKED', 'MCO']).default('NORMAL'),
  isVacantPremises: z.boolean().default(false),
  billedDetectionOrAveragePaisa: z.number().int().nonnegative().default(0),
  isTenantWithoutLandlordCnic: z.boolean().default(false),
  hasPendingWrittenComplaint: z.boolean().default(false),
  isGenuineHomeEventSpike: z.boolean().default(false),
  extractionSource: z.enum(['manual', 'byok_vision', 'worker_vision', 'voice']).default('manual')
});
export type BillAuditInput = z.infer<typeof BillAuditInputSchema>;

export const VisionExtractedBillSchema = z.object({
  utility: UtilityCodeSchema.optional(),
  referenceNumber: z.string().optional(),
  billingDays: z.number().int().positive().optional(),
  sanctionedLoadKw: z.number().positive().optional(),
  phase: z.union([z.literal(1), z.literal(3)]).optional(),
  billedUnits: z.number().nonnegative().optional(),
  peakUnits: z.number().nonnegative().optional(),
  offPeakUnits: z.number().nonnegative().optional(),
  previousReading: z.number().nonnegative().optional(),
  billCurrentReading: z.number().nonnegative().optional(),
  fpaPkrPerUnit: z.number().optional(),
  qtaPkrPerUnit: z.number().optional(),
  billedTotalPaisa: z.number().int().nonnegative().optional(),
  billedPtvFeePaisa: z.number().int().nonnegative().optional(),
  meterStatusCode: z.enum(['NORMAL', 'SS', 'DEFECTIVE', 'LOCKED', 'MCO']).optional(),
  confidence: z.number().min(0).max(1).default(0.9)
});
export type VisionExtractedBill = z.infer<typeof VisionExtractedBillSchema>;

export type TraceStepName =
  | 'extract_bill_byok'
  | 'normalize_urdu_digits'
  | 'verify_wall_meter'
  | 'check_csm_prorata'
  | 'verify_nepra_sro279'
  | 'gate_human_approval';

export type TraceStepStatus = 'pass' | 'warn' | 'flag' | 'skipped' | 'locked' | 'ready';

export interface AgentTraceStep {
  step: TraceStepName;
  status: TraceStepStatus;
  durationMs: number;
  titleEn: string;
  titleUr: string;
  detailEn: string;
  detailUr: string;
  citation?: string;
}

export interface CsmFinding {
  ruleId: string;
  citation: string;
  severity: 'info' | 'warn' | 'violation';
  titleEn: string;
  titleUr: string;
  summaryEn: string;
  summaryUr: string;
  estimatedImpactPaisa: number;
  checklistEn?: string[];
  checklistUr?: string[];
}

export const VAULT_STATUSES = [
  'Draft',
  'SDO Filed',
  'CCMS Logged',
  'Wafaqi Mohtasib Ready'
] as const;

export type VaultCaseStatus = (typeof VAULT_STATUSES)[number];

export const VaultCaseRecordSchema = z.object({
  sealCode: z.string().min(1),
  utility: UtilityCodeSchema,
  referenceNumber: z.string(),
  billingMonth: z.string(),
  billedUnits: z.number().nonnegative(),
  expectedPayablePaisa: z.number().int().nonnegative(),
  identifiedOverchargePaisa: z.number().int().nonnegative(),
  status: z.enum(VAULT_STATUSES),
  humanApprovedAtIso: z.string(),
  updatedAtIso: z.string(),
  stampedPhotoSha256: z.string().optional(),
  stampedPhotoDataUrl: z.string().optional(),
  input: BillAuditInputSchema
});

export type VaultCaseRecord = z.infer<typeof VaultCaseRecordSchema>;

export const VaultBackupSchema = z.object({
  schemaVersion: z.literal(1),
  exportedAtIso: z.string(),
  cases: z.array(VaultCaseRecordSchema)
});

