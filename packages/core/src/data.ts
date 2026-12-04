import rawNepraData from '../data/nepra-sro279-2026.json' with { type: 'json' };
import { NepraRegulatoryDataSchema, type NepraRegulatoryData, type UtilityCode, type UtilityInfo } from './schemas.js';

export const NEPRA_DATA: NepraRegulatoryData = NepraRegulatoryDataSchema.parse(rawNepraData);

export const UTILITIES_BY_CODE: Readonly<Record<UtilityCode, UtilityInfo>> = Object.freeze(
  NEPRA_DATA.utilities.reduce(
    (acc, utility) => {
      acc[utility.code] = utility;
      return acc;
    },
    {} as Record<UtilityCode, UtilityInfo>
  )
);

export function getUtilityInfo(code: UtilityCode): UtilityInfo {
  return UTILITIES_BY_CODE[code];
}
