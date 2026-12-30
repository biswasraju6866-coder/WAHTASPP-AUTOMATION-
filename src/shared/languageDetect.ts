import type { LanguageOption, ReplyLanguageOption } from './types';

const BENGALI_SCRIPT_RE = /[\u0980-\u09FF]/;
const DEVANAGARI_SCRIPT_RE = /[\u0900-\u097F]/;

const BANGLISH_WORDS = new Set([
  'dada', 'didi', 'koto', 'bari', 'barir', 'ache', 'achi', 'taka', 'korbo', 'korte',
  'korun', 'bolchi', 'bolun', 'nomoshkar', 'namaskar', 'lagbe', 'kemon', 'bhalo', 'valo',
  'kobe', 'kothay', 'hobe', 'parbo', 'amar', 'apnar', 'apni', 'tumi', 'chai', 'chilo',
  'deben', 'din', 'naki', 'khub', 'dam', 'khoroch', 'porbe', 'thakbe', 'shuru', 'rat',
  'sokal', 'bikel', 'sondha', 'ajke', 'kalke', 'ekhon', 'ektu', 'jante', 'chaichi',
  'noksha', 'ghar', 'ghor', 'baje', 'ta', 'ei', 'oi', 'aar', 'ar', 'kintu', 'jodi',
]);

const HINGLISH_WORDS = new Set([
  'kitna', 'kitne', 'kya', 'hai', 'hain', 'chahiye', 'chahie', 'batao', 'bataiye',
  'namaste', 'bhaiya', 'bhai', 'kahan', 'kaise', 'kab', 'mujhe', 'aapka', 'aapki',
  'aap', 'hum', 'karna', 'karwana', 'karega', 'hoga', 'rupaye', 'paise', 'sasta',
  'mehenga', 'haan', 'nahi', 'nahin', 'theek', 'thik', 'kal', 'aaj', 'samay', 'sakta',
  'bhejo', 'bhejiye', 'dikhao', 'dikhaiye', 'lagega', 'lagte', 'liye', 'wala', 'wali',
  'mera', 'meri', 'ghar', 'banwana', 'kaam', 'baat', 'ji', 'kripya', 'dhanyawad',
]);

function detectSingleTextLanguage(text: string): LanguageOption | null {
  const trimmed = (text || '').trim();
  if (!trimmed) return null;

  // 1. Native Unicode scripts are definitive
  if (BENGALI_SCRIPT_RE.test(trimmed)) return 'Bengali';
  if (DEVANAGARI_SCRIPT_RE.test(trimmed)) return 'Hindi';

  // 2. Score Romanized Banglish vs Hinglish tokens
  const tokens = trimmed
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  let bnScore = 0;
  let hiScore = 0;
  for (const token of tokens) {
    if (BANGLISH_WORDS.has(token)) bnScore += 1;
    if (HINGLISH_WORDS.has(token)) hiScore += 1;
  }

  if (bnScore > hiScore && bnScore >= 1) return 'Bengali';
  if (hiScore > bnScore && hiScore >= 1) return 'Hindi';

  // If the text is very short / numeric / universal (e.g. "ok", "yes", "9 pm", "hi"),
  // return null so the caller can check recent customer messages before defaulting to English.
  const alphaWords = tokens.filter((t) => /[a-z]{2,}/.test(t));
  const neutralShort = new Set(['hi', 'hello', 'hey', 'ok', 'okay', 'yes', 'no', 'pm', 'am', 'thanks', 'thank', 'sir', 'mam', 'maam']);
  if (alphaWords.length === 0 || (alphaWords.length <= 2 && alphaWords.every((w) => neutralShort.has(w)))) {
    return null;
  }

  return 'English';
}

/**
 * Automatically detects the customer's language (Bengali, Hindi, or English).
 * For very short/ambiguous messages (like "Ok" or "9 pm"), inspects previous customer
 * messages in the conversation to preserve natural language continuity.
 */
export function detectCustomerLanguage(
  latestText: string,
  recentCustomerTexts: string[] = []
): LanguageOption {
  const direct = detectSingleTextLanguage(latestText);
  if (direct) return direct;

  for (let i = recentCustomerTexts.length - 1; i >= 0; i--) {
    const prev = detectSingleTextLanguage(recentCustomerTexts[i]);
    if (prev) return prev;
  }

  return 'English';
}

export function resolveReplyLanguage(
  requested: ReplyLanguageOption | string | undefined,
  latestText: string,
  recentCustomerTexts: string[] = []
): { effectiveLanguage: LanguageOption; isAuto: boolean } {
  if (requested === 'Bengali' || requested === 'English' || requested === 'Hindi') {
    return { effectiveLanguage: requested, isAuto: false };
  }
  return {
    effectiveLanguage: detectCustomerLanguage(latestText, recentCustomerTexts),
    isAuto: true,
  };
}
