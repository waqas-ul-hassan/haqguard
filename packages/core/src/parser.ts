const URDU_DIGIT_MAP: Record<string, string> = {
  '۰': '0',
  '۱': '1',
  '۲': '2',
  '۳': '3',
  '۴': '4',
  '۵': '5',
  '۶': '6',
  '۷': '7',
  '۸': '8',
  '۹': '9',
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
  '٫': '.',
  '٬': ''
};

/**
 * Normalizes Urdu/Arabic-Indic numerals and localized decimal/comma glyphs to ASCII.
 */
export function toAsciiDigits(input: string): string {
  return input
    .replace(/[۰-۹٠-٩٫٬]/g, (char) => URDU_DIGIT_MAP[char] ?? char)
    .replace(/,/g, '')
    .trim();
}

export function parseNumericInput(input: string): number | null {
  const normalized = toAsciiDigits(input);
  if (!normalized) {
    return null;
  }
  const trailingMinus = normalized.match(/^(\d+(?:\.\d+)?)-$/);
  if (trailingMinus && trailingMinus[1] !== undefined) {
    const value = -Number(trailingMinus[1]);
    return Number.isFinite(value) ? value : null;
  }
  const match = normalized.match(/^-?\d+(?:\.\d+)?$/);
  if (!match) {
    return null;
  }
  const value = Number(normalized);
  return Number.isFinite(value) ? value : null;
}

const NUMBER_WORDS: Readonly<Record<string, number>> = {
  // 0 - 19 (English, Roman Urdu, Urdu script)
  zero: 0, sifr: 0, صفر: 0,
  one: 1, aik: 1, ek: 1, ایک: 1,
  two: 2, do: 2, doo: 2, دو: 2,
  three: 3, teen: 3, tin: 3, تین: 3,
  four: 4, char: 4, chaar: 4, چار: 4,
  five: 5, paanch: 5, panch: 5, پانچ: 5,
  six: 6, chhe: 6, che: 6, chay: 6, چھ: 6, چھے: 6,
  seven: 7, saat: 7, sat: 7, سات: 7,
  eight: 8, aath: 8, ath: 8, آٹھ: 8,
  nine: 9, nau: 9, no: 9, نو: 9,
  ten: 10, das: 10, dus: 10, دس: 10,
  eleven: 11, gyarah: 11, gyara: 11, گیارہ: 11,
  twelve: 12, barah: 12, bara: 12, بارہ: 12,
  thirteen: 13, terah: 13, tera: 13, تیرہ: 13,
  fourteen: 14, chaudah: 14, choda: 14, چودہ: 14,
  fifteen: 15, pandrah: 15, pandra: 15, پندرہ: 15,
  sixteen: 16, solah: 16, sola: 16, سولہ: 16,
  seventeen: 17, satrah: 17, satra: 17, سترہ: 17,
  eighteen: 18, atharah: 18, athara: 18, اٹھارہ: 18,
  nineteen: 19, unnis: 19, unees: 19, انیس: 19,

  // 20 - 99 (English, Roman Urdu, Urdu script)
  twenty: 20, bees: 20, bis: 20, بیس: 20,
  ikkees: 21, ikkis: 21, اکیس: 21,
  baees: 22, bais: 22, بائیس: 22,
  taees: 23, teis: 23, تئیس: 23,
  chaubis: 24, chobis: 24, چوبیس: 24,
  pachees: 25, pachis: 25, پچیس: 25,
  chabees: 26, chhabbis: 26, چھبیس: 26,
  sataees: 27, sattais: 27, ستائیس: 27,
  athaees: 28, athais: 28, اٹھائیس: 28,
  untees: 29, untis: 29, انتیس: 29,
  thirty: 30, tees: 30, tis: 30, تیس: 30,
  iktees: 31, ikattis: 31, اکتیس: 31,
  batees: 32, battis: 32, بتیس: 32,
  taintees: 33, tentis: 33, تینتیس: 33,
  chauntees: 34, chontis: 34, چونتیس: 34,
  paintees: 35, pentis: 35, پینتیس: 35,
  chhatees: 36, chhatis: 36, چھتیس: 36,
  saintees: 37, sentis: 37, سینتیس: 37,
  artees: 38, adtees: 38, اڑتیس: 38,
  untalis: 39, untalees: 39, انتالیس: 39,
  forty: 40, chalis: 40, chalees: 40, چالیس: 40,
  iktalis: 41, iktalees: 41, اکتالیس: 41,
  bayalis: 42, byalis: 42, بیالیس: 42,
  taintalis: 43, تینتالیس: 43,
  chawalis: 44, چوالیس: 44,
  paintalis: 45, پینتالیس: 45,
  chhiyalis: 46, چھیالیس: 46,
  saintalis: 47, سینتالیس: 47,
  artalis: 48, اڑتالیس: 48,
  unchas: 49, انچاس: 49,
  fifty: 50, pachas: 50, pachaas: 50, پچاس: 50,
  ikyawan: 51, ikyavan: 51, اکیاون: 51,
  bawan: 52, baawan: 52, باون: 52,
  trepan: 53, ترپن: 53,
  chauwan: 54, چوون: 54,
  pachpan: 55, پچپن: 55,
  chhapan: 56, chappan: 56, چھپن: 56,
  sattawan: 57, ستاون: 57,
  athawan: 58, اٹھاون: 58,
  unsath: 59, انسٹھ: 59,
  sixty: 60, saath: 60, sath: 60, ساٹھ: 60,
  iksath: 61, اکسٹھ: 61,
  basath: 62, باسٹھ: 62,
  tresath: 63, ترسٹھ: 63,
  chausath: 64, چونسٹھ: 64,
  painsath: 65, پینسٹھ: 65,
  chhiyasath: 66, چھیاسٹھ: 66,
  sarsath: 67, سڑسٹھ: 67,
  arsath: 68, اڑسٹھ: 68,
  unhattar: 69, انہتر: 69,
  seventy: 70, sattar: 70, ستر: 70,
  ikhattar: 71, اکہتر: 71,
  bahattar: 72, بہتر: 72,
  tihattar: 73, تہتر: 73,
  chauhattar: 74, چوہتر: 74,
  pachattar: 75, pichhattar: 75, پچیسویں: 75, پچھتر: 75,
  chhihattar: 76, چھہتر: 76,
  satattar: 77, ستتر: 77,
  athattar: 78, اٹھتر: 78,
  unasi: 79, اناسی: 79,
  eighty: 80, assi: 80, asi: 80, اسی: 80,
  ikyasi: 81, اکیاسی: 81,
  bayasi: 82, بیاسی: 82,
  tirasi: 83, تراسی: 83,
  chaurasi: 84, چوراسی: 84,
  pachasi: 85, پچاسی: 85,
  chhiyasi: 86, چھیاسی: 86,
  satasi: 87, ستاسی: 87,
  athasi: 88, اٹھاسی: 88,
  nawasi: 89, نواسی: 89,
  ninety: 90, nabbe: 90, navve: 90, نوے: 90,
  ikyanwe: 91, اکیانوے: 91,
  banwe: 92, بانوے: 92,
  tiranwe: 93, ترانوے: 93,
  chauranwe: 94, چورانوے: 94,
  pachanwe: 95, پچانوے: 95,
  chhiyanwe: 96, چھیانوے: 96,
  satanwe: 97, ستانوے: 97,
  athanwe: 98, اٹھانوے: 98,
  ninyanwe: 99, ninanwe: 99, ننانوے: 99
};

const MULTIPLIERS: Readonly<Record<string, number>> = {
  hundred: 100,
  sau: 100,
  so: 100,
  سو: 100,
  thousand: 1000,
  hazar: 1000,
  hazaar: 1000,
  ہزار: 1000,
  lakh: 100000,
  lac: 100000,
  لاکھ: 100000
};

const FRACTIONAL_PREFIXES: Readonly<Record<string, number>> = {
  dedh: 1.5,
  ڈیڑھ: 1.5,
  dhai: 2.5,
  ڈھائی: 2.5,
  sawa: 1.25,
  سوا: 1.25
};

/**
 * Parses numeric digits or spoken Urdu / Roman-Urdu / English numbers (e.g. "do sau aath" -> 208, "dedh sau" -> 150, "2 سو 8" -> 208).
 */
export function parseSpokenUrduNumber(transcript: string): number | null {
  const ascii = toAsciiDigits(transcript).toLowerCase();
  if (!ascii) {
    return null;
  }

  // Only short-circuit when the entire trimmed string is a plain standalone number
  if (/^-?\d+(?:\.\d+)?$/.test(ascii)) {
    const num = Number(ascii);
    if (Number.isFinite(num)) {
      return num;
    }
  }

  const tokens = ascii
    .replace(/[.,!?؛،\-]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  let total = 0;
  let current = 0;
  let matchedAny = false;

  for (const token of tokens) {
    if (token in FRACTIONAL_PREFIXES) {
      current += FRACTIONAL_PREFIXES[token]!;
      matchedAny = true;
      continue;
    }

    if (token === 'sadhe' || token === 'saadhe' || token === 'ساڑھے') {
      current += 0.5;
      matchedAny = true;
      continue;
    }

    if (token in NUMBER_WORDS) {
      current += NUMBER_WORDS[token]!;
      matchedAny = true;
      continue;
    }

    if (token in MULTIPLIERS) {
      const mult = MULTIPLIERS[token]!;
      if (mult === 100) {
        current = (current === 0 ? 1 : current) * 100;
      } else {
        total += (current === 0 ? 1 : current) * mult;
        current = 0;
      }
      matchedAny = true;
      continue;
    }

    const numericToken = Number(token);
    if (/^\d+(?:\.\d+)?$/.test(token) && Number.isFinite(numericToken)) {
      current += numericToken;
      matchedAny = true;
    }
  }

  return matchedAny ? Math.round((total + current) * 1000) / 1000 : null;
}

/**
 * Formats integer paisa cleanly into PKR string using pure integer arithmetic.
 */
export function formatPaisaAsPkr(paisa: number, showDecimals = false): string {
  const rounded = Math.round(paisa);
  const sign = rounded < 0 ? '-' : '';
  const absPaisa = Math.abs(rounded);
  const rupees = Math.trunc(absPaisa / 100);
  const remPaisa = absPaisa % 100;
  const formattedRupees = rupees.toLocaleString('en-US');

  if (!showDecimals && remPaisa === 0) {
    return `${sign}Rs ${formattedRupees}`;
  }
  const padded = String(remPaisa).padStart(2, '0');
  return `${sign}Rs ${formattedRupees}.${padded}`;
}
