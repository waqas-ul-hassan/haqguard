import Dexie, { type Table } from 'dexie';
import {
  VAULT_STATUSES,
  VaultBackupSchema,
  VaultCaseRecordSchema,
  type BillAuditInput,
  type HaqGuardAuditResult,
  type VaultCaseRecord as CoreVaultCaseRecord,
  type VaultCaseStatus
} from '@haqguard/core';

export { VAULT_STATUSES, type VaultCaseStatus };

export const ESCALATION_STATUSES = [
  'NOT_FILED',
  'CCMS_PENDING',
  'MOHTASIB_ELIGIBLE',
  'MOHTASIB_FILED',
  'RESOLVED'
] as const;

export type EscalationStatus = (typeof ESCALATION_STATUSES)[number];

export type VaultCaseRecord = CoreVaultCaseRecord & {
  ccmsFiledAt?: string;
  ccmsReferenceNo?: string;
  diaryNo?: string;
  escalationStatus?: EscalationStatus;
};

export const CCMS_MOHTASIB_WINDOW_DAYS = 14;
const MS_PER_DAY = 86_400_000;

export interface EscalationCountdownResult {
  hasFiled: boolean;
  isEligible: boolean;
  daysElapsed: number;
  daysRemaining: number;
  remainingMs: number;
  windowDays: number;
  eligibleAtIso: string | null;
  status: EscalationStatus;
}

export function getEscalationCountdown(
  record: Pick<VaultCaseRecord, 'ccmsFiledAt' | 'escalationStatus'>,
  nowMs = Date.now()
): EscalationCountdownResult {
  const windowMs = CCMS_MOHTASIB_WINDOW_DAYS * MS_PER_DAY;
  if (!record.ccmsFiledAt) {
    return {
      hasFiled: false,
      isEligible: false,
      daysElapsed: 0,
      daysRemaining: CCMS_MOHTASIB_WINDOW_DAYS,
      remainingMs: windowMs,
      windowDays: CCMS_MOHTASIB_WINDOW_DAYS,
      eligibleAtIso: null,
      status: record.escalationStatus ?? 'NOT_FILED'
    };
  }

  const filedMs = Date.parse(record.ccmsFiledAt);
  if (!Number.isFinite(filedMs)) {
    return {
      hasFiled: false,
      isEligible: false,
      daysElapsed: 0,
      daysRemaining: CCMS_MOHTASIB_WINDOW_DAYS,
      remainingMs: windowMs,
      windowDays: CCMS_MOHTASIB_WINDOW_DAYS,
      eligibleAtIso: null,
      status: record.escalationStatus ?? 'NOT_FILED'
    };
  }

  const elapsedMs = Math.max(0, nowMs - filedMs);
  const remainingMs = Math.max(0, windowMs - elapsedMs);
  const daysElapsed = Math.floor(elapsedMs / MS_PER_DAY);
  const daysRemaining = Math.ceil(remainingMs / MS_PER_DAY);
  const isEligible = elapsedMs >= windowMs;
  const eligibleAtIso = new Date(filedMs + windowMs).toISOString();

  const status: EscalationStatus =
    record.escalationStatus === 'MOHTASIB_FILED' || record.escalationStatus === 'RESOLVED'
      ? record.escalationStatus
      : isEligible
        ? 'MOHTASIB_ELIGIBLE'
        : 'CCMS_PENDING';

  return {
    hasFiled: true,
    isEligible,
    daysElapsed,
    daysRemaining,
    remainingMs,
    windowDays: CCMS_MOHTASIB_WINDOW_DAYS,
    eligibleAtIso,
    status
  };
}

function extractEscalationFields(raw: unknown): Pick<
  VaultCaseRecord,
  'ccmsFiledAt' | 'ccmsReferenceNo' | 'diaryNo' | 'escalationStatus'
> {
  if (!raw || typeof raw !== 'object') return {};
  const obj = raw as Record<string, unknown>;
  const out: Pick<
    VaultCaseRecord,
    'ccmsFiledAt' | 'ccmsReferenceNo' | 'diaryNo' | 'escalationStatus'
  > = {};
  if (typeof obj.ccmsFiledAt === 'string' && obj.ccmsFiledAt.trim().length > 0) {
    out.ccmsFiledAt = obj.ccmsFiledAt.trim();
  }
  if (typeof obj.ccmsReferenceNo === 'string' && obj.ccmsReferenceNo.trim().length > 0) {
    out.ccmsReferenceNo = obj.ccmsReferenceNo.trim();
  }
  if (typeof obj.diaryNo === 'string' && obj.diaryNo.trim().length > 0) {
    out.diaryNo = obj.diaryNo.trim();
  }
  if (
    typeof obj.escalationStatus === 'string' &&
    (ESCALATION_STATUSES as readonly string[]).includes(obj.escalationStatus)
  ) {
    out.escalationStatus = obj.escalationStatus as EscalationStatus;
  }
  return out;
}

export interface VaultStorageAdapter {
  getAll(): Promise<VaultCaseRecord[]>;
  getBySeal(sealCode: string): Promise<VaultCaseRecord | undefined>;
  put(record: VaultCaseRecord): Promise<void>;
  bulkPut(records: VaultCaseRecord[]): Promise<void>;
  clear(): Promise<void>;
}

class HaqGuardDexieDb extends Dexie {
  cases!: Table<VaultCaseRecord, string>;

  constructor() {
    super('haqguard_offline_vault_v1');
    this.version(1).stores({
      cases: 'sealCode, utility, status, updatedAtIso'
    });
  }
}

export function createDexieVaultAdapter(): VaultStorageAdapter {
  const memoryFallback = createMemoryVaultAdapter();
  if (typeof indexedDB === 'undefined') {
    return memoryFallback;
  }

  let db: HaqGuardDexieDb | null = null;
  try {
    db = new HaqGuardDexieDb();
  } catch {
    return memoryFallback;
  }

  async function withFallback<T>(
    runDexie: (activeDb: HaqGuardDexieDb) => Promise<T>,
    runMemory: () => Promise<T>
  ): Promise<T> {
    if (!db) return runMemory();
    try {
      return await runDexie(db);
    } catch {
      db = null;
      return runMemory();
    }
  }

  return {
    getAll() {
      return withFallback(
        (d) => d.cases.orderBy('updatedAtIso').reverse().toArray(),
        () => memoryFallback.getAll()
      );
    },
    getBySeal(sealCode) {
      return withFallback(
        (d) => d.cases.get(sealCode),
        () => memoryFallback.getBySeal(sealCode)
      );
    },
    put(record) {
      return withFallback(
        async (d) => {
          await d.cases.put(record);
        },
        () => memoryFallback.put(record)
      );
    },
    bulkPut(records) {
      return withFallback(
        async (d) => {
          await d.cases.bulkPut(records);
        },
        () => memoryFallback.bulkPut(records)
      );
    },
    clear() {
      return withFallback(
        (d) => d.cases.clear(),
        () => memoryFallback.clear()
      );
    }
  };
}

export function createMemoryVaultAdapter(): VaultStorageAdapter {
  const map = new Map<string, VaultCaseRecord>();
  return {
    async getAll() {
      return Array.from(map.values()).sort((a, b) =>
        b.updatedAtIso.localeCompare(a.updatedAtIso)
      );
    },
    async getBySeal(sealCode) {
      return map.get(sealCode);
    },
    async put(record) {
      map.set(record.sealCode, record);
    },
    async bulkPut(records) {
      for (const rec of records) {
        map.set(rec.sealCode, rec);
      }
    },
    async clear() {
      map.clear();
    }
  };
}

export function createVaultService(adapter: VaultStorageAdapter) {
  return {
    async listCases(): Promise<VaultCaseRecord[]> {
      return adapter.getAll();
    },

    /**
     * Idempotent persistence keyed by deterministic sealCode.
     * Repeated approval confirmations update timestamp/proof without duplicating rows.
     */
    async saveApprovedCaseIdempotently(params: {
      audit: HaqGuardAuditResult;
      input: BillAuditInput;
      stampedPhotoSha256?: string;
      stampedPhotoDataUrl?: string;
      ccmsFiledAt?: string;
      ccmsReferenceNo?: string;
      diaryNo?: string;
      escalationStatus?: EscalationStatus;
      nowIso?: string;
    }): Promise<VaultCaseRecord> {
      const nowIso = params.nowIso ?? new Date().toISOString();
      const existing = await adapter.getBySeal(params.audit.sealCode);

      const coreRecord = VaultCaseRecordSchema.parse({
        sealCode: params.audit.sealCode,
        utility: params.input.utility,
        referenceNumber: params.input.referenceNumber,
        billingMonth: params.input.billingMonth,
        billedUnits: params.input.billedUnits,
        expectedPayablePaisa: params.audit.comparison.expected.totalPayablePaisa,
        identifiedOverchargePaisa: params.audit.totalIdentifiedOverchargePaisa,
        status: existing?.status ?? 'Draft',
        humanApprovedAtIso: existing?.humanApprovedAtIso ?? nowIso,
        updatedAtIso: nowIso,
        stampedPhotoSha256: params.stampedPhotoSha256 ?? existing?.stampedPhotoSha256,
        stampedPhotoDataUrl: params.stampedPhotoDataUrl ?? existing?.stampedPhotoDataUrl,
        input: params.input
      });

      const ccmsFiledAt = params.ccmsFiledAt ?? existing?.ccmsFiledAt;
      const ccmsReferenceNo = params.ccmsReferenceNo ?? existing?.ccmsReferenceNo;
      const diaryNo = params.diaryNo ?? existing?.diaryNo;
      const escalationStatus = params.escalationStatus ?? existing?.escalationStatus;

      const record: VaultCaseRecord = {
        ...coreRecord,
        ...(ccmsFiledAt !== undefined ? { ccmsFiledAt } : {}),
        ...(ccmsReferenceNo !== undefined ? { ccmsReferenceNo } : {}),
        ...(diaryNo !== undefined ? { diaryNo } : {}),
        ...(escalationStatus !== undefined ? { escalationStatus } : {})
      };

      await adapter.put(record);
      return record;
    },

    async updateStatus(sealCode: string, nextStatus: VaultCaseStatus): Promise<VaultCaseRecord | null> {
      const existing = await adapter.getBySeal(sealCode);
      if (!existing) return null;
      const updated: VaultCaseRecord = {
        ...existing,
        status: nextStatus,
        updatedAtIso: new Date().toISOString()
      };
      await adapter.put(updated);
      return updated;
    },

    async logCcmsFiling(
      sealCode: string,
      details: {
        ccmsFiledAt?: string;
        ccmsReferenceNo?: string;
        diaryNo?: string;
        escalationStatus?: EscalationStatus;
      }
    ): Promise<VaultCaseRecord | null> {
      const existing = await adapter.getBySeal(sealCode);
      if (!existing) return null;
      const ccmsFiledAt = details.ccmsFiledAt ?? existing.ccmsFiledAt ?? new Date().toISOString();
      const updated: VaultCaseRecord = {
        ...existing,
        status: existing.status === 'Draft' || existing.status === 'SDO Filed' ? 'CCMS Logged' : existing.status,
        ccmsFiledAt,
        ...(details.ccmsReferenceNo !== undefined
          ? { ccmsReferenceNo: details.ccmsReferenceNo }
          : existing.ccmsReferenceNo !== undefined
            ? { ccmsReferenceNo: existing.ccmsReferenceNo }
            : {}),
        ...(details.diaryNo !== undefined
          ? { diaryNo: details.diaryNo }
          : existing.diaryNo !== undefined
            ? { diaryNo: existing.diaryNo }
            : {}),
        escalationStatus: details.escalationStatus ?? existing.escalationStatus ?? 'CCMS_PENDING',
        updatedAtIso: new Date().toISOString()
      };
      await adapter.put(updated);
      return updated;
    },

    async exportBackupJson(nowIso = new Date().toISOString()): Promise<string> {
      const cases = await adapter.getAll();
      return JSON.stringify(
        {
          schemaVersion: 1,
          exportedAtIso: nowIso,
          cases
        },
        null,
        2
      );
    },

    async importBackupJson(rawJson: string): Promise<number> {
      const rawObj = JSON.parse(rawJson) as { cases?: unknown[] };
      const parsed = VaultBackupSchema.parse(rawObj);
      const rawCases = Array.isArray(rawObj?.cases) ? rawObj.cases : [];
      const merged: VaultCaseRecord[] = parsed.cases.map((coreCase, idx) => ({
        ...coreCase,
        ...extractEscalationFields(rawCases[idx])
      }));
      await adapter.bulkPut(merged);
      return merged.length;
    },

    async clearAndWipeAll(): Promise<void> {
      await adapter.clear();
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.clear();
          window.sessionStorage.clear();
        } catch {
          // Ignore storage access errors in restricted contexts
        }
      }
    }
  };
}
