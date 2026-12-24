/**
 * Spoken-form sanitizer for ProcessX distillation prose.
 *
 * Pure function (safe on server and client) that strips Markdown/TeX tokens and
 * translates chemical engineering variables, equipment tags, and units into
 * natural spoken English before Web Speech or Gemini neural TTS speaks them.
 */

const DIGIT_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];

function digitsAsWords(digits: string, zeroAsOh: boolean): string {
  return digits
    .split('')
    .map((d) => {
      if (d === '0' && zeroAsOh) return 'oh';
      return DIGIT_WORDS[Number(d)] ?? d;
    })
    .join(' ');
}

export function toSpoken(input: string): string {
  let s = input ?? '';

  // 1. Strip markdown & TeX formatting wrappers
  s = s
    .replace(/\r\n/g, '\n')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*[-*•]\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*\n]+)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\^\s*\\circ\s*/g, '°')
    .replace(/\\circ/g, '°')
    .replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, '$1 divided by $2')
    .replace(/\\(?:bar|overline)\{([A-Za-z]+)\}/g, '$1 bar ')
    .replace(/\\text\{([^}]*)\}/g, '$1')
    .replace(/\$\$/g, '')
    .replace(/\$(?!\d)/g, '')
    .replace(/\$(?=$|[\s.,;:!?])/gm, '');

  // 2. Typographic & math operator normalization
  s = s
    .replace(/[\u2018\u2019\u201B]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2026/g, ', ')
    .replace(/\\times|\u00D7/g, ' times ')
    .replace(/\\cdot|\u00B7/g, ' ')
    .replace(/\\geq|\\ge|\u2265|>=\s*/g, ' at least ')
    .replace(/\\leq|\\le|\u2264|<=\s*/g, ' at most ')
    .replace(/\\approx|\u2248|\\sim|~/g, ' about ')
    .replace(/\s*(?:\u2192|->)\s*/g, ' to ')
    .replace(/\u2212\s*(?=\d)/g, ' minus ')
    .replace(/(\d)\s*\u2013\s*(\d)/g, '$1 to $2')
    .replace(/\u2013|\u2014/g, ', ');

  // 3. ProcessX chemical formulas, engineering variables, & units (order matters)
  s = s
    .replace(/\bC6H6\b/gi, 'benzene')
    .replace(/\bC7H8\b/gi, 'toluene')
    .replace(/\bkmol\/h\b/gi, ' kilomoles per hour')
    .replace(/\bkg\/h\b/gi, ' kilograms per hour')
    .replace(/\bkg\/s\b/gi, ' kilograms per second')
    .replace(/\bm²·K\/W\b|\bm\^2·K\/W\b|\bm2·K\/W\b/gi, ' square meters Kelvin per watt')
    .replace(/\bW\/\(m²·K\)|\bW\/m²·K\b|\bW\/m2K\b/gi, ' watts per square meter Kelvin')
    .replace(/\bm\/s\b/gi, ' meters per second')
    .replace(/\bkPa\b/g, ' kilopascals')
    .replace(/\bkUSD\/yr\b|\bk\/yr\b/gi, ' thousand dollars per year')
    .replace(/\bGJ\/t\b/gi, ' gigajoules per tonne')
    .replace(/\bL\/D\b/g, ' L over D ')
    .replace(/\bD\/F\b/g, ' D over F ')
    .replace(/\u00B0\s*C\b/g, ' degrees Celsius')
    .replace(/\u00B0\s*F\b/g, ' degrees Fahrenheit')
    // Story units after a number (the plant walkthrough): no other lab's narration uses these forms.
    .replace(/(\d)\s*kW\b/g, '$1 kilowatts')
    .replace(/(\d) s\b/g, '$1 seconds')
    .replace(/(\d) K\b/g, '$1 degrees')
    .replace(/(\d) m³\/h/g, '$1 cubic meters per hour')
    .replace(/(\d) m(?=[\s.,;:!?]|$)/g, '$1 meters')
    .replace(/(\d) cm\b/g, '$1 centimeters')
    .replace(/(\d) mm\/s\b/g, '$1 millimeters per second')
    .replace(/(\d) mm\b/g, '$1 millimeters')
    .replace(/(\d) kg an hour\b/g, '$1 kilograms an hour')
    .replace(/(\d) ppm\b/g, '$1 parts per million')
    .replace(/(\d) Pa\b/g, '$1 pascals')
    .replace(/\\%|%/g, ' percent')
    .replace(/\bMW\b/g, ' megawatts')
    .replace(/\bbar\b/gi, ' bar')
    .replace(/\\alpha|α/g, ' alpha ')
    .replace(/\\Delta|Δ/g, ' delta ')
    .replace(/\\lambda|λ/g, ' lambda ');

  // Distillation & Heat Exchanger symbols
  s = s
    .replace(/\bx_?D\b/g, 'x D')
    .replace(/\bx_?B\b/g, 'x B')
    .replace(/\bz_?F\b/g, 'z F')
    .replace(/\bQ_?c\b/g, 'Q c')
    .replace(/\bQ_?r\b/g, 'Q r')
    .replace(/\bR_?min\b/g, 'R min')
    .replace(/\bN_?min\b/g, 'N min')
    .replace(/\bT_?F\b/g, 'T F')
    .replace(/\bVbar\b|\bV_bar\b/g, 'V bar')
    .replace(/\bLbar\b|\bL_bar\b/g, 'L bar')
    .replace(/\bR_?f\b|\bRf\b/g, 'R f')
    .replace(/\bU_?o\b|\bUo\b/g, 'U o')
    .replace(/\bF_?t\b|\bFt\b/g, 'F t')
    .replace(/\bJ_?b\b|\bJb\b/g, 'J b')
    .replace(/\bJ_?c\b|\bJc\b/g, 'J c')
    .replace(/\bh_?o\b/g, 'h o')
    .replace(/\bh_?i\b/g, 'h i')
    .replace(/\bT_?h,out\b/g, 'T hot out')
    .replace(/\bT_?c,out\b/g, 'T cold out')
    .replace(/\bTEMA-AES\b/g, 'TEMA A E S')
    .replace(/\bLMTD\b/g, 'L M T D')
    .replace(/\bNTU\b/g, 'N T U')
    .replace(/\btray_0?(\d{1,2})\b/gi, (_m, n: string) => `tray ${Number(n)}`);

  // Equipment tags: T-101 -> "T one oh one", FV-101 -> "F V one oh one", CWV-101 -> "C W V one oh one"
  s = s.replace(/\b([A-Z]{1,3})-(\d{1,4})\b/g, (_m, letters: string, num: string) =>
    ` ${letters.split('').join(' ')} ${digitsAsWords(num, true)} `,
  );

  // Strip isolated decorative check/arrow glyphs
  s = s.replace(/[\u2713\u2714\u2705\u2717\u2718\u2728]/g, ' ');

  return s.replace(/\n+/g, '. ').replace(/\s{2,}/g, ' ').replace(/\s+([.,;!?])/g, '$1').trim();
}
