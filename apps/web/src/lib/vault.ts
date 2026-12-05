import Dexie, { type Table } from 'dexie';
import {
  VAULT_STATUSES,
  VaultBackupSchema,
  VaultCaseRecordSchema,
  type BillAuditInput,
  type HaqGuardAuditResult,
  type VaultCaseRecord,
  type VaultCaseStatus
} from '@haqguard/core';

export { VAULT_STATUSES, type VaultCaseRecord, type VaultCaseStatus };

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
      nowIso?: string;
    }): Promise<VaultCaseRecord> {
      const nowIso = params.nowIso ?? new Date().toISOString();
      const existing = await adapter.getBySeal(params.audit.sealCode);

      const record: VaultCaseRecord = VaultCaseRecordSchema.parse({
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
      const parsed = VaultBackupSchema.parse(JSON.parse(rawJson));
      await adapter.bulkPut(parsed.cases);
      return parsed.cases.length;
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
