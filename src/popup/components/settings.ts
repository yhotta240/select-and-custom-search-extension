import Sortable from "sortablejs";
import "../../content/content.css";
import { createSearchOverlay, SEARCH_OVERLAY_ID } from "../../content/search-ui";
import { DEFAULT_SITES, type SearchMode, type Site } from "../../settings";
import { escapeHtml } from "../../utils/html";
import { logError } from "../../utils/logger";
import { getSettings, getStorage, setStorage } from "../../utils/storage";

function qs<T extends HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

function getFaviconUrl(domain: string): string {
  return `https://www.google.com/s2/favicons?sz=64&domain=${domain}`;
}

function normalize(value: unknown): string {
  return value == null || value === "undefined" ? "" : String(value);
}

let sortableInstance: Sortable | null = null;

async function customSearchPreview(): Promise<void> {
  const overlay = document.getElementById(SEARCH_OVERLAY_ID);
  const { host } = await createSearchOverlay("preview", new DOMRect());
  host.style.position = "static";
  const previewElement = qs<HTMLDivElement>("settings-preview");
  previewElement?.appendChild(host);
  if (overlay) overlay.remove();

  listSites();
}

const SORTABLE_ICON = `<i class="bi bi-list" style="font-size:16px"></i>`;
const VISIBLE_ICON = `<i class="bi bi-eye-fill" style="font-size:16px"></i>`;
const HIDDEN_ICON = `<i class="bi bi-eye-slash-fill" style="font-size:16px"></i>`;
const DELETE_ICON = `<i class="bi bi-trash3" style="font-size:16px"></i>`;
const DEFAULT_MODE_LABEL = "全体設定に従う";
const MODE_ABBREVIATIONS: Record<SearchMode | "", string> = {
  "": "既定",
  "new-tab": "新規",
  "current-tab": "現在",
  "new-window": "別窓",
  "split-view": "分割",
  incognito: "秘密",
  "background-send": "送信",
};

function setSiteModeOptions(select: HTMLSelectElement): void {
  const options = Array.from(qs<HTMLSelectElement>("search-mode")?.options ?? [], (option) =>
    option.cloneNode(true),
  );
  select.replaceChildren(new Option(DEFAULT_MODE_LABEL, ""), ...options);
}

async function listSites(): Promise<void> {
  const data = await getStorage<{ sites?: Site[] }>("sites");
  console.log("Loaded sites from storage:", data.sites);
  const sites = data.sites ?? DEFAULT_SITES;

  const siteQueryListBody = qs<HTMLTableSectionElement>("site-query-list-body");
  if (!siteQueryListBody) return;
  siteQueryListBody.innerHTML = "";
  const modeOptions = Array.from(qs<HTMLSelectElement>("search-mode")?.options ?? []);

  sites.forEach((site, index) => {
    const iconUrl = getFaviconUrl(site.url);
    const isVisible = site.isVisible !== false;
    const urlSuffix = normalize(site.urlSuffix);
    const row = document.createElement("tr");
    row.innerHTML = `
      <td class="text-center sortable-list-td bg-outline-secondary d-none" style="cursor: grab;">${SORTABLE_ICON}</td>
      <td class="text-center action-list-td d-none">
        <button class="btn btn-sm p-0 btn-outline-secondary visible-list-btn d-none ${!isVisible ? "icon-is-hidden" : ""}" data-index="${index}">${isVisible ? VISIBLE_ICON : HIDDEN_ICON}</button>
        <button class="btn btn-sm p-0 btn-outline-secondary delete-list-btn d-none ${!isVisible ? "icon-is-hidden" : ""}">${DELETE_ICON}</button>
      </td>
      <td class="text-center"><img src="${iconUrl}" alt="アイコン" style="width:15px; height:15px;"></td>
      <td class="text-nowrap">${site.name}</td>
      <td class="text-nowrap">${site.url}</td>
      <td class="text-nowrap">${site.searchQuery ?? ""}</td>
      <td class="text-nowrap">${escapeHtml(urlSuffix)}</td>
      <td class="text-center text-nowrap"></td>
      <td class="text-nowrap d-none">${site.inputForm ?? ""}</td>
      <td class="text-nowrap d-none">${site.inputButton ?? ""}</td>
    `;
    const mode = site.searchMode ?? "";
    const modeLabel = document.createElement("span");
    modeLabel.textContent = MODE_ABBREVIATIONS[mode];
    modeLabel.title =
      modeOptions.find((option) => option.value === mode)?.text ?? DEFAULT_MODE_LABEL;
    row.cells[7].dataset.searchMode = mode;
    row.cells[7].append(modeLabel);

    if (!isVisible) {
      row.querySelectorAll("td").forEach((td) => {
        td.classList.add("bg-secondary");
      });
    }
    siteQueryListBody.appendChild(row);
  });

  const sortableButton = qs<HTMLInputElement>("sortable-btn-outlined");
  const editButton = qs<HTMLInputElement>("edit-btn-outlined");
  const visibleButton = qs<HTMLInputElement>("visible-btn-outlined");
  const deleteButton = qs<HTMLInputElement>("delete-btn-outlined");

  if (sortableInstance) sortableInstance.destroy();
  sortableInstance = new Sortable(siteQueryListBody, {
    handle: ".sortable-list-td",
    animation: 150,
    ghostClass: "sortable-ghost",
    disabled: !(sortableButton?.checked ?? false),
    onEnd: async (evt) => {
      const d = await getStorage<{ sites?: Site[] }>("sites");
      const currentSites = d.sites ?? DEFAULT_SITES;
      const [movedItem] = currentSites.splice(evt.oldIndex ?? 0, 1);
      currentSites.splice(evt.newIndex ?? 0, 0, movedItem);
      await setStorage({ sites: currentSites });
      await customSearchPreview();
    },
  });

  toggleSortableState(sortableButton?.checked ?? false);
  toggleEditMode(editButton?.checked ?? false, false);
  toggleVisibleState(visibleButton?.checked ?? false, deleteButton?.checked ?? false);
  toggleDeleteVisibility(deleteButton?.checked ?? false, visibleButton?.checked ?? false);
}

function toggleSortableState(checked: boolean): void {
  document.querySelectorAll<HTMLElement>(".sortable-list-td").forEach((el) => {
    el.classList.toggle("d-none", !checked);
  });
  if (sortableInstance) sortableInstance.option("disabled", !checked);
  qs<HTMLElement>("site-query-list")?.classList.toggle("sorting-enabled", checked);
}

function toggleEditMode(isEditing: boolean, shouldSave: boolean): void {
  const siteQueryListBody = qs<HTMLTableSectionElement>("site-query-list-body");
  if (!siteQueryListBody) return;
  const rows = siteQueryListBody.querySelectorAll<HTMLTableRowElement>("tr");

  if (isEditing) {
    rows.forEach((row) => {
      const modeCell = row.cells[7];
      const modeSelect = document.createElement("select");
      modeSelect.className = "form-select form-select-sm";
      modeSelect.ariaLabel = `${row.cells[3]?.textContent} の検索モード`;
      setSiteModeOptions(modeSelect);
      modeSelect.value = modeCell.dataset.searchMode ?? "";
      const modeLabel = modeCell.querySelector("span");
      if (modeLabel) modeLabel.hidden = true;
      modeCell.append(modeSelect);

      for (let i = 3; i <= 6; i++) {
        const cell = row.cells[i];
        if (!cell) continue;
        const originalText = cell.textContent ?? "";
        cell.innerHTML = `<input type="text" class="form-control form-control-sm" value="${escapeHtml(originalText)}">`;
      }
    });
  } else {
    if (shouldSave && siteQueryListBody.querySelector('input[type="text"]')) {
      getStorage<{ sites?: Site[] }>("sites").then((d) => {
        const sites = d.sites ?? DEFAULT_SITES;
        rows.forEach((row, index) => {
          if (!sites[index]) return;
          const nameInput = row.cells[3]?.querySelector<HTMLInputElement>("input");
          const urlInput = row.cells[4]?.querySelector<HTMLInputElement>("input");
          const queryInput = row.cells[5]?.querySelector<HTMLInputElement>("input");
          const urlSuffixInput = row.cells[6]?.querySelector<HTMLInputElement>("input");
          const mode = row.cells[7]?.querySelector("select")?.value as SearchMode | "" | undefined;
          if (nameInput && urlInput && queryInput) {
            sites[index].name = nameInput.value;
            sites[index].url = urlInput.value;
            sites[index].searchQuery = queryInput.value;
            if (urlSuffixInput) sites[index].urlSuffix = urlSuffixInput.value;
            if (mode) sites[index].searchMode = mode;
            else if (mode === "") delete sites[index].searchMode;
          }
        });
        setStorage({ sites }).then(() => customSearchPreview());
      });
    } else {
      rows.forEach((row) => {
        const modeCell = row.cells[7];
        modeCell?.querySelector("select")?.remove();
        const modeLabel = modeCell?.querySelector("span");
        if (modeLabel) modeLabel.hidden = false;
        for (let i = 3; i <= 6; i++) {
          const cell = row.cells[i];
          if (!cell) continue;
          const input = cell.querySelector<HTMLInputElement>("input");
          if (input) cell.textContent = input.value;
        }
      });
    }
  }
}

function toggleVisibleState(isVisible: boolean, isDeleteChecked: boolean): void {
  document.querySelectorAll<HTMLElement>(".action-list-td").forEach((el) => {
    el.classList.toggle("d-none", !isVisible && !isDeleteChecked);
    el.querySelector<HTMLElement>(".visible-list-btn")?.classList.toggle("d-none", !isVisible);
  });
}

function toggleDeleteVisibility(isChecked: boolean, isVisibleChecked: boolean): void {
  document.querySelectorAll<HTMLElement>(".action-list-td").forEach((el) => {
    el.classList.toggle("d-none", !isChecked && !isVisibleChecked);
    el.querySelector<HTMLElement>(".delete-list-btn")?.classList.toggle("d-none", !isChecked);
  });
}

function showAlertInfo(checked: boolean, message: string): void {
  const alertInfo = qs<HTMLElement>("alert-info");
  alertInfo?.classList.toggle("d-none", !checked);
  const alertText = qs<HTMLElement>("alert-info-text");
  if (alertText) alertText.textContent = message;
}

export async function setupSettingsTab(): Promise<void> {
  const data = await getSettings();

  const iconWrap = qs<HTMLInputElement>("icon-wrap");
  const iconNumRange = qs<HTMLInputElement>("icon-num-range");
  const iconNumText = qs<HTMLElement>("icon-num-text");
  const searchMode = qs<HTMLSelectElement>("search-mode");
  const selectPosition = qs<HTMLSelectElement>("select-position");
  const selectTextDistance = qs<HTMLInputElement>("select-text-distance");
  const selectTextDistanceLabel = qs<HTMLElement>("select-text-distance-label");

  if (iconWrap) iconWrap.checked = Boolean(data.isIconWrap);
  if (iconNumRange) {
    const n = Number(data.iconNum);
    iconNumRange.value = String(n);
    if (iconNumText) iconNumText.textContent = String(n);
  }
  if (searchMode) searchMode.value = String(data.searchMode);
  if (selectPosition) selectPosition.value = String(data.selectPosition);
  if (selectTextDistance) {
    const d = Number(data.textDistance);
    selectTextDistance.value = String(d);
    if (selectTextDistanceLabel) selectTextDistanceLabel.textContent = String(d);
    const distWrapper = qs<HTMLElement>("search-box-distance");
    if (distWrapper) distWrapper.classList.toggle("d-none", selectPosition?.value !== "default");
  }

  iconWrap?.addEventListener("change", (e) => {
    const v = (e.target as HTMLInputElement).checked;
    setStorage({ isIconWrap: v });
    customSearchPreview();
  });

  iconNumRange?.addEventListener("input", (e) => {
    const v = Number((e.target as HTMLInputElement).value || 8);
    if (iconNumText) iconNumText.textContent = String(v);
    setStorage({ iconNum: v });
    customSearchPreview();
  });

  searchMode?.addEventListener("change", (e) => {
    setStorage({ searchMode: (e.target as HTMLSelectElement).value });
  });

  selectPosition?.addEventListener("change", (e) => {
    const val = (e.target as HTMLSelectElement).value;
    setStorage({ selectPosition: val });
    const distWrapper = qs<HTMLElement>("search-box-distance");
    if (distWrapper) distWrapper.classList.toggle("d-none", val !== "default");
  });

  selectTextDistance?.addEventListener("input", (e) => {
    const v = Number((e.target as HTMLInputElement).value || 0);
    if (selectTextDistanceLabel) selectTextDistanceLabel.textContent = String(v);
    setStorage({ textDistance: v });
  });

  const changeThemeIcon = qs<HTMLElement>("change-theme-icon");
  changeThemeIcon?.addEventListener("click", async () => {
    const d = await getStorage<{ theme?: string }>("theme");
    const newTheme = d.theme === "light" ? "dark" : "light";
    await setStorage({ theme: newTheme });
    await customSearchPreview();
  });

  document.addEventListener("click", async (event) => {
    if ((event.target as HTMLElement).closest("#expand-button")) {
      const d = await getStorage<{ isExpanded?: boolean }>("isExpanded");
      await setStorage({ isExpanded: !d.isExpanded });
      await customSearchPreview();
    }
  });

  const sortableButton = qs<HTMLInputElement>("sortable-btn-outlined");
  const editButton = qs<HTMLInputElement>("edit-btn-outlined");
  const visibleButton = qs<HTMLInputElement>("visible-btn-outlined");
  const deleteButton = qs<HTMLInputElement>("delete-btn-outlined");

  sortableButton?.addEventListener("change", (e) => {
    const isChecked = (e.target as HTMLInputElement).checked;
    showAlertInfo(
      isChecked,
      "並び替え: ドラッグで登録サイトリストの順番を入れ替えると，「検索先ボックス」の表示順序も同期して更新されます．",
    );
    toggleSortableState(isChecked);
    if (isChecked) {
      if (editButton) {
        editButton.checked = false;
        toggleEditMode(false, false);
      }
      if (visibleButton) {
        visibleButton.checked = false;
        toggleVisibleState(false, false);
      }
      if (deleteButton) {
        deleteButton.checked = false;
        toggleDeleteVisibility(false, false);
      }
    }
  });

  editButton?.addEventListener("change", (e) => {
    const isChecked = (e.target as HTMLInputElement).checked;
    showAlertInfo(
      isChecked,
      "編集: 各項目を編集し，再度「編集」ボタンを押すと変更が保存されます．",
    );
    toggleEditMode(isChecked, true);
    if (isChecked) {
      if (sortableButton) {
        sortableButton.checked = false;
        toggleSortableState(false);
      }
      if (visibleButton) {
        visibleButton.checked = false;
        toggleVisibleState(false, deleteButton?.checked ?? false);
      }
      if (deleteButton) {
        deleteButton.checked = false;
        toggleDeleteVisibility(false, visibleButton?.checked ?? false);
      }
    }
  });

  visibleButton?.addEventListener("change", (e) => {
    const isChecked = (e.target as HTMLInputElement).checked;
    showAlertInfo(isChecked, "表示: 表示/非表示を切り替えます.");
    toggleVisibleState(isChecked, deleteButton?.checked ?? false);
    if (isChecked) {
      if (editButton) {
        editButton.checked = false;
        toggleEditMode(false, false);
      }
      if (sortableButton) {
        sortableButton.checked = false;
        toggleSortableState(false);
      }
      if (deleteButton) {
        deleteButton.checked = false;
        toggleDeleteVisibility(false, isChecked);
      }
    }
  });

  deleteButton?.addEventListener("change", (e) => {
    const isChecked = (e.target as HTMLInputElement).checked;
    showAlertInfo(
      isChecked,
      "削除: ゴミ箱アイコンをクリックすると，そのサイトがリストから削除されます．",
    );
    toggleDeleteVisibility(isChecked, visibleButton?.checked ?? false);
    if (isChecked) {
      if (editButton) {
        editButton.checked = false;
        toggleEditMode(false, false);
      }
      if (sortableButton) {
        sortableButton.checked = false;
        toggleSortableState(false);
      }
      if (visibleButton) {
        visibleButton.checked = false;
        toggleVisibleState(false, isChecked);
      }
    }
  });

  const siteQueryListTable = qs<HTMLElement>("site-query-list");
  siteQueryListTable?.addEventListener("click", async (e) => {
    const visibleBtn = (e.target as HTMLElement).closest<HTMLElement>(".visible-list-btn");
    if (visibleBtn) {
      const index = Number.parseInt(visibleBtn.dataset.index ?? "0", 10);
      const d = await getStorage<{ sites?: Site[] }>("sites");
      const sites = d.sites ?? DEFAULT_SITES;
      if (sites[index]) {
        sites[index].isVisible = !(sites[index].isVisible !== false);
        await setStorage({ sites });
        await customSearchPreview();
      }
    }
  });

  const siteQueryListBody = qs<HTMLTableSectionElement>("site-query-list-body");
  siteQueryListBody?.addEventListener("click", async (e) => {
    if ((e.target as HTMLElement).closest(".delete-list-btn")) {
      const buttons = siteQueryListBody.querySelectorAll(".delete-list-btn");
      const deleteIndex = Array.from(buttons).indexOf(
        (e.target as HTMLElement).closest(".delete-list-btn") as Element,
      );
      const d = await getStorage<{ sites?: Site[] }>("sites");
      const sites = d.sites ?? DEFAULT_SITES;
      const updatedSites = sites.filter((_, i) => i !== deleteIndex);
      await setStorage({ sites: updatedSites });
      await customSearchPreview();
    }
  });

  setupUrlRegistrationForm();

  const clearButton = qs<HTMLButtonElement>("btn-close");
  const searchUrlInput = qs<HTMLInputElement>("searchUrl");
  clearButton?.addEventListener("click", () => {
    if (searchUrlInput) searchUrlInput.value = "";
  });

  await customSearchPreview();
}

function setupUrlRegistrationForm(): void {
  const searchUrl = qs<HTMLInputElement>("searchUrl");
  const modeSelect = qs<HTMLSelectElement>("register-search-mode");
  if (modeSelect) setSiteModeOptions(modeSelect);

  const useCurrentUrlButton = qs<HTMLButtonElement>("use-current-url");
  useCurrentUrlButton?.addEventListener("click", async () => {
    if (!searchUrl) return;
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.url) throw new Error("現在のタブのURLを取得できませんでした");
      searchUrl.value = tab.url;
      searchUrl.focus();
    } catch (error) {
      logError("現在のタブのURLを入力できませんでした", "popup", error);
    }
  });

  const urlForm = qs<HTMLFormElement>("urlForm");
  urlForm?.addEventListener("submit", async (e) => {
    e.preventDefault();

    const resultSection = qs<HTMLElement>("resultSection");
    const registerButton = qs<HTMLButtonElement>("registerButton");
    const searchType = qs<HTMLElement>("searchType");
    const paramSection = qs<HTMLElement>("paramSection");
    const paramSelect = qs<HTMLSelectElement>("paramSelect");
    const keepQueryParams = qs<HTMLInputElement>("keep-query-params");
    const templateSection = qs<HTMLElement>("templateSection");
    const selectLabel = qs<HTMLElement>("select-label");
    const overwriteSection = qs<HTMLElement>("overwrite-confirm-section");
    const overwriteCheckbox = qs<HTMLInputElement>("overwrite-confirm-checkbox");

    if (
      !searchUrl ||
      !modeSelect ||
      !resultSection ||
      !registerButton ||
      !searchType ||
      !paramSection ||
      !paramSelect ||
      !keepQueryParams ||
      !templateSection ||
      !selectLabel ||
      !overwriteSection ||
      !overwriteCheckbox
    )
      return;

    overwriteSection.classList.add("d-none");
    overwriteCheckbox.checked = false;
    modeSelect.value = "";
    keepQueryParams.checked = false;
    paramSelect.innerHTML = "";
    templateSection.classList.add("d-none");

    let url: URL;
    try {
      url = new URL(searchUrl.value);
    } catch {
      return;
    }

    const d = await getStorage<{ sites?: Site[] }>("sites");
    const sites = d.sites ?? DEFAULT_SITES;
    const name = url.hostname;
    const siteIndex = sites.map((site) => site.name).lastIndexOf(name);
    let modeEdited = false;
    modeSelect.onchange = () => {
      modeEdited = true;
    };
    overwriteCheckbox.onchange = () => {
      if (!modeEdited)
        modeSelect.value = overwriteCheckbox.checked ? (sites[siteIndex]?.searchMode ?? "") : "";
    };
    if (siteIndex !== -1) {
      const overwriteConfirmLabel = qs<HTMLElement>("overwrite-confirm-label");
      if (overwriteConfirmLabel) {
        overwriteConfirmLabel.textContent = `${name} は既に存在します．上書き保存する場合はチェックを入れてください．最新に追加された同名サイト（登録サイトリストの下の方）が上書き対象となります．`;
      }
      overwriteSection.classList.remove("d-none");
    }

    const queryParts = url.search.slice(1).split("&").filter(Boolean);
    keepQueryParams.parentElement?.classList.toggle("d-none", queryParts.length < 2);
    if (queryParts.length > 0) {
      searchType.textContent = "クエリパラメータ検索";
      selectLabel.textContent = "検索に使用するパラメータを選択してください:";
      for (const [key, value] of url.searchParams) {
        const option = document.createElement("option");
        option.textContent = `${key}=${value}`;
        paramSelect.appendChild(option);
      }
      paramSection.classList.remove("d-none");
    } else if (url.hash) {
      searchType.textContent = "フラグメント型検索";
      selectLabel.textContent = "検索したキーワードを選択してください:";
      const hashParts = url.hash.split("/").filter((part) => part !== "");
      if (hashParts.length > 0) {
        hashParts.forEach((part, index) => {
          const option = document.createElement("option");
          option.value = index === 0 ? `#${part}` : part;
          option.textContent = decodeURIComponent(part);
          paramSelect.appendChild(option);
        });
        paramSection.classList.remove("d-none");
      }
    } else {
      searchType.textContent = "パス型検索";
      selectLabel.textContent = "検索したキーワードを選択してください:";
      const pathParts = url.pathname.split("/").filter((part) => part !== "");
      if (pathParts.length > 0) {
        pathParts.forEach((part) => {
          const decoded = decodeURIComponent(part);
          const option = document.createElement("option");
          option.value = part;
          option.textContent = decoded;
          paramSelect.appendChild(option);
        });
        paramSection.classList.remove("d-none");
      }
    }

    resultSection.classList.remove("d-none");
    registerButton.classList.remove("d-none");

    const newRegisterButton = registerButton.cloneNode(true) as HTMLButtonElement;
    registerButton.parentNode?.replaceChild(newRegisterButton, registerButton);

    newRegisterButton.addEventListener("click", async () => {
      const searchTypeText = searchType.textContent ?? "";
      const searchMode = modeSelect.value as SearchMode | "";
      let searchQuery: string;
      let urlSuffix = "";

      if (searchTypeText === "クエリパラメータ検索") {
        const selectedIndex = paramSelect.selectedIndex;
        if (selectedIndex < 0) return;
        const selectedParam = queryParts[selectedIndex].split("=", 1)[0];
        if (keepQueryParams.checked) {
          const otherParams = queryParts.filter((_, index) => index !== selectedIndex);
          if (otherParams.length > 0) urlSuffix = `&${otherParams.join("&")}`;
        }
        searchQuery = `${url.pathname}?${selectedParam}=`;
        const template = `${url.origin}${searchQuery}{query}${urlSuffix}`;
        const searchTemplate = qs<HTMLElement>("searchTemplate");
        if (searchTemplate) searchTemplate.textContent = template;
      } else if (searchTypeText === "フラグメント型検索") {
        const selectedKeyword = paramSelect.value;
        const basePath = url.hash.split(selectedKeyword)[0];
        const template = `${url.origin}/${basePath}{keyword}`;
        searchQuery = `/${basePath}`;
        const searchTemplate = qs<HTMLElement>("searchTemplate");
        if (searchTemplate) searchTemplate.textContent = template;
      } else {
        const selectedKeyword = paramSelect.value;
        const basePath = url.pathname.split(selectedKeyword)[0];
        const template = `${url.origin}${basePath}{keyword}`;
        searchQuery = basePath;
        const searchTemplate = qs<HTMLElement>("searchTemplate");
        if (searchTemplate) searchTemplate.textContent = template;
      }

      templateSection.classList.remove("d-none");

      const d2 = await getStorage<{ sites?: Site[] }>("sites");
      const currentSites = d2.sites ?? DEFAULT_SITES;

      const lastSiteIndex = currentSites.map((site) => site.name).lastIndexOf(name);

      const site: Site = { name, url: url.origin, searchQuery };
      if (urlSuffix) site.urlSuffix = urlSuffix;
      if (searchMode) site.searchMode = searchMode;
      if (lastSiteIndex !== -1 && overwriteCheckbox.checked) {
        currentSites[lastSiteIndex] = site;
      } else {
        currentSites.push(site);
      }

      await setStorage({ sites: currentSites });
      await customSearchPreview();
      newRegisterButton.classList.add("d-none");
    });
  });
}

export default setupSettingsTab;
