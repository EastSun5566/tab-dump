import { browser } from 'wxt/browser';

export interface SavedTab {
  /** Stable id, so deletes don't depend on array positions. */
  id: string;
  title?: string;
  url?: string;
  favIconUrl?: string;
  /**
   * Id of the still-open tab in the stash window ("Keep tabs alive").
   * Only valid within one browser session; cleared on startup.
   */
  liveTabId?: number;
}

export interface TabGroup {
  id: number;
  date: string;
  tabs: SavedTab[];
}

export const STORAGE_KEY = 'tabGroups';
export const SETTINGS_KEY = 'settings';

export interface Settings {
  /** Move dumped tabs to a minimized window instead of closing them. */
  keepTabsAlive: boolean;
}

const DEFAULT_SETTINGS: Settings = { keepTabsAlive: false };

/** Empty tabs: nothing worth keeping, and Firefox refuses to reopen `about:` pages. */
const NEW_TAB_URLS = new Set([
  'about:blank',
  'about:home',
  'about:newtab',
  'about:privatebrowsing',
  'chrome://newtab',
  'chrome://new-tab-page',
  'edge://newtab',
]);

export function isNewTabPage(url: string | undefined): boolean {
  return !url || NEW_TAB_URLS.has(url.replace(/\/$/, ''));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function optionalString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

/**
 * Coerce untrusted data (storage written by older versions, imported backups)
 * into valid groups. Malformed entries are dropped and tabs without an id get one;
 * `changed` reports whether either happened.
 */
export function normalizeGroups(raw: unknown): { groups: TabGroup[]; changed: boolean } {
  if (raw === undefined) return { groups: [], changed: false };
  if (!Array.isArray(raw)) return { groups: [], changed: true };

  let changed = false;
  const groups: TabGroup[] = [];

  for (const group of raw) {
    if (!isRecord(group) || typeof group.id !== 'number' || !Array.isArray(group.tabs)) {
      changed = true;
      continue;
    }

    const tabs: SavedTab[] = [];
    for (const tab of group.tabs) {
      if (!isRecord(tab)) {
        changed = true;
        continue;
      }
      let id = optionalString(tab.id);
      if (!id) {
        id = crypto.randomUUID();
        changed = true;
      }
      tabs.push({
        id,
        title: optionalString(tab.title),
        url: optionalString(tab.url),
        favIconUrl: optionalString(tab.favIconUrl),
        ...(typeof tab.liveTabId === 'number' ? { liveTabId: tab.liveTabId } : {}),
      });
    }

    groups.push({
      id: group.id,
      date: optionalString(group.date) ?? new Date(group.id).toLocaleString(),
      tabs,
    });
  }

  return { groups, changed };
}

/** A group id that is not used yet; also a timestamp for freshly dumped groups. */
export function nextGroupId(existing: TabGroup[]): number {
  return Math.max(Date.now(), ...existing.map((g) => g.id + 1));
}

function withoutLiveTab({ liveTabId: _, ...tab }: SavedTab): SavedTab {
  return tab;
}

/**
 * Give imported groups new ids so importing the same backup twice can't collide.
 * Live tab ids are dropped: they would point at unrelated tabs.
 */
export function withFreshIds(imported: TabGroup[], existing: TabGroup[]): TabGroup[] {
  let id = nextGroupId(existing);
  return imported.map((group) => ({
    ...group,
    id: id++,
    tabs: group.tabs.map((tab) => ({ ...withoutLiveTab(tab), id: crypto.randomUUID() })),
  }));
}

/**
 * Drops every live tab id: for backup files, and after a browser restart
 * renumbered all tabs. Live ids only mean something within one session.
 */
export function withoutLiveTabs(groups: TabGroup[]): TabGroup[] {
  return groups.map((group) => ({ ...group, tabs: group.tabs.map(withoutLiveTab) }));
}

export async function getSettings(): Promise<Settings> {
  const result = await browser.storage.local.get(SETTINGS_KEY);
  const stored = result[SETTINGS_KEY];
  return {
    keepTabsAlive: isRecord(stored) && typeof stored.keepTabsAlive === 'boolean'
      ? stored.keepTabsAlive
      : DEFAULT_SETTINGS.keepTabsAlive,
  };
}

export async function setSettings(settings: Settings): Promise<void> {
  await browser.storage.local.set({ [SETTINGS_KEY]: settings });
}

/** Reads all groups, persisting the migration if older data lacked tab ids. */
export async function loadGroups(): Promise<TabGroup[]> {
  const result = await browser.storage.local.get(STORAGE_KEY);
  const { groups, changed } = normalizeGroups(result[STORAGE_KEY]);
  if (changed) await browser.storage.local.set({ [STORAGE_KEY]: groups });
  return groups;
}

let queue: Promise<unknown> = Promise.resolve();

/**
 * Read-modify-write, serialized within this page so overlapping updates
 * (e.g. two quick deletes) never work on a stale copy. Empty groups are dropped.
 */
export function updateGroups(update: (groups: TabGroup[]) => TabGroup[]): Promise<TabGroup[]> {
  const run = queue.then(async () => {
    const groups = update(await loadGroups()).filter((g) => g.tabs.length > 0);
    await browser.storage.local.set({ [STORAGE_KEY]: groups });
    return groups;
  });
  queue = run.catch(() => {});
  return run;
}
