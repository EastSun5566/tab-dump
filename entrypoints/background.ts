import { forgetLiveState, getStashWindowId, stashTabs } from '@/utils/stash';
import {
  getSettings,
  isNewTabPage,
  nextGroupId,
  updateGroups,
  withoutLiveTabs,
} from '@/utils/storage';

const EXTENSION_PAGE = /^(chrome|moz)-extension:\/\//;

function ids(tabs: { id?: number }[]): number[] {
  return tabs.flatMap((t) => (t.id === undefined ? [] : [t.id]));
}

export default defineBackground(() => {
  // Window and tab ids from the previous browser session are meaningless now
  browser.runtime.onStartup.addListener(() => {
    forgetLiveState().catch((error) => console.error('Failed to reset live tabs:', error));
  });

  // Use browserAction for MV2 (Firefox) or action for MV3 (Chrome)
  const actionApi = browser.action || browser.browserAction;
  actionApi.onClicked.addListener(async (currentTab) => {
    if (currentTab.incognito) return;
    const stashWindowId = await getStashWindowId();
    // Dumping the stash window into itself would list its tabs twice
    if (currentTab.windowId === stashWindowId) return;

    // The window whose button was clicked, not whichever window was focused last
    const windowTabs = await browser.tabs.query({ windowId: currentTab.windowId });
    const tabsToSave = windowTabs.filter(
      (t) => !t.pinned && !EXTENSION_PAGE.test(t.url ?? '') && !isNewTabPage(t.url),
    );
    // New tab pages are closed but not saved
    const newTabPages = windowTabs.filter(
      (t) => !t.pinned && !EXTENSION_PAGE.test(t.url ?? '') && isNewTabPage(t.url),
    );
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
            url: t.url,
            favIconUrl: t.favIconUrl,
            ...(keepTabsAlive && t.id !== undefined ? { liveTabId: t.id } : {}),
          })),
        },
        ...groups,
      ];
    }).then((groups) => groups[0]?.id);

    // Reuse an open manager tab instead of piling up a new one per dump.
    // Done before moving tabs away, so this window never ends up empty.
    const managerUrl = browser.runtime.getURL('/manager.html');
    const managerTab = windowTabs.find((t) => t.url?.startsWith(managerUrl));
    if (managerTab?.id !== undefined) {
      await browser.tabs.update(managerTab.id, { active: true });
    } else {
      await browser.tabs.create({ url: managerUrl, windowId: currentTab.windowId });
    }

    if (keepTabsAlive && (await stashTabs(ids(tabsToSave)))) {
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
  });
});
