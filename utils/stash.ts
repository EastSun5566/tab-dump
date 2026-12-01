/**
 * "Keep tabs alive": dumped tabs move to one minimized stash window instead of
 * being closed, and move back on restore, so they don't reload.
 *
 * Rule: a tab is either in the list or in a window, never both. Deleting a
 * list entry closes its live tab; restoring moves it out of the stash.
 *
 * Window and tab ids are only unique within one browser session, so:
 * - the stash window id lives in `storage.session`, which the browser clears
 *   on restart (Firefox < 115 lacks it: storage.local + onStartup instead);
 * - a `liveTabId` only counts while its stash window exists. A new stash
 *   window starts with all old live ids cleared (see background), so an old
 *   id can never point at a tab in the new one.
 */
import { browser } from 'wxt/browser';
import { updateGroups, withoutLiveTabs, type SavedTab } from './storage';

const STASH_WINDOW_KEY = 'stashWindowId';

function stashStorage() {
  return browser.storage.session ?? browser.storage.local;
}

/**
 * The stash window's id, or undefined if there is none in this browser
 * session (never created, closed, or the browser restarted).
 */
export async function getStashWindowId(): Promise<number | undefined> {
  const { [STASH_WINDOW_KEY]: id } = await stashStorage().get(STASH_WINDOW_KEY);
  if (typeof id !== 'number') return undefined;
  try {
    await browser.windows.get(id);
    return id;
  } catch {
    await stashStorage().remove(STASH_WINDOW_KEY);
    return undefined;
  }
}

/** Moves tabs to the stash window, creating it if needed. Returns false on failure. */
export async function stashTabs(tabIds: number[]): Promise<boolean> {
  const [first, ...rest] = tabIds;
  if (first === undefined) return true;

  try {
    let windowId = await getStashWindowId();
    let toMove = tabIds;
    if (windowId === undefined) {
      // Creating a window with `tabId` moves that tab into it
      const created = await browser.windows.create({ tabId: first, state: 'minimized' });
      windowId = created?.id;
      if (windowId === undefined) return false;
      await stashStorage().set({ [STASH_WINDOW_KEY]: windowId });
      toMove = rest;
    }
    if (toMove.length > 0) {
      await browser.tabs.move(toMove, { windowId, index: -1 });
    }
    return true;
  } catch (error) {
    console.error('Failed to stash tabs:', error);
    return false;
  }
}

/**
 * Moves a saved tab's live tab from the stash into `windowId`. Returns false
 * when there is nothing to move (not kept alive, closed, browser restarted),
 * so the caller opens the URL instead.
 */
export async function takeLiveTab(
  tab: SavedTab,
  windowId: number,
  stashWindowId: number | undefined,
  active: boolean,
): Promise<boolean> {
  if (tab.liveTabId === undefined || stashWindowId === undefined) return false;
  try {
    const live = await browser.tabs.get(tab.liveTabId);
    // Only take tabs still in the stash; one dragged elsewhere is the user's now
    if (live.windowId !== stashWindowId || live.id === undefined) return false;
    await browser.tabs.move(live.id, { windowId, index: -1 });
    if (active) await browser.tabs.update(live.id, { active: true });
    return true;
  } catch {
    return false;
  }
}

/** Closes the live tabs of deleted list entries, so the stash doesn't fill with orphans. */
export async function closeLiveTabs(tabs: SavedTab[]): Promise<void> {
  const liveIds = tabs.flatMap((t) => (t.liveTabId === undefined ? [] : [t.liveTabId]));
  if (liveIds.length === 0) return;

  const stashWindowId = await getStashWindowId();
  if (stashWindowId === undefined) return;

  const inStash = new Set(
    (await browser.tabs.query({ windowId: stashWindowId })).map((t) => t.id),
  );
  const toClose = liveIds.filter((id) => inStash.has(id));
  if (toClose.length > 0) {
    await browser.tabs.remove(toClose).catch((error) => {
      console.warn('Failed to close live tabs:', error);
    });
  }
}

/**
 * After a browser restart every window and tab id is renumbered, so stored ids
 * could point at unrelated tabs. Forget them; restores fall back to URLs.
 * Needed where `storage.session` is missing; elsewhere it just tidies up.
 */
export async function forgetLiveState(): Promise<void> {
  await stashStorage().remove(STASH_WINDOW_KEY);
  await updateGroups(withoutLiveTabs);
}
