import { getSearchUrl } from "../settings";
import { logError, logInfo, logWarn } from "../utils/logger";
import { isEnabled as getEnabled, getSettings } from "../utils/storage";

const context = "all";
const title = "選択＆カスタム検索: ";

console.log("background script");

chrome.runtime.onInstalled.addListener(async (details) => {
  if (details.reason === "install") {
    logInfo("拡張機能がインストールされました", "background");
  } else if (details.reason === "update") {
    logInfo(
      `拡張機能がアップデートされました (v${details.previousVersion ?? "?"} → v${chrome.runtime.getManifest().version})`,
      "background",
    );
  }

  const isEnabled = await getEnabled();
  chrome.contextMenus.create({
    title: `${title}${isEnabled ? "OFFにする" : "ONにする"}`,
    contexts: [context],
    id: "Sample",
  });
});

chrome.storage.onChanged.addListener((changes) => {
  if (changes.isEnabled) {
    updateContextMenu();
  }
});

chrome.contextMenus.onClicked.addListener(async (info) => {
  if (info.menuItemId === "Sample") {
    const isEnabled = !(await getEnabled());
    chrome.storage.local.set({ isEnabled });
    updateContextMenu();
  }
});

function isKeyEnabledMessage(m: unknown): m is { keyEnabled: boolean } {
  return typeof m === "object" && m !== null && "keyEnabled" in m;
}

function isActionMessage(m: unknown): m is { action: string; url?: string } {
  return typeof m === "object" && m !== null && "action" in m;
}

async function toggleEnabled(): Promise<void> {
  const isEnabled = !(await getEnabled());
  chrome.storage.local.set({ isEnabled });
  updateContextMenu();
}

chrome.tabs.onUpdated.addListener((_tabId, changeInfo) => {
  if (changeInfo.status === "complete") {
    updateContextMenu();
  }
});

async function updateContextMenu(): Promise<void> {
  const isEnabled = await getEnabled();
  chrome.contextMenus.remove("Sample", () => {
    if (!chrome.runtime.lastError) {
      chrome.contextMenus.create({
        title: `${title}${isEnabled ? "OFFにする" : "ONにする"}`,
        contexts: [context],
        id: "Sample",
      });
    }
  });
}

async function openSearchResult(
  message: unknown,
  sender: chrome.runtime.MessageSender,
): Promise<void> {
  if (isActionMessage(message)) {
    if (message.action === "createSplitView" && typeof message.url === "string") {
      const properties = { url: message.url, windowId: sender.tab?.windowId, active: true };
      // Chrome 155 未満では splitWithTabId が無視されるため，API の有無を確認する．
      const tabs = chrome.tabs as typeof chrome.tabs & { createSplit?: unknown };
      try {
        if (typeof tabs.createSplit === "function" && sender.tab?.id !== undefined) {
          const splitProperties = {
            ...properties,
            splitWithTabId: sender.tab.id,
            pinned: sender.tab.pinned,
          };
          await tabs.create(splitProperties);
          return;
        }
      } catch (error) {
        logWarn("分割表示できないため，新しいタブで検索します", "background", String(error));
      }
      try {
        await tabs.create(properties);
      } catch (error) {
        logError("検索結果を開けませんでした", "background", error);
      }
    } else if (message.action === "createWindow") {
      chrome.windows.create({ url: message.url });
    } else if (message.action === "createIncognitoWindow") {
      chrome.windows.create({ url: message.url, incognito: true });
    }
  }
}

async function sendBackgroundSearch(url: string, selectedText: string): Promise<string> {
  try {
    const target = new URL(url);
    if (target.protocol !== "http:" && target.protocol !== "https:")
      return "送信先の設定を確認してください";

    // アイコンをクリックした操作が有効なうちに権限を求める。
    const granted = await chrome.permissions.request({
      origins: [`${target.protocol}//${target.hostname}/*`],
    });
    if (!granted) return "送信先へのアクセスが許可されませんでした";

    const { sites, searchMode } = await getSettings();
    const registered = sites.some(
      (site) =>
        site.isVisible !== false &&
        (site.searchMode ?? searchMode) === "background-send" &&
        site.searchQuery &&
        !`${site.url}${site.searchQuery}`.includes("#") &&
        getSearchUrl(site, selectedText) === url &&
        new URL(site.url).origin === target.origin,
    );
    if (!registered) return "送信先の設定を確認してください";

    const response = await fetch(target, {
      cache: "no-store",
      credentials: "omit",
      redirect: "manual",
    });
    await response.body?.cancel();
    if (response.type === "opaqueredirect") return "送信しました（リダイレクト応答）";
    return response.ok ? "送信しました" : `送信に失敗しました（HTTP ${response.status}）`;
  } catch {
    return "送信できませんでした";
  }
}

chrome.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
  if (isActionMessage(message) && message.action === "backgroundSend") {
    if (
      typeof message.url === "string" &&
      "selectedText" in message &&
      typeof message.selectedText === "string"
    ) {
      void sendBackgroundSearch(message.url, message.selectedText).then(sendResponse);
      return true;
    }
    return;
  }
  if (isKeyEnabledMessage(message) && Boolean(message.keyEnabled) !== undefined) {
    void toggleEnabled();
  } else {
    void openSearchResult(message, sender);
  }
});
