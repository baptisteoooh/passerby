/** Opens the panel and hands it the text the person chose. The text only goes through the memory of the browser. */
declare const chrome: any;

export type Picked = { text: string; tabId: number; frameId: number; canReplace: boolean; at: number };

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({ id: "check", title: "Check with Passerby", contexts: ["selection", "editable"] });
});
chrome.contextMenus.onClicked.addListener((info: any, tab: any) => pick(tab.id, info.frameId ?? 0, info.selectionText ?? ""));
chrome.action.onClicked.addListener((tab: any) => pick(tab.id, 0, ""));

async function pick(tabId: number, frameId: number, fallback: string) {
  // Chrome only opens the panel right after the click, so this comes before anything slow.
  const opened = chrome.sidePanel.open({ tabId });
  let found: { text: string; canReplace: boolean } | null = null;
  try {
    const [answer] = await chrome.scripting.executeScript({ target: { tabId, frameIds: [frameId] }, func: takeText });
    found = answer?.result ?? null;
  } catch { /* Chrome's own pages cannot be read: the person can still paste. */ }
  await opened;
  const picked: Picked = { text: found?.text || fallback, tabId, frameId, canReplace: found?.canReplace ?? false, at: Date.now() };
  await chrome.storage.session.set({ picked });
}

/** Runs in the page: the selected text, or the whole box when nothing is selected. Remembers where to put the answer. */
function takeText() {
  const page = window as any;
  const el = document.activeElement as HTMLElement | null;
  page.passerby = null;
  if (el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && el.selectionStart !== null && el.type !== "password")) {
    let start = el.selectionStart ?? 0, end = el.selectionEnd ?? 0;
    if (start === end) { start = 0; end = el.value.length; }
    page.passerby = { el, start, end };
    return { text: el.value.slice(start, end), canReplace: true };
  }
  const selection = getSelection();
  if (el?.isContentEditable && selection) {
    if (selection.isCollapsed) selection.selectAllChildren(el);
    page.passerby = { el, range: selection.getRangeAt(0).cloneRange() };
    return { text: selection.toString(), canReplace: true };
  }
  return { text: selection?.toString() ?? "", canReplace: false };
}
