import { MiniTfIdf } from './tfidf';

export interface TabItem {
  id: string;
  title: string;
  url: string;
}

const DOMAIN_STOP_WORDS = [
  'com', 'org', 'net', 'io', 'dev', 'co', 'www',
  'http', 'https',
  'page', 'home', 'index', 'view', 'site'
];

function cleanTitle(title: string, url: string): string {
  try {
    const urlObj = new URL(url);
    const domain = urlObj.hostname.replace(/^www\./, '').split('.')[0];

    let cleaned = title.toLowerCase();
    cleaned = cleaned.replace(new RegExp(`[\\s\\-–—|]+${domain}\\s*$`, 'gi'), '');
    
    return cleaned
      .replace(/[|•·\-–—]/g, ' ')
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  } catch {
    return title.toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
}

/**
 * Single-linkage clustering cut at `threshold`.
 *
 * Repeatedly merging any two clusters that have a pair above the threshold
 * ends in the connected components of the "similarity >= threshold" graph, so
 * union-find gets the same result in one O(n²) pass, skipping pairs that are
 * already connected and never holding an n×n matrix.
 * Components are ordered by their smallest index, members ascending.
 */
function singleLinkageClusters(
  n: number,
  isLinked: (i: number, j: number) => boolean
): number[][] {
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (x: number): number => {
    while (parent[x] !== x) {
      const grandparent = parent[parent[x]!]!;
      parent[x] = grandparent; // path halving
      x = grandparent;
    }
    return x;
  };

  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const ri = find(i);
      const rj = find(j);
      if (ri === rj || !isLinked(i, j)) continue;
      // Keep the smallest index as root
      if (ri < rj) parent[rj] = ri;
      else parent[ri] = rj;
    }
  }

  const components = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    const root = find(i);
    const members = components.get(root);
    if (members) members.push(i);
    else components.set(root, [i]);
  }
  return [...components.values()];
}

function nameCluster(
  clusterTabs: TabItem[],
  tfidf: MiniTfIdf
): string {
  if (clusterTabs.length === 0) return 'Empty';
  
  // Prefer the term shared by the most tabs, then the highest total weight.
  // Ranking by weight alone lets a rare term from one tab name the whole
  // cluster, e.g. CJK bigram fragments like 行必 from 自由行必買.
  const termStats = new Map<string, { tabs: number; score: number }>();
  for (const tab of clusterTabs) {
    for (const [term, score] of tfidf.topTerms(tab.id, Infinity)) {
      const stats = termStats.get(term);
      if (stats) {
        stats.tabs++;
        stats.score += score;
      } else {
        termStats.set(term, { tabs: 1, score });
      }
    }
  }

  let bestTerm: string | undefined;
  let best = { tabs: 0, score: -Infinity };
  for (const [term, stats] of termStats) {
    if (stats.tabs > best.tabs || (stats.tabs === best.tabs && stats.score > best.score)) {
      bestTerm = term;
      best = stats;
    }
  }

  return bestTerm ? capitalize(bestTerm) : 'Misc';
}

function capitalize(str: string): string {
  if (!str) return '';
  return str.charAt(0).toUpperCase() + str.slice(1);
}

export function clusterTabs(
  tabs: TabItem[],
  options: {
    threshold?: number;
    minClusterSize?: number;
  } = {}
): Map<string, TabItem[]> {
  const {
    threshold = 0.25,
    minClusterSize = 2
  } = options;
  
  if (tabs.length === 0) return new Map();
  if (tabs.length === 1) return new Map([['Other', tabs]]);

  // 1. Prepare documents
  const docs: Record<string, string> = {};
  for (const tab of tabs) {
    docs[tab.id] = cleanTitle(tab.title, tab.url);
  }

  // 2. Build TF-IDF model
  const tfidf = new MiniTfIdf(docs, DOMAIN_STOP_WORDS);

  // 3. Cluster tabs whose similarity reaches the threshold
  const ids = tabs.map(t => t.id);
  const clusterIndices = singleLinkageClusters(
    ids.length,
    (i, j) => tfidf.similarity(ids[i]!, ids[j]!) >= threshold
  );

  // 4. Name each cluster and collect results
  const result = new Map<string, TabItem[]>();
  const singletons: TabItem[] = [];

  for (const indices of clusterIndices) {
    if (indices.length < minClusterSize) {
      // Clusters that are too small go to "Other"
      singletons.push(...indices.map(idx => tabs[idx]!));
      continue;
    }

    const clusterTabs = indices.map(idx => tabs[idx]!);
    const name = nameCluster(clusterTabs, tfidf);
    
    // Handle naming conflicts
    let finalName = name;
    let counter = 2;
    while (result.has(finalName)) {
      finalName = `${name} (${counter++})`;
    }
    
    result.set(finalName, clusterTabs);
  }

  // 5. Handle single tabs
  if (singletons.length > 0) {
    result.set('Other', singletons);
  }

  // 6. Sort by size
  return new Map(
    [...result.entries()].sort((a, b) => b[1].length - a[1].length)
  );
}
