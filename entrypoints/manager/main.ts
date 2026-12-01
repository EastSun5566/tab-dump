import { browser } from 'wxt/browser';
import { clusterTabs } from './utils/clustering';
import { closeLiveTabs, getStashWindowId, takeLiveTab } from '@/utils/stash';
import {
  getSettings,
  loadGroups,
  normalizeGroups,
  setSettings,
  SETTINGS_KEY,
  STORAGE_KEY,
  updateGroups,
  withFreshIds,
  withoutLiveTabs,
  type SavedTab,
  type TabGroup,
} from '@/utils/storage';

type ViewMode = 'timeline' | 'grouped';
let currentView: ViewMode = 'timeline';

/** In-memory copy of storage, kept fresh by storage.onChanged. */
let groups: TabGroup[] = [];

const FALLBACK_ICON = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6" fill="%23ccc"/></svg>';

/** Chromium serves favicons from its local cache when we hold the `favicon` permission. */
const HAS_FAVICON_API = browser.runtime.getManifest().permissions?.includes('favicon') ?? false;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

async function mutate(update: (groups: TabGroup[]) => TabGroup[]) {
  try {
    // Rendering happens in the storage.onChanged listener
    await updateGroups(update);
  } catch (error) {
    console.error('Failed to save tab groups:', error);
    alert('Failed to save changes. Please try again.');
  }
}

/** Removes entries from the list only; their tabs are back in a window. */
function forgetTabs(ids: Set<string>) {
  return mutate((gs) =>
    gs.map((g) => ({ ...g, tabs: g.tabs.filter((t) => !ids.has(t.id)) })),
  );
}

/** Entries being restored or deleted; a double click must not handle them twice. */
const busy = new Set<string>();

/** Runs `action` on the tabs that aren't already being handled. */
async function exclusively(tabs: SavedTab[], action: (tabs: SavedTab[]) => Promise<void>) {
  const free = tabs.filter((t) => !busy.has(t.id));
  if (free.length === 0) return;
  free.forEach((t) => busy.add(t.id));
  try {
    await action(free);
  } finally {
    free.forEach((t) => busy.delete(t.id));
  }
}

/** Deletes entries, closing their live tabs in the stash window too. */
function deleteTabs(tabs: SavedTab[]) {
  return exclusively(tabs, async (free) => {
    await closeLiveTabs(free);
    await forgetTabs(new Set(free.map((t) => t.id)));
  });
}

async function deleteGroup(group: TabGroup) {
  await closeLiveTabs(group.tabs);
  await mutate((gs) => gs.filter((g) => g.id !== group.id));
}

/**
 * Brings tabs back into this window and removes them from the list. A tab
 * still alive in the stash window is moved back (no reload); otherwise its URL
 * is opened. A tab that fails (e.g. an `about:` page in Firefox) stays saved
 * instead of aborting the rest.
 */
function restoreTabs(tabs: SavedTab[], { activate = false } = {}) {
  return exclusively(tabs, (free) => reopen(free, activate));
}

async function reopen(tabs: SavedTab[], activate: boolean) {
  const done = new Set<string>();
  let failed = 0;
  const [currentWindow, stashWindowId] = await Promise.all([
    browser.windows.getCurrent(),
    getStashWindowId(),
  ]);

  for (const tab of tabs) {
    if (
      currentWindow.id !== undefined &&
      (await takeLiveTab(tab, currentWindow.id, stashWindowId, activate))
    ) {
      done.add(tab.id);
      continue;
    }
    if (!tab.url) {
      done.add(tab.id);
      continue;
    }
    try {
      await browser.tabs.create({ url: tab.url, active: activate });
      done.add(tab.id);
    } catch (error) {
      console.warn(`Failed to restore ${tab.url}:`, error);
      failed++;
    }
  }

  await forgetTabs(done);
  if (failed > 0) {
    alert(`${failed} tab(s) couldn't be reopened by the browser and were kept in the list.`);
  }
}

function groupTabsByClustering(groups: TabGroup[]): Map<string, SavedTab[]> {
  const allTabs = groups.flatMap((g) => g.tabs);
  const byId = new Map(allTabs.map((t) => [t.id, t]));

  const clusters = clusterTabs(
    allTabs.map((t) => ({ id: t.id, title: t.title ?? '', url: t.url ?? '' })),
    { threshold: 0.15, minClusterSize: 2 },
  );

  const result = new Map<string, SavedTab[]>();
  for (const [name, items] of clusters) {
    const tabs = items.flatMap((item) => byId.get(item.id) ?? []);
    if (tabs.length > 0) result.set(name, tabs);
  }
  return result;
}

function getFaviconUrl(tab: SavedTab): string {
  if (HAS_FAVICON_API && tab.url) {
    const url = new URL('/_favicon/', location.origin);
    url.searchParams.set('pageUrl', tab.url);
    url.searchParams.set('size', '32');
    return url.href;
  }
  // Never resolve through a third-party favicon service
  if (tab.favIconUrl && /^(https?|data):/.test(tab.favIconUrl)) {
    return tab.favIconUrl;
  }
  return FALLBACK_ICON;
}

function createTabElement(tab: SavedTab): HTMLLIElement {
  const img = el('img', { src: getFaviconUrl(tab), alt: '' });
  img.addEventListener('error', () => { img.src = FALLBACK_ICON; }, { once: true });

  const a = el('a', { href: tab.url || '#' }, tab.title || 'Untitled');
  a.addEventListener('click', (e) => {
    // Ctrl/⌘/Shift-click (and middle click, which fires no `click`): the
    // browser opens a copy and the entry stays in the list. Not Alt: Chrome
    // downloads the link on Alt-click.
    if (e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    restoreTabs([tab], { activate: true });
  });

  const btn = el('button', { type: 'button' }, '✕');
  btn.setAttribute('aria-label', 'Delete tab');
  btn.addEventListener('click', () => deleteTabs([tab]));

  return el('li', {}, img, a, btn);
}

function createSection(
  label: string,
  tabs: SavedTab[],
  onRestore: () => Promise<void>,
  onDelete: () => void,
): HTMLDetailsElement {
  // textContent only: titles and dates may come from web pages or imported files
  const restoreBtn = el('button', { type: 'button' }, 'Restore All');
  restoreBtn.addEventListener('click', async (e) => {
    e.stopPropagation();
    restoreBtn.disabled = true; // guard against restoring twice
    try {
      await onRestore();
    } finally {
      restoreBtn.disabled = false;
    }
  });

  const deleteBtn = el('button', { type: 'button' }, 'Delete');
  deleteBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    onDelete();
  });

  const summary = el(
    'summary',
    {},
    el('span', { className: 'title-text' }, `${label} (${tabs.length})`),
    restoreBtn,
    deleteBtn,
  );
  const ul = el('ul', {}, ...tabs.map(createTabElement));
  ul.setAttribute('role', 'list');

  return el('details', { open: true }, summary, ul);
}

function renderTimeline(): HTMLElement[] {
  return groups.map((group) =>
    createSection(
      group.date,
      group.tabs,
      () => restoreTabs(group.tabs),
      () => {
        if (confirm(`Delete group from ${group.date}?`)) deleteGroup(group);
      },
    ),
  );
}

function renderGrouped(): HTMLElement[] {
  return [...groupTabsByClustering(groups)].map(([keyword, tabs]) =>
    createSection(
      `📁 ${keyword}`,
      tabs,
      () => restoreTabs(tabs),
      () => {
        if (confirm(`Delete all ${tabs.length} tabs in "${keyword}"?`)) {
          deleteTabs(tabs);
        }
      },
    ),
  );
}

/** Lets the browser paint before blocking work; rAF never fires in hidden tabs. */
function nextPaint(): Promise<void> {
  return new Promise((resolve) => {
    if (document.hidden) resolve();
    else requestAnimationFrame(() => setTimeout(resolve, 0));
  });
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

function renderStats() {
  const stats = document.getElementById('stats');
  if (!stats) return;
  const tabCount = groups.reduce((sum, g) => sum + g.tabs.length, 0);
  stats.textContent = groups.length > 0
    ? `${plural(tabCount, 'tab')} in ${plural(groups.length, 'group')}`
    : '';
}

function renderFooter() {
  const { version, description, homepage_url: homepage } = browser.runtime.getManifest();
  const versionEl = document.getElementById('version');
  const descriptionEl = document.getElementById('description');
  if (versionEl) versionEl.textContent = `v${version}`;
  if (descriptionEl) descriptionEl.textContent = description ?? '';

  for (const link of document.querySelectorAll<HTMLAnchorElement>('a[data-repo-path]')) {
    if (homepage) link.href = homepage + (link.dataset.repoPath ?? '');
    else link.hidden = true;
  }
}

let renderedView: ViewMode | undefined;
let renderId = 0;

async function render() {
  const container = document.getElementById('container');
  if (!container) return;
  const id = ++renderId;
  renderStats();

  if (groups.length === 0) {
    container.replaceChildren(el('p', { className: 'empty' }, 'No tabs saved yet.'));
  } else if (currentView === 'timeline') {
    container.replaceChildren(...renderTimeline());
  } else {
    // Clustering is synchronous; show progress when switching to this view
    if (renderedView !== 'grouped') {
      container.replaceChildren(el('p', { className: 'loading' }, 'Analyzing tabs...'));
      await nextPaint();
      if (id !== renderId) return; // a newer render took over
    }
    container.replaceChildren(...renderGrouped());
  }
  renderedView = currentView;
}

function setView(view: ViewMode) {
  currentView = view;
  document.getElementById('timelineBtn')?.classList.toggle('active', view === 'timeline');
  document.getElementById('groupedBtn')?.classList.toggle('active', view === 'grouped');
  render();
}

function exportData() {
  const data = {
    tabGroups: withoutLiveTabs(groups),
    exportedAt: new Date().toISOString(),
    version: '1.0',
  };

  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = el('a', {
    href: url,
    download: `tabdump-backup-${new Date().toISOString().slice(0, 10)}.json`,
  });
  a.click();
  // Revoking right away can cancel the download in Firefox
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function importData(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;

  try {
    const json: unknown = JSON.parse(await file.text());
    const raw = typeof json === 'object' && json !== null && 'tabGroups' in json
      ? json.tabGroups
      : undefined;
    if (!Array.isArray(raw)) {
      alert('Invalid file format');
      return;
    }

    const imported = normalizeGroups(raw).groups.filter((g) => g.tabs.length > 0);
    await updateGroups((gs) => [...withFreshIds(imported, gs), ...gs]);
    alert(`Imported ${imported.length} group(s)`);
  } catch (error) {
    console.error('Import failed:', error);
    alert('Failed to import file');
  }
}

const keepAliveToggle = document.getElementById('keepAliveToggle') as HTMLInputElement | null;

async function syncKeepAliveToggle() {
  if (keepAliveToggle) keepAliveToggle.checked = (await getSettings()).keepTabsAlive;
}

keepAliveToggle?.addEventListener('change', () => {
  setSettings({ keepTabsAlive: keepAliveToggle.checked }).catch((error) => {
    console.error('Failed to save settings:', error);
    alert('Failed to save settings. Please try again.');
    syncKeepAliveToggle();
  });
});

browser.storage.onChanged.addListener(async (changes, area) => {
  if (area !== 'local') return;
  if (changes[SETTINGS_KEY]) syncKeepAliveToggle();

  const change = changes[STORAGE_KEY];
  if (!change) return;
  const { groups: next, changed } = normalizeGroups(change.newValue);
  // Data without tab ids (written by an older version): migrate and persist
  groups = changed ? await loadGroups() : next;
  render();
});

document.getElementById('timelineBtn')?.addEventListener('click', () => setView('timeline'));
document.getElementById('groupedBtn')?.addEventListener('click', () => setView('grouped'));
document.getElementById('exportBtn')?.addEventListener('click', exportData);
document.getElementById('importBtn')?.addEventListener('click', () => {
  document.getElementById('fileInput')?.click();
});
document.getElementById('fileInput')?.addEventListener('change', importData);

renderFooter();
syncKeepAliveToggle();

loadGroups()
  .then((loaded) => { groups = loaded; })
  .catch((error) => console.error('Failed to load tab groups:', error))
  .finally(render);
