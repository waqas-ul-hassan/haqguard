import { z } from 'zod';
import { NEPRA_DATA } from './data.js';

export const SroMetaSchema = z.object({
  meta: z.object({
    sro: z.string().min(1),
    effectiveDate: z.string().min(1),
    currency: z.literal('PKR'),
    unit: z.literal('paisa'),
    phase: z.string().min(1),
    note: z.string().min(1)
  })
});

export const APP_INFO = Object.freeze({
  name: 'HaqGuard',
  urduName: 'حق گارڈ',
  sro: NEPRA_DATA.meta.sro,
  effectiveDate: NEPRA_DATA.meta.effectiveDate
});

export * from './schemas.js';
export * from './data.js';
export * from './parser.js';
export * from './tariff.js';
export * from './csm.js';
export * from './cdd.js';
export * from './firewall.js';
export * from './seal.js';
export * from './agent.js';
export * from './i18n.js';
