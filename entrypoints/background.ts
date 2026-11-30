import { isNewTabPage, nextGroupId, updateGroups } from '@/utils/storage';

const EXTENSION_PAGE = /^(chrome|moz)-extension:\/\//;

export default defineBackground(() => {
  // Use browserAction for MV2 (Firefox) or action for MV3 (Chrome)
  const actionApi = browser.action || browser.browserAction;
  actionApi.onClicked.addListener(async (currentTab) => {
    if (currentTab.incognito) return;

    // The window whose button was clicked, not whichever window was focused last
    const windowTabs = await browser.tabs.query({ windowId: currentTab.windowId });
    const tabsToSave = windowTabs.filter(
      (t) => !t.pinned && !EXTENSION_PAGE.test(t.url ?? '') && !isNewTabPage(t.url),
    );
    // Close new tab pages too, they are just not saved
    const tabsToClose = windowTabs.filter(
      (t) => !t.pinned && !EXTENSION_PAGE.test(t.url ?? ''),
    );
    if (tabsToSave.length === 0) return;

    await updateGroups((groups) => [
      {
        id: nextGroupId(groups),
        date: new Date().toLocaleString(),
        tabs: tabsToSave.map((t) => ({
          id: crypto.randomUUID(),
          title: t.title,
          url: t.url,
          favIconUrl: t.favIconUrl,
        })),
      },
      ...groups,
    ]);

    // Reuse an open manager tab instead of piling up a new one per dump
    const managerUrl = browser.runtime.getURL('/manager.html');
    const managerTab = windowTabs.find((t) => t.url?.startsWith(managerUrl));
    if (managerTab?.id !== undefined) {
      await browser.tabs.update(managerTab.id, { active: true });
    } else {
      await browser.tabs.create({ url: managerUrl, windowId: currentTab.windowId });
    }

    await browser.tabs.remove(
      tabsToClose.flatMap((t) => (t.id === undefined ? [] : [t.id])),
    );
  });
});
