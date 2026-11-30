/**
 * Splits text into words. Latin and other space-delimited scripts split on
 * non letter/number characters. Chinese and Japanese have no spaces, so runs
 * of Han/kana go through `Intl.Segmenter` (dictionary based), or overlapping
 * bigrams where it is missing (Firefox < 125):
 *
 *   "React 教學：天氣預報"
 *   Segmenter → React, 教學, 天氣預報
 *   bigrams   → React, 教學, 天氣, 氣預, 預報
 */

const WORD = /[\p{L}\p{N}]+/gu;
// Capturing group: after split, odd indices are the CJK runs
const CJK_RUN = /([\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]+)/u;

export type CjkSplitter = (run: string) => string[];

export function bigrams(run: string): string[] {
  const chars = Array.from(run);
  if (chars.length < 2) return chars;
  return chars.slice(1).map((char, i) => chars[i] + char);
}

export function segmenterSplitter(segmenter: Intl.Segmenter): CjkSplitter {
  return (run) =>
    Array.from(segmenter.segment(run))
      .filter((s) => s.isWordLike)
      .map((s) => s.segment);
}

function defaultSplitter(): CjkSplitter {
  return typeof Intl.Segmenter === 'function'
    ? segmenterSplitter(new Intl.Segmenter('zh', { granularity: 'word' }))
    : bigrams;
}

let splitter: CjkSplitter | undefined;

export function splitWords(text: string, splitCjk?: CjkSplitter): string[] {
  const split = splitCjk ?? (splitter ??= defaultSplitter());
  const words: string[] = [];

  for (const token of text.match(WORD) ?? []) {
    token.split(CJK_RUN).forEach((part, i) => {
      if (!part) return;
      if (i % 2 === 1) words.push(...split(part));
      else words.push(part);
    });
  }

  return words;
}
