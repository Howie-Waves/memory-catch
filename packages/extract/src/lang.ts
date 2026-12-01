export type ScriptLang = 'zh' | 'ja' | 'ko' | 'latin';

/** A CJK character carries about as much meaning as a short Latin word, so it weighs more than a letter. */
const CJK_WEIGHT = 4;

/** Guesses the writing system of a text from its first few thousand characters. */
export function detectScriptLang(text: string): ScriptLang | undefined {
  const sample = text.slice(0, 6000);
  const count = (re: RegExp) => sample.match(re)?.length ?? 0;
  const han = count(/\p{Script=Han}/gu);
  const kana = count(/[\p{Script=Hiragana}\p{Script=Katakana}]/gu);
  const hangul = count(/\p{Script=Hangul}/gu);
  const latin = count(/\p{Script=Latin}/gu);
  const other = count(/[\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Thai}\p{Script=Devanagari}]/gu);
  if (han + kana + hangul + latin + other < 40) return undefined;
  const weighted = (han + kana + hangul) * CJK_WEIGHT + latin + other;
  if ((hangul * CJK_WEIGHT) / weighted > 0.4) return 'ko';
  if (((han + kana) * CJK_WEIGHT) / weighted > 0.4) return kana > (han + kana) * 0.15 ? 'ja' : 'zh';
  if (latin / (latin + other + han + kana + hangul) > 0.8) return 'latin';
  return undefined;
}

/**
 * The page's declared language, unless its text clearly says otherwise — site templates often
 * keep lang="en" on translated pages (e.g. a Chinese edition of a book built with mdBook).
 */
export function resolveLang(text: string, declared: string | undefined): string | undefined {
  const detected = detectScriptLang(text);
  const base = declared?.toLowerCase().split(/[-_]/)[0];
  if (detected === 'zh' || detected === 'ja' || detected === 'ko') return base === detected ? declared : detected;
  if (detected === 'latin') return base && base !== 'zh' && base !== 'ja' && base !== 'ko' ? declared : 'en';
  return declared;
}
