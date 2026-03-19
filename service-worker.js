/**
 * GioArc Service Worker
 * Handles tab tracking, auto-close logic, badge updates, and alarms.
 */

const ALARM_NAME = 'checkIdleTabs';
const CHECK_INTERVAL_MINUTES = 15;
const DEFAULT_SETTINGS = { enabled: true, idleTimeoutHours: 24 };

const DEFAULT_PINNED = [
  { title: "Perfecto", url: "https://newday.app.perfectomobile.com/" },
  { title: "Gio - Tris Bates", url: "https://newdaycards.atlassian.net/wiki/spaces/~712020799edfd486bd416eb33e14a906706f23/pages/3573875618/Gio" },
  { title: "FlexPay Login", url: "https://portal-a06.stg-newdaytechnology.net/personal/login" },
  { title: "Optimizely Flags", url: "https://app.optimizely.com/v2/projects/19942922704/flags/manage/prod_maintenance/rules/production/edit/all_brands_maintenance_screen" },
  { title: "Roadmap", url: "https://newdaycards.atlassian.net/jira/polaris/projects/PRMOB/ideas/view/7855096" },
  { title: "Lawrence QA", url: "https://newdaycards.atlassian.net/wiki/spaces/QA/pages/3344794080/Lawrence+Test+account" },
  { title: "QA Scenarios", url: "https://newdaycards.atlassian.net/wiki/spaces/QA/pages/4871258137/Servicing+QA+Update" },
  { title: "Developer Portal", url: "https://internal-docs.dev-newdaytechnology.net/" },
  { title: "Pkl Docs", url: "https://pkl-lang.org/spring/current/installation.html" },
  { title: "PagerDuty", url: "https://newdaydigital.pagerduty.com/incidents" },
  { title: "Demo Gods", url: "https://demogoats.com/" },
  { title: "Aurora Map", url: "https://lucid.app/lucidspark/4c257e64-c0f2-4762-9a3c-99b67a751bc6/edit?page=0_0#" },
  { title: "Incident Guide", url: "https://newdaycards.atlassian.net/wiki/spaces/SRE/pages/4940202120/The+Incident+Workflow+Guide" },
  { title: "GENESiS", url: "https://apsvcndcs1qadbsvc0101.azurewebsites.net/home" },
  { title: "PagerDuty Schedule", url: "https://newdaydigital.pagerduty.com/schedules#PV5L8OM" },
  { title: "Azure Dashboard", url: "https://app.powerbi.com/groups/me/reports/668e745f-4e7c-4457-9284-a29d2798222b/579bcd81ad2040957b80" },
  { title: "UAT Accounts", url: "https://newdaycards.atlassian.net/wiki/spaces/DD/pages/3356786826/Yoda+Vader+UAT+Test+Accounts" },
  { title: "BigQuery", url: "https://console.cloud.google.com/bigquery?project=mobile-hub-monitoring&ws=!1m0" },
  { title: "BigQuery Scheduled", url: "https://console.cloud.google.com/bigquery/scheduled-queries/locations/europe-west2/configs/68c73376-0000-2fb8-b1c8-5c337bc5579b/runs?project=mobile-hub-monitoring" },
  { title: "Snowflake", url: "https://app.snowflake.com/newtech/ndcuatpii/#/homepage" },
  { title: "BrowserStack", url: "https://automate.browserstack.com/dashboard/v2/builds/58bc1c7b98c24db06f2ca711541514455324130d" },
  { title: "Mobile Vision", url: "https://lucid.app/lucidspark/6086094a-6a92-40ad-ab2f-dfe92da74651/edit?page=0_0#" },
  { title: "Mobile.BFF.Api", url: "https://octopus.newday.co.uk/app#/Spaces-2/projects/mobile-bff-api/deployments" },
  { title: "Apple Certs", url: "https://developer.apple.com/account/resources/identifiers/list" },
  { title: "Mobile Power BI", url: "https://app.powerbi.com/groups/me/dashboards/1fffb3e2-9373-4beb-abdc-a12a79a803a8" },
  { title: "Swagger Editor", url: "https://editor.swagger.io/" },
  { title: "Pkl Discussions", url: "https://github.com/apple/pkl/discussions/categories/q-a" },
  { title: "Technical Debt", url: "https://www.scrum.org/resources/blog/managing-technical-debt" },
  { title: "QA Test Data", url: "https://apsvcndcs1eqaap0101.azurewebsites.net/" },
  { title: "Report Network Issue", url: "https://forms.office.com/Pages/ResponsePage.aspx?id=tagVKtFJvEm2PMfIyHvcV5UG1S8j9FJMrCNtxPrR8EtUMksyMUZBMEFBNUNQVjNaVlRFSDE0VkIxTiQlQCN0PWcu" },
  { title: "Copilot Course", url: "https://learn.microsoft.com/en-us/training/courses/gh-300t00" },
  { title: "Azure Certs Report", url: "https://newdaycards.atlassian.net/wiki/spaces/PLAT/pages/4746838059/Azure+Certificates+Secrets+Report" },
  { title: "Android Settings", url: "https://developer.android.com/reference/android/provider/Settings.Secure" },
  { title: "Play Console", url: "https://play.google.com/console/u/0/developers/4695516994852364630/app-list" },
  { title: "Optimizely Exp", url: "https://app.optimizely.com/v2/projects/19942922704/experiments" },
  { title: "App Reviews", url: "https://app.appbot.co/reviews?app=1978884" },
  { title: "CodeLlama", url: "https://huggingface.co/codellama/CodeLlama-7b-hf" },
];

// ---------------------------------------------------------------------------
// Initialisation
// ---------------------------------------------------------------------------

chrome.runtime.onInstalled.addListener(async (details) => {
  // Seed default settings if not already stored
  const { settings } = await chrome.storage.local.get('settings');
  if (!settings) {
    await chrome.storage.local.set({ settings: DEFAULT_SETTINGS });
  }

  // Only seed default pinned bookmarks on first install — never overwrite user changes
  if (details.reason === 'install') {
    const { pinnedBookmarks } = await chrome.storage.local.get('pinnedBookmarks');
    if (!pinnedBookmarks || pinnedBookmarks.length === 0) {
      await chrome.storage.local.set({ pinnedBookmarks: DEFAULT_PINNED });
    }
  }

  // Snapshot all currently open tabs so we track them from the start
  await snapshotAllTabs();

  // Create the periodic alarm
  chrome.alarms.create(ALARM_NAME, { periodInMinutes: CHECK_INTERVAL_MINUTES });

  // Update badge
  await updateBadge();
});

// Also re-initialise when the service worker wakes up
chrome.runtime.onStartup.addListener(async () => {
  await snapshotAllTabs();
  chrome.alarms.create(ALARM_NAME, { periodInMinutes: CHECK_INTERVAL_MINUTES });
  await updateBadge();

  // Auto-open sidebar on Chrome launch
  try {
    const [window] = await chrome.windows.getAll({ windowTypes: ['normal'] });
    if (window) chrome.sidePanel.open({ windowId: window.id });
  } catch {}
});

// Open the side panel when clicking the extension icon (action)
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});

// ---------------------------------------------------------------------------
// Tab activity tracking
// ---------------------------------------------------------------------------

/** Record current timestamp for a tab. */
async function touchTab(tabId) {
  try {
    const tab = await chrome.tabs.get(tabId);
    const { tabActivity = {} } = await chrome.storage.local.get('tabActivity');
    tabActivity[tabId] = {
      url: tab.url || '',
      title: tab.title || '',
      lastAccessed: Date.now(),
      pinned: tab.pinned || false,
    };
    await chrome.storage.local.set({ tabActivity });
  } catch {
    // Tab may have been closed between event and handler
  }
}

/** Snapshot every open tab (used on install / startup). */
async function snapshotAllTabs() {
  const tabs = await chrome.tabs.query({});
  const tabActivity = {};
  const now = Date.now();
  for (const tab of tabs) {
    tabActivity[tab.id] = {
      url: tab.url || '',
      title: tab.title || '',
      lastAccessed: now,
      pinned: tab.pinned || false,
    };
  }
  await chrome.storage.local.set({ tabActivity });
}

// Track activation
chrome.tabs.onActivated.addListener(({ tabId }) => {
  touchTab(tabId);
  updateBadge();
});

// Track updates (URL change, title change, pin state)
chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.url || changeInfo.title || changeInfo.pinned !== undefined) {
    touchTab(tabId);
  }
  if (changeInfo.pinned !== undefined) {
    updatePinState(tabId, changeInfo.pinned);
  }
  updateBadge();
});

// Clean up when tab is closed
chrome.tabs.onRemoved.addListener(async (tabId) => {
  const { tabActivity = {} } = await chrome.storage.local.get('tabActivity');
  delete tabActivity[tabId];
  await chrome.storage.local.set({ tabActivity });
  await updateBadge();
});

// New tab created
chrome.tabs.onCreated.addListener((tab) => {
  touchTab(tab.id);
  updateBadge();
});

/** Update the pinned flag in storage when Chrome pin state changes. */
async function updatePinState(tabId, pinned) {
  const { tabActivity = {} } = await chrome.storage.local.get('tabActivity');
  if (tabActivity[tabId]) {
    tabActivity[tabId].pinned = pinned;
    await chrome.storage.local.set({ tabActivity });
  }
}

// ---------------------------------------------------------------------------
// Badge
// ---------------------------------------------------------------------------

async function updateBadge() {
  try {
    const tabs = await chrome.tabs.query({});
    const count = tabs.length;
    chrome.action.setBadgeText({ text: count > 0 ? String(count) : '' });
    chrome.action.setBadgeBackgroundColor({ color: '#7B61FF' });
  } catch {
    // Ignore badge errors
  }
}

// ---------------------------------------------------------------------------
// Auto-close idle tabs
// ---------------------------------------------------------------------------

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== ALARM_NAME) return;
  await closeIdleTabs();
  await updateBadge();
});

/**
 * Close tabs that have been idle longer than the configured threshold.
 * Never closes: pinned tabs, audible tabs, the currently active tab.
 */
async function closeIdleTabs() {
  const { settings = DEFAULT_SETTINGS } = await chrome.storage.local.get('settings');
  if (!settings.enabled) return;
  const thresholdMs = settings.idleTimeoutHours * 60 * 60 * 1000;
  const now = Date.now();
  const { tabActivity = {} } = await chrome.storage.local.get('tabActivity');
  const tabs = await chrome.tabs.query({});
  const activeTabs = new Set(tabs.filter(t => t.active).map(t => t.id));
  const toClose = [];
  for (const tab of tabs) {
    if (tab.pinned || tab.audible || activeTabs.has(tab.id)) continue;
    const activity = tabActivity[tab.id];
    if (activity && activity.pinned) continue;
    const lastAccessed = activity ? activity.lastAccessed : now;
    if (now - lastAccessed > thresholdMs) toClose.push(tab);
  }
  if (toClose.length === 0) return;
  const idsToClose = toClose.map(t => t.id);
  await chrome.tabs.remove(idsToClose);
  for (const id of idsToClose) delete tabActivity[id];
  await chrome.storage.local.set({ tabActivity });
}

// ---------------------------------------------------------------------------
// Message API (used by popup & sidepanel)
// ---------------------------------------------------------------------------

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === 'getIdleTabCount') {
    getIdleTabCount().then(sendResponse);
    return true; // async
  }
  if (message.type === 'closeIdleNow') {
    closeIdleTabs().then(() => updateBadge()).then(() => sendResponse({ ok: true }));
    return true;
  }
  if (message.type === 'togglePinTab') {
    togglePinTab(message.tabId).then(sendResponse);
    return true;
  }
  if (message.type === 'getPinnedBookmarks') {
    chrome.storage.local.get('pinnedBookmarks').then(({ pinnedBookmarks = [] }) => {
      sendResponse(pinnedBookmarks);
    });
    return true;
  }
  if (message.type === 'addPinnedBookmark') {
    addPinnedBookmark(message.bookmark).then(sendResponse);
    return true;
  }
  if (message.type === 'removePinnedBookmark') {
    removePinnedBookmark(message.url).then(sendResponse);
    return true;
  }
  if (message.type === 'updatePinnedBookmark') {
    updatePinnedBookmark(message.oldUrl, message.bookmark).then(sendResponse);
    return true;
  }
});

/** Count tabs that would be closed if we ran auto-close right now. */
async function getIdleTabCount() {
  const { settings = DEFAULT_SETTINGS } = await chrome.storage.local.get('settings');
  if (!settings.enabled) return 0;

  const thresholdMs = settings.idleTimeoutHours * 60 * 60 * 1000;
  const now = Date.now();
  const { tabActivity = {} } = await chrome.storage.local.get('tabActivity');
  const tabs = await chrome.tabs.query({});

  const activeTabs = new Set();
  for (const tab of tabs) {
    if (tab.active) activeTabs.add(tab.id);
  }

  let count = 0;
  for (const tab of tabs) {
    if (tab.pinned || tab.audible || activeTabs.has(tab.id)) continue;
    const activity = tabActivity[tab.id];
    if (activity && activity.pinned) continue;
    const lastAccessed = activity ? activity.lastAccessed : now;
    if (now - lastAccessed > thresholdMs) count++;
  }
  return count;
}

/** Toggle the extension-level pin for a tab. */
async function togglePinTab(tabId) {
  const { tabActivity = {} } = await chrome.storage.local.get('tabActivity');
  if (tabActivity[tabId]) {
    tabActivity[tabId].pinned = !tabActivity[tabId].pinned;
    await chrome.storage.local.set({ tabActivity });
    return { pinned: tabActivity[tabId].pinned };
  }
  return { pinned: false };
}

// ---------------------------------------------------------------------------
// Pinned bookmarks management
// ---------------------------------------------------------------------------

async function addPinnedBookmark(bookmark) {
  const { pinnedBookmarks = [] } = await chrome.storage.local.get('pinnedBookmarks');
  if (!pinnedBookmarks.some(b => b.url === bookmark.url)) {
    pinnedBookmarks.push(bookmark);
    await chrome.storage.local.set({ pinnedBookmarks });
  }
  return pinnedBookmarks;
}

async function removePinnedBookmark(url) {
  const { pinnedBookmarks = [] } = await chrome.storage.local.get('pinnedBookmarks');
  const filtered = pinnedBookmarks.filter(b => b.url !== url);
  await chrome.storage.local.set({ pinnedBookmarks: filtered });
  return filtered;
}

async function updatePinnedBookmark(oldUrl, newBookmark) {
  const { pinnedBookmarks = [] } = await chrome.storage.local.get('pinnedBookmarks');
  const idx = pinnedBookmarks.findIndex(b => b.url === oldUrl);
  if (idx !== -1) {
    pinnedBookmarks[idx] = { ...pinnedBookmarks[idx], ...newBookmark };
  }
  await chrome.storage.local.set({ pinnedBookmarks });
  return pinnedBookmarks;
}
