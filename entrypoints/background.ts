import type { Browser } from 'wxt/browser';
import { forgetLiveState, getStashWindowId, stashTabs } from '@/utils/stash';
import {
  getSettings,
  isNewTabPage,
  loadGroups,
  nextGroupId,
  updateGroups,
  withoutLiveTabs,
} from '@/utils/storage';

type Tab = Browser.tabs.Tab;

const EXTENSION_PAGE = /^(chrome|moz)-extension:\/\//;

function ids(tabs: Tab[]): number[] {
  return tabs.flatMap((t) => (t.id === undefined ? [] : [t.id]));
}

/** A tab still loading its first page has an empty `url`; its target is in `pendingUrl`. */
function urlOf(tab: Tab): string | undefined {
  return tab.url || tab.pendingUrl || undefined;
}

/** Shows the manager page in `windowId`, reusing an open one instead of piling up more. */
async function showManager(windowId: number) {
  const managerUrl = browser.runtime.getURL('/manager.html');
  const windowTabs = await browser.tabs.query({ windowId });
  const managerTab = windowTabs.find((t) => t.url?.startsWith(managerUrl));
  if (managerTab?.id !== undefined) {
    await browser.tabs.update(managerTab.id, { active: true });
  } else {
    await browser.tabs.create({ url: managerUrl, windowId });
  }
}

/** Shows the manager outside the stash window: in another normal window, or a new one. */
async function showManagerOutside(stashWindowId: number) {
  const others = (await browser.windows.getAll({ windowTypes: ['normal'] })).filter(
    (w) => w.id !== undefined && w.id !== stashWindowId && !w.incognito,
  );
  const target = others.find((w) => w.focused) ?? others[0];
  if (target?.id === undefined) {
    await browser.windows.create({ url: browser.runtime.getURL('/manager.html') });
    return;
  }
  await showManager(target.id);
  await browser.windows.update(target.id, { focused: true });
}

async function dump(currentTab: Tab) {
  if (currentTab.incognito || currentTab.windowId === undefined) return;
  const stashWindowId = await getStashWindowId();
  const inStash = currentTab.windowId === stashWindowId;

  // The window whose button was clicked, not whichever window was focused last
  const windowTabs = await browser.tabs.query({ windowId: currentTab.windowId });
  // In the stash window, tabs that are already list entries stay as they are
  const listed = inStash
    ? new Set((await loadGroups()).flatMap((g) => g.tabs.map((t) => t.liveTabId)))
    : new Set<number | undefined>();
  const candidates = windowTabs.filter(
    (t) => !t.pinned && !EXTENSION_PAGE.test(urlOf(t) ?? '') && !listed.has(t.id),
  );
  const tabsToSave = candidates.filter((t) => !isNewTabPage(urlOf(t)));
  // New tab pages are closed but not saved
  const newTabPages = candidates.filter((t) => isNewTabPage(urlOf(t)));
  if (tabsToSave.length === 0) return;

  const { keepTabsAlive } = await getSettings();
  // A new stash window starts clean: old live ids belong to a window that
  // is gone and could collide with the ids of the tabs about to be stashed
  const startsNewStash = keepTabsAlive && stashWindowId === undefined;
  const groupId = await updateGroups((existing) => {
    const groups = startsNewStash ? withoutLiveTabs(existing) : existing;
    const id = nextGroupId(groups);
    return [
      {
        id,
        date: new Date().toLocaleString(),
        tabs: tabsToSave.map((t) => ({
          id: crypto.randomUUID(),
          title: t.title,
          url: urlOf(t),
          favIconUrl: t.favIconUrl,
          ...(keepTabsAlive && t.id !== undefined ? { liveTabId: t.id } : {}),
        })),
      },
      ...groups,
    ];
  }).then((groups) => groups[0]?.id);

  // Done before moving tabs away, so this window never ends up empty
  if (inStash) await showManagerOutside(currentTab.windowId);
  else await showManager(currentTab.windowId);

  // In the stash window the tabs already are where live tabs live
  if (keepTabsAlive && (inStash || (await stashTabs(ids(tabsToSave))))) {
    await browser.tabs.remove(ids(newTabPages));
    return;
  }

  if (keepTabsAlive) {
    // Stashing failed: close as usual and forget this group's live ids,
    // so restoring reopens the URLs
    await updateGroups((groups) =>
      groups.map((g) => (g.id === groupId ? withoutLiveTabs([g])[0]! : g)),
    );
  }
  await browser.tabs.remove(ids([...tabsToSave, ...newTabPages]));
}

export default defineBackground(() => {
  // Window and tab ids from the previous browser session are meaningless now
  browser.runtime.onStartup.addListener(() => {
    forgetLiveState().catch((error) => console.error('Failed to reset live tabs:', error));
  });

  // One dump at a time: a double click must not save (or stash) the same tabs twice
  let queue = Promise.resolve();

  // Use browserAction for MV2 (Firefox) or action for MV3 (Chrome)
  const actionApi = browser.action || browser.browserAction;
  actionApi.onClicked.addListener((currentTab) => {
    queue = queue
      .then(() => dump(currentTab))
      .catch((error) => console.error('Failed to dump tabs:', error));
  });
});
