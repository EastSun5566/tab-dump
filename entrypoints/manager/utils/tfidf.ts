import { splitWords } from "./tokenize";

type DocumentVector = Map<string, number>;

const STOP_WORDS = new Set([
  "i", "a", "me", "my", "we", "you", "he", "she", "it", "they",
  "am", "is", "are", "was", "were", "be", "been", "have", "has",
  "had", "do", "does", "did", "the", "and", "but", "if", "or",
  "as", "of", "at", "by", "for", "with", "to", "from", "in",
  "out", "on", "off", "this", "that", "what", "which", "who",
  "when", "where",
  // Chinese function words common in titles (Traditional / Simplified).
  // Single characters are already dropped by the length filter.
  "如何", "什麼", "什么", "怎麼", "怎么", "為什麼", "为什么",
  "一個", "一个", "這個", "这个", "那個", "那个", "我們", "我们",
  "你們", "你们", "他們", "他们", "可以", "沒有", "没有", "就是",
  "還是", "还是", "以及", "或是", "關於", "关于",
]);

export class MiniTfIdf {
  private docs = new Map<string, string>();
  private stopWords: Set<string>;
  private K1 = 2.0;
  private b = 0.75;
  private cache?: Map<string, DocumentVector>;
  private norms = new Map<string, number>();

  constructor(
    docs: Record<string, string> = {},
    stopWords: string[] = [],
  ) {
    Object.entries(docs).forEach(([id, text]) => this.docs.set(id, text));
    this.stopWords = stopWords.length > 0
      ? new Set([...STOP_WORDS, ...stopWords])
      : STOP_WORDS;
  }

  private tokenize(text: string): string[] {
    return splitWords(text)
      .map((w) => w.toLowerCase())
      .filter((w) => w.length > 1 || ["i", "a"].includes(w))
      .filter((w) => !/^\d+$/.test(w));
  }

  private termFreq(tokens: string[]): Map<string, number> {
    const freq = new Map<string, number>();
    for (const token of tokens) {
      freq.set(token, (freq.get(token) || 0) + 1);
    }
    return freq;
  }

  private getVectors(): Map<string, DocumentVector> {
    if (this.cache) return this.cache;

    const vectors = new Map<string, DocumentVector>();
    const docTokens = new Map<string, string[]>();
    const docFreq = new Map<string, number>();

    for (const [id, text] of this.docs) {
      const tokens = this.tokenize(text).filter((t) => !this.stopWords.has(t));
      docTokens.set(id, tokens);
      
      const uniqueTerms = new Set(tokens);
      for (const term of uniqueTerms) {
        docFreq.set(term, (docFreq.get(term) || 0) + 1);
      }
    }

    const N = this.docs.size;
    if (N === 0) return vectors;

    const totalTokens = Array.from(docTokens.values())
      .reduce((sum, tokens) => sum + tokens.length, 0);
    const avgDocLen = totalTokens / N;

    for (const [id, tokens] of docTokens) {
      const tf = this.termFreq(tokens);
      const vector: DocumentVector = new Map();
      const normalizedLen = tokens.length / avgDocLen;

      for (const [term, termFreq] of tf) {
        const df = docFreq.get(term) ?? 1;
        const idf = Math.log((N + 1) / df);
        const weight = (idf * termFreq * (this.K1 + 1)) /
          (this.K1 * (1 - this.b + this.b * normalizedLen) + termFreq);
        vector.set(term, weight);
      }

      vectors.set(id, vector);
      let normSquared = 0;
      for (const w of vector.values()) normSquared += w * w;
      this.norms.set(id, Math.sqrt(normSquared));
    }

    this.cache = vectors;
    return vectors;
  }

  topTerms(id: string, n = 10): [string, number][] {
    const vector = this.getVectors().get(id);
    if (!vector) return [];

    return Array.from(vector.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, n);
  }

  /** Cosine similarity; norms are precomputed and only shared terms are visited. */
  similarity(id1: string, id2: string): number {
    const vectors = this.getVectors();
    const v1 = vectors.get(id1);
    const v2 = vectors.get(id2);
    if (!v1 || !v2) return 0;

    const [small, large] = v1.size <= v2.size ? [v1, v2] : [v2, v1];
    let dotProduct = 0;
    for (const [term, w] of small) {
      const other = large.get(term);
      if (other !== undefined) dotProduct += w * other;
    }

    const magnitudeProduct = (this.norms.get(id1) ?? 0) * (this.norms.get(id2) ?? 0);
    return magnitudeProduct > 0 ? dotProduct / magnitudeProduct : 0;
  }
}
