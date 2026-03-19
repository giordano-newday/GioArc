# MyArc Rework Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Rework MyArc Chrome extension to prioritise auto-archiving (just close tabs, no recently-closed), make tabs the dominant sidebar section, add a unified command bar (Ctrl+Shift+T), move settings into the sidebar footer, and auto-open the sidebar on Chrome launch.

**Architecture:** Single Chrome extension using Manifest V3. Side panel for always-visible sidebar. Service worker for tab tracking and auto-close alarms. Command bar is an overlay inside the side panel triggered by keyboard shortcut. No popup — settings move into sidebar footer.

**Tech Stack:** Chrome Extensions Manifest V3, chrome.sidePanel API, chrome.bookmarks API, chrome.tabs API, chrome.alarms API, chrome.storage API, vanilla JS/CSS/HTML.

---

### Task 1: Simplify service-worker.js — Remove recently-closed tracking

**Files:**
- Modify: `service-worker.js`

**Step 1: Remove all recently-closed logic from service-worker.js**

Remove the `MAX_RECENTLY_CLOSED` constant, the `recentlyClosed` initialisation in `onInstalled`, the saving-to-recently-closed block inside `closeIdleTabs()`, and the `getRecentlyClosed` message handler. The `closeIdleTabs` function should just close tabs directly without saving them anywhere.

Updated `closeIdleTabs`:
```javascript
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
```

Also remove the `MAX_RECENTLY_CLOSED` constant and the `getRecentlyClosed` message handler.

**Step 2: Auto-open sidebar on Chrome launch**

Change the `setPanelBehavior` call to open on action click:
```javascript
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
```

And add auto-open in `onStartup`:
```javascript
chrome.runtime.onStartup.addListener(async () => {
  await snapshotAllTabs();
  chrome.alarms.create(ALARM_NAME, { periodInMinutes: CHECK_INTERVAL_MINUTES });
  await updateBadge();
  // Auto-open side panel in the focused window
  try {
    const [window] = await chrome.windows.getAll({ windowTypes: ['normal'] });
    if (window) chrome.sidePanel.open({ windowId: window.id });
  } catch {}
});
```

**Step 3: Verify extension loads without errors**

Load the unpacked extension in chrome://extensions/ and check for console errors in the service worker.

---

### Task 2: Rework sidepanel.html — Tabs dominant, no recently-closed, add command bar overlay and settings footer

**Files:**
- Modify: `sidepanel/sidepanel.html`

**Step 1: Replace the entire HTML with the new layout**

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>MyArc</title>
  <link rel="stylesheet" href="sidepanel.css" />
</head>
<body>
  <!-- Command Bar Overlay -->
  <div id="command-bar-overlay" class="command-bar-overlay hidden">
    <div class="command-bar">
      <input type="text" id="command-input" placeholder="Search tabs, bookmarks, or the web…" autocomplete="off" spellcheck="false" />
      <div id="command-results" class="command-results"></div>
    </div>
  </div>

  <!-- Sidebar -->
  <div class="sidebar">
    <!-- Open Tabs (dominant section — always expanded) -->
    <section id="tabs-section" class="section">
      <h2 class="section-header">
        <span class="section-label">Open Tabs</span>
        <span id="tab-count" class="count-badge">0</span>
      </h2>
      <div class="section-body open" id="tabs-list"></div>
    </section>

    <!-- Bookmarks / Spaces -->
    <section id="bookmarks-section" class="section">
      <h2 class="section-header" data-section="bookmarks">
        <span class="caret open">▸</span>
        <span class="section-label">Spaces</span>
      </h2>
      <div class="section-body open" id="bookmarks-list"></div>
    </section>
  </div>

  <!-- Settings Footer -->
  <footer id="settings-footer" class="settings-footer">
    <div class="setting-row">
      <label class="toggle-label">
        <span>Auto-close after</span>
        <select id="idle-timeout">
          <option value="1">1h</option>
          <option value="4">4h</option>
          <option value="8">8h</option>
          <option value="12">12h</option>
          <option value="24" selected>24h</option>
          <option value="48">48h</option>
          <option value="72">72h</option>
        </select>
      </label>
      <label class="toggle-label">
        <input type="checkbox" id="auto-close-enabled" checked />
        <span class="toggle-switch"></span>
      </label>
    </div>
    <div class="shortcut-hint">⌘⇧T to search</div>
  </footer>

  <!-- Context menu -->
  <div id="context-menu" class="context-menu hidden">
    <button id="ctx-pin">📌 Pin (prevent auto-close)</button>
    <button id="ctx-close">✕ Close tab</button>
  </div>

  <script src="sidepanel.js"></script>
</body>
</html>
```

Key changes: removed search bar (replaced by command bar overlay), removed Recently Closed section, Open Tabs section is always expanded and non-collapsible, added command bar overlay, added settings footer with auto-close toggle and timeout dropdown, added keyboard shortcut hint.

---

### Task 3: Rework sidepanel.css — New layout styles, command bar, settings footer

**Files:**
- Modify: `sidepanel/sidepanel.css`

**Step 1: Replace the CSS with updated styles**

Key additions to the existing CSS:
- `.command-bar-overlay` — full-screen dark overlay with centered search bar
- `.command-bar` — floating search container with results dropdown
- `.command-results` — list of search results with type indicators (tab/bookmark/web)
- `.command-result-item` — individual result with favicon, title, type badge
- `.settings-footer` — sticky bottom bar with auto-close controls
- `.count-badge` — tab count next to "Open Tabs" header
- `.shortcut-hint` — muted text showing keyboard shortcut
- `.idle-indicator` — subtle opacity reduction for idle tabs
- Remove `.closed-item`, `.closed-time` styles (recently closed removed)
- The sidebar should use `display: flex; flex-direction: column` with the main content scrollable and footer fixed at bottom
- Body layout: `display: flex; flex-direction: column; height: 100vh`
- `.sidebar` gets `flex: 1; overflow-y: auto`
- `.settings-footer` gets `flex-shrink: 0; border-top: 1px solid var(--border)`

---

### Task 4: Rework sidepanel.js — Command bar, tabs-first, settings in footer, no recently-closed

**Files:**
- Modify: `sidepanel/sidepanel.js`

**Step 1: Replace sidepanel.js with new implementation**

Key changes:
1. **Remove** `renderRecentlyClosed()` and all references to it
2. **Remove** the old search input logic
3. **Add** command bar logic:
   - `Ctrl+Shift+T` (or `Cmd+Shift+T` on Mac) toggles the command bar overlay
   - Typing filters across: open tabs (prefix with 🔵), bookmarks (prefix with ⭐), then "Search Google" fallback
   - Arrow keys navigate results, Enter selects, Escape closes
   - Clicking a tab result switches to it, clicking a bookmark opens it, clicking search opens Google
4. **Tabs section** is always expanded (no collapse toggle on it)
5. **Bookmarks** top-level folders auto-expanded, sub-folders collapsed
6. **Settings footer** wired: toggle and dropdown save to `chrome.storage.local`
7. **Idle indicator**: tabs idle > 50% of threshold get `idle-indicator` class (subtle visual)

Command bar search logic:
```javascript
function searchAll(query) {
  const results = [];
  const q = query.toLowerCase();

  // 1. Open tabs
  for (const tab of allTabs) {
    if ((tab.title || '').toLowerCase().includes(q) || (tab.url || '').toLowerCase().includes(q)) {
      results.push({ type: 'tab', title: tab.title, url: tab.url, tabId: tab.id, favIconUrl: tab.favIconUrl });
    }
  }

  // 2. Bookmarks (flat search from cached tree)
  for (const bm of allBookmarksFlat) {
    if ((bm.title || '').toLowerCase().includes(q) || (bm.url || '').toLowerCase().includes(q)) {
      results.push({ type: 'bookmark', title: bm.title, url: bm.url });
    }
  }

  // 3. Web search fallback
  results.push({ type: 'search', title: `Search Google for "${query}"`, url: `https://www.google.com/search?q=${encodeURIComponent(query)}` });

  return results;
}
```

**Step 2: Wire settings footer**

```javascript
// Load settings and apply to footer controls
async function loadSettings() {
  const { settings = { enabled: true, idleTimeoutHours: 24 } } = await chrome.storage.local.get('settings');
  document.getElementById('auto-close-enabled').checked = settings.enabled;
  document.getElementById('idle-timeout').value = settings.idleTimeoutHours;
}

// Save on change
document.getElementById('auto-close-enabled').addEventListener('change', saveSettings);
document.getElementById('idle-timeout').addEventListener('change', saveSettings);

async function saveSettings() {
  const settings = {
    enabled: document.getElementById('auto-close-enabled').checked,
    idleTimeoutHours: parseInt(document.getElementById('idle-timeout').value, 10),
  };
  await chrome.storage.local.set({ settings });
}
```

**Step 3: Auto-expand top-level bookmark folders**

In `renderBookmarks()`, after rendering, auto-expand the first level:
```javascript
// Auto-expand top-level folders
bookmarksList.querySelectorAll(':scope > .folder > .folder-children').forEach(el => {
  el.classList.add('open');
  el.previousElementSibling?.querySelector('.caret')?.classList.add('open');
});
```

---

### Task 5: Update manifest.json — Remove popup, add commands

**Files:**
- Modify: `manifest.json`

**Step 1: Update manifest**

Remove the `default_popup` from action (since clicking icon now opens sidebar). Add keyboard shortcut command:

```json
{
  "manifest_version": 3,
  "name": "MyArc",
  "version": "2.0.0",
  "description": "Arc-style tab management: auto-close idle tabs and bookmark sidebar for Chrome",
  "permissions": ["bookmarks", "tabs", "sidePanel", "storage", "alarms", "favicon"],
  "background": {
    "service_worker": "service-worker.js"
  },
  "side_panel": {
    "default_path": "sidepanel/sidepanel.html"
  },
  "action": {
    "default_icon": {
      "16": "icons/icon16.png",
      "48": "icons/icon48.png",
      "128": "icons/icon128.png"
    },
    "default_title": "MyArc — Open sidebar"
  },
  "icons": {
    "16": "icons/icon16.png",
    "48": "icons/icon48.png",
    "128": "icons/icon128.png"
  }
}
```

Note: The Ctrl+Shift+T shortcut is handled inside sidepanel.js via `document.addEventListener('keydown')` rather than `chrome.commands`, because chrome.commands can't override Chrome's built-in Ctrl+Shift+T (reopen closed tab). The shortcut only works when the side panel has focus.

---

### Task 6: Delete popup files — No longer needed

**Files:**
- Delete: `popup/popup.html`
- Delete: `popup/popup.js`
- Delete: `popup/popup.css`

Settings are now in the sidebar footer. The popup is no longer used.

---

### Task 7: Verify and test

**Step 1: Load extension in Chrome**
- Open chrome://extensions/
- Enable Developer Mode
- Click "Load unpacked" → select /Users/n45085/Developer/NDC/MyArc/
- Check for errors in the service worker console

**Step 2: Functional checks**
- Clicking extension icon opens the sidebar
- Open Tabs section shows all tabs grouped by domain
- Bookmarks section shows folders with top-level expanded
- Ctrl+Shift+T (when sidebar focused) opens command bar
- Typing in command bar filters tabs and bookmarks
- Selecting a tab result switches to it
- Selecting a bookmark opens it
- Selecting "Search Google" opens a new tab with Google search
- Settings footer toggle and dropdown persist across sidebar reloads
- Pinned tabs show pin indicator and are excluded from auto-close

---
