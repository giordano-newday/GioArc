/**
 * GioArc – Side Panel
 * Renders open tabs (grouped by domain), bookmarks as Arc-style "spaces",
 * a unified command bar overlay, and settings footer.
 */

// ---------------------------------------------------------------------------
// DOM references
// ---------------------------------------------------------------------------
const tabsList = document.getElementById('tabs-list');
const tabCountBadge = document.getElementById('tab-count');
const bookmarksList = document.getElementById('bookmarks-list');
const contextMenu = document.getElementById('context-menu');
const commandOverlay = document.getElementById('command-bar-overlay');
const commandInput = document.getElementById('command-input');
const commandResults = document.getElementById('command-results');
const shortcutHint = document.querySelector('.shortcut-hint');
const pinnedGrid = document.getElementById('pinned-grid');

// State
let allTabs = [];
let allBookmarksFlat = [];
let contextTabId = null;
let contextType = null; // 'tab', 'bookmark', or 'pinned'
let contextBookmark = null; // { title, url }
let editingBookmark = null; // { title, url, oldUrl } for edit modal
let selectedResultIndex = -1;

const EMOJI_ICONS = [
  '🌐', '📊', '📋', '🔧', '🛠️', '📱', '💻', '🔒',
  '🔑', '📦', '🚀', '⚡', '🎯', '📈', '🔍', '💬',
  '📝', '☁️', '🗄️', '🧪', '🐛', '📡', '🔔', '⚙️',
  '🏠', '📁', '🎨', '🧰', '📌', '⭐'
];

// ---------------------------------------------------------------------------
// Utility helpers (must be defined before first use in render functions)
// ---------------------------------------------------------------------------

function getFaviconUrl(url) {
  if (!url) return '';
  try {
    const u = new URL(url);
    return `chrome-extension://${chrome.runtime.id}/_favicon/?pageUrl=${encodeURIComponent(url)}&size=16`;
  } catch {
    return '';
  }
}

function createFaviconErrorHandler(url, titleForFallback) {
  return function() {
    try {
      const domain = new URL(url).hostname;
      if (!this.dataset.triedGoogle) {
        this.dataset.triedGoogle = 'true';
        this.src = `https://www.google.com/s2/favicons?domain=${domain}&sz=32`;
      } else {
        const title = titleForFallback || '?';
        const letter = title[0]?.toUpperCase() || '?';
        this.src = 'data:image/svg+xml,' + encodeURIComponent(
          `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" rx="6" fill="#7B8D7C"/><text x="12" y="17" text-anchor="middle" fill="white" font-size="13" font-weight="600">${letter}</text></svg>`
        );
      }
    } catch {
      this.src = 'data:image/svg+xml,' + encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" rx="6" fill="#7B8D7C"/><text x="12" y="17" text-anchor="middle" fill="white" font-size="13" font-weight="600">?</text></svg>`
      );
    }
  };
}

// ---------------------------------------------------------------------------
// Bootstrap
// ---------------------------------------------------------------------------

document.addEventListener('DOMContentLoaded', async () => {
  await Promise.all([renderPinnedBookmarks(), renderTabs(), renderBookmarks()]);
  setupBookmarksSectionToggle();
  setupCommandBar();
  setupContextMenu();
  setupEditModal();
  await loadSettings();
  wireSettingsFooter();
});

// Listen for tab changes to keep sidebar in sync
chrome.tabs.onUpdated.addListener(() => { renderTabs(); });
chrome.tabs.onRemoved.addListener(() => { renderTabs(); });
chrome.tabs.onActivated.addListener(() => { renderTabs(); });
chrome.tabs.onCreated.addListener(() => { renderTabs(); });

// Listen for bookmark changes
chrome.bookmarks.onCreated.addListener(() => renderBookmarks());
chrome.bookmarks.onRemoved.addListener(() => renderBookmarks());
chrome.bookmarks.onChanged.addListener(() => renderBookmarks());
chrome.bookmarks.onMoved.addListener(() => renderBookmarks());

// ---------------------------------------------------------------------------
// Section collapse / expand (bookmarks only — tabs always expanded)
// ---------------------------------------------------------------------------

function setupBookmarksSectionToggle() {
  const header = document.querySelector('#bookmarks-section .section-header');
  if (header) {
    header.addEventListener('click', () => {
      const body = header.nextElementSibling;
      const caret = header.querySelector('.caret');
      body.classList.toggle('open');
      if (caret) caret.classList.toggle('open');
    });
  }
}

// ---------------------------------------------------------------------------
// Command Bar
// ---------------------------------------------------------------------------

function setupCommandBar() {
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey && e.shiftKey && e.key === 'T') {
      e.preventDefault();
      toggleCommandBar();
      return;
    }

    if (!commandOverlay.classList.contains('hidden')) {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeCommandBar();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        navigateResults(1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        navigateResults(-1);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        selectResult();
      }
    }
  });

  commandInput.addEventListener('input', () => {
    const query = commandInput.value.trim();
    if (query.length === 0) {
      commandResults.innerHTML = '';
      selectedResultIndex = -1;
      return;
    }
    const results = searchAll(query);
    renderCommandResults(results);
  });

  // Close overlay when clicking the background (not the command bar itself)
  commandOverlay.addEventListener('click', (e) => {
    if (e.target === commandOverlay) closeCommandBar();
  });
}

function toggleCommandBar() {
  if (commandOverlay.classList.contains('hidden')) {
    openCommandBar();
  } else {
    closeCommandBar();
  }
}

function openCommandBar() {
  commandOverlay.classList.remove('hidden');
  commandInput.value = '';
  commandResults.innerHTML = '';
  selectedResultIndex = -1;
  commandInput.focus();
}

function closeCommandBar() {
  commandOverlay.classList.add('hidden');
  commandInput.value = '';
  commandResults.innerHTML = '';
  selectedResultIndex = -1;
}

function searchAll(query) {
  const results = [];
  const q = query.toLowerCase();

  // 1. Open tabs
  for (const tab of allTabs) {
    if ((tab.title || '').toLowerCase().includes(q) || (tab.url || '').toLowerCase().includes(q)) {
      results.push({ type: 'tab', title: tab.title, url: tab.url, tabId: tab.id, windowId: tab.windowId, favIconUrl: tab.favIconUrl });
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

function renderCommandResults(results) {
  commandResults.innerHTML = '';
  selectedResultIndex = -1;

  for (let i = 0; i < results.length; i++) {
    const r = results[i];
    const el = document.createElement('div');
    el.className = 'command-result-item';
    el.setAttribute('data-index', i);

    const favicon = document.createElement('img');
    favicon.className = 'result-favicon';
    if (r.type === 'search') {
      favicon.src = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" rx="3" fill="%2322C55E"/><text x="8" y="12" text-anchor="middle" fill="white" font-size="10">🔍</text></svg>';
    } else {
      favicon.src = r.favIconUrl || getFaviconUrl(r.url);
      favicon.onerror = createFaviconErrorHandler(r.url);
    }
    el.appendChild(favicon);

    const title = document.createElement('span');
    title.className = 'result-title';
    title.textContent = r.title || r.url;
    el.appendChild(title);

    const badge = document.createElement('span');
    badge.className = 'result-type type-' + r.type;
    badge.textContent = r.type === 'tab' ? 'Tab' : r.type === 'bookmark' ? 'Bookmark' : 'Web';
    el.appendChild(badge);

    el.addEventListener('click', () => {
      activateResult(r);
    });

    el.addEventListener('mouseenter', () => {
      selectedResultIndex = i;
      highlightResult();
    });

    commandResults.appendChild(el);
  }
}

function navigateResults(direction) {
  const items = commandResults.querySelectorAll('.command-result-item');
  if (items.length === 0) return;
  selectedResultIndex += direction;
  if (selectedResultIndex < 0) selectedResultIndex = items.length - 1;
  if (selectedResultIndex >= items.length) selectedResultIndex = 0;
  highlightResult();
}

function highlightResult() {
  const items = commandResults.querySelectorAll('.command-result-item');
  items.forEach((el, i) => {
    el.classList.toggle('selected', i === selectedResultIndex);
  });
  // Scroll into view
  const selected = items[selectedResultIndex];
  if (selected) selected.scrollIntoView({ block: 'nearest' });
}

function selectResult() {
  const items = commandResults.querySelectorAll('.command-result-item');
  if (selectedResultIndex < 0 || selectedResultIndex >= items.length) {
    // If nothing selected, try first result
    if (items.length > 0) selectedResultIndex = 0;
    else return;
  }
  const query = commandInput.value.trim();
  const results = searchAll(query);
  if (results[selectedResultIndex]) {
    activateResult(results[selectedResultIndex]);
  }
}

function activateResult(result) {
  closeCommandBar();
  if (result.type === 'tab') {
    chrome.tabs.update(result.tabId, { active: true });
    chrome.windows.update(result.windowId, { focused: true });
  } else if (result.type === 'bookmark') {
    // Switch to tab if already open, else open new
    const existing = allTabs.find((t) => t.url === result.url);
    if (existing) {
      chrome.tabs.update(existing.id, { active: true });
      chrome.windows.update(existing.windowId, { focused: true });
    } else {
      chrome.tabs.create({ url: result.url });
    }
  } else if (result.type === 'search') {
    chrome.tabs.create({ url: result.url });
  }
}

// ---------------------------------------------------------------------------
// Pinned Bookmarks (Arc-style icon grid)
// ---------------------------------------------------------------------------

async function renderPinnedBookmarks() {
  const pinnedBookmarks = await chrome.runtime.sendMessage({ type: 'getPinnedBookmarks' });
  const pinnedGrid = document.getElementById('pinned-grid');
  pinnedGrid.innerHTML = '';

  if (!pinnedBookmarks || pinnedBookmarks.length === 0) {
    pinnedGrid.innerHTML = '<div class="pinned-empty">Right-click a bookmark to pin it here</div>';
    return;
  }

  for (const bm of pinnedBookmarks) {
    const el = document.createElement('div');
    el.className = 'pinned-item';
    el.title = bm.title;
    el.setAttribute('data-title', bm.title || '');
    el.setAttribute('data-url', bm.url);

    if (bm.icon) {
      const iconEl = document.createElement('span');
      iconEl.className = 'pinned-emoji';
      iconEl.textContent = bm.icon;
      el.appendChild(iconEl);
    } else {
      const favicon = document.createElement('img');
      favicon.className = 'pinned-favicon';
      favicon.src = getFaviconUrl(bm.url);
      favicon.onerror = createFaviconErrorHandler(bm.url, bm.title);
      el.appendChild(favicon);
    }

    const closeBtn = document.createElement('button');
    closeBtn.className = 'pinned-close';
    closeBtn.textContent = '✕';
    closeBtn.title = 'Unpin';
    closeBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      await chrome.runtime.sendMessage({ type: 'removePinnedBookmark', url: bm.url });
      renderPinnedBookmarks();
    });
    el.appendChild(closeBtn);

    el.addEventListener('click', () => {
      chrome.tabs.create({ url: bm.url });
    });

    el.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      contextType = 'pinned';
      contextBookmark = { title: bm.title || '', url: bm.url, icon: bm.icon || null };
      showContextMenu(e.clientX, e.clientY, null);
    });

    pinnedGrid.appendChild(el);
  }
}

// ---------------------------------------------------------------------------
// Open Tabs
// ---------------------------------------------------------------------------

async function renderTabs() {
  const tabs = await chrome.tabs.query({});
  allTabs = tabs;

  const { tabActivity = {} } = await chrome.storage.local.get('tabActivity');
  const { settings = { enabled: true, idleTimeoutHours: 24 } } = await chrome.storage.local.get('settings');
  const thresholdMs = settings.idleTimeoutHours * 60 * 60 * 1000;
  const idleCutoff = thresholdMs * 0.5;
  const now = Date.now();

  // Update tab count badge (unpinned only)
  tabCountBadge.textContent = tabs.length;

  // Find active tabs
  const activeIds = new Set(tabs.filter((t) => t.active).map((t) => t.id));

  // Group by domain
  const groups = {};
  for (const tab of tabs) {
    let domain = 'other';
    try {
      domain = new URL(tab.url).hostname.replace(/^www\./, '');
    } catch {}
    if (!groups[domain]) groups[domain] = [];
    groups[domain].push(tab);
  }

  tabsList.innerHTML = '';

  const sortedDomains = Object.keys(groups).sort();
  for (const domain of sortedDomains) {
    const groupEl = document.createElement('div');
    groupEl.className = 'domain-group';

    const headerEl = document.createElement('div');
    headerEl.className = 'domain-header';
    headerEl.textContent = domain;
    groupEl.appendChild(headerEl);

    for (const tab of groups[domain]) {
      const isPinned = tab.pinned || (tabActivity[tab.id] && tabActivity[tab.id].pinned);
      const isIdle = settings.enabled && !isPinned && !activeIds.has(tab.id) && tabActivity[tab.id] && (now - tabActivity[tab.id].lastAccessed > idleCutoff);
      const el = createTabItem(tab, activeIds.has(tab.id), isPinned, isIdle);
      groupEl.appendChild(el);
    }

    tabsList.appendChild(groupEl);
  }

  if (tabs.length === 0) {
    tabsList.innerHTML = '<div class="empty">No open tabs</div>';
  }
}

function createTabItem(tab, isActive, isPinned, isIdle) {
  const el = document.createElement('div');
  let cls = 'item';
  if (isActive) cls += ' active';
  if (isIdle) cls += ' idle-indicator';
  el.className = cls;
  el.setAttribute('data-tab-id', tab.id);
  el.setAttribute('data-title', tab.title || '');
  el.setAttribute('data-url', tab.url || '');

  const favicon = document.createElement('img');
  favicon.className = 'favicon';
  favicon.src = tab.favIconUrl || getFaviconUrl(tab.url);
  favicon.onerror = createFaviconErrorHandler(tab.url, tab.title);
  el.appendChild(favicon);

  const title = document.createElement('span');
  title.className = 'item-title';
  title.textContent = tab.title || 'Untitled';
  el.appendChild(title);

  if (isPinned) {
    const pin = document.createElement('span');
    pin.className = 'pin-indicator';
    pin.textContent = '📌';
    pin.title = 'Pinned – won\'t auto-close';
    el.appendChild(pin);
  }

  const closeBtn = document.createElement('button');
  closeBtn.className = 'close-btn';
  closeBtn.textContent = '✕';
  closeBtn.title = 'Close tab';
  closeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    chrome.tabs.remove(tab.id);
  });
  el.appendChild(closeBtn);

  el.addEventListener('click', () => {
    chrome.tabs.update(tab.id, { active: true });
    chrome.windows.update(tab.windowId, { focused: true });
  });

  el.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    contextType = 'tab';
    contextTabId = tab.id;
    contextBookmark = { title: tab.title || '', url: tab.url || '' };
    showContextMenu(e.clientX, e.clientY, tab.id);
  });

  return el;
}

// ---------------------------------------------------------------------------
// Bookmarks ("Spaces")
// ---------------------------------------------------------------------------

async function renderBookmarks() {
  const tree = await chrome.bookmarks.getTree();
  bookmarksList.innerHTML = '';
  allBookmarksFlat = [];

  // Flatten bookmarks for command bar search
  flattenBookmarks(tree);

  // The root has children like "Bookmarks Bar", "Other Bookmarks", etc.
  for (const root of tree) {
    if (root.children) {
      for (const node of root.children) {
        renderBookmarkNode(node, bookmarksList);
      }
    }
  }

  if (bookmarksList.children.length === 0) {
    bookmarksList.innerHTML = '<div class="empty">No bookmarks</div>';
    return;
  }

  // Auto-expand top-level folders
  bookmarksList.querySelectorAll(':scope > .folder > .folder-children').forEach((el) => {
    el.classList.add('open');
    el.previousElementSibling?.querySelector('.caret')?.classList.add('open');
  });
}

function flattenBookmarks(nodes) {
  for (const node of nodes) {
    if (node.url) {
      allBookmarksFlat.push({ title: node.title || '', url: node.url });
    }
    if (node.children) {
      flattenBookmarks(node.children);
    }
  }
}

function renderBookmarkNode(node, container) {
  if (node.children) {
    const folder = document.createElement('div');
    folder.className = 'folder';

    const header = document.createElement('div');
    header.className = 'folder-header';

    const caret = document.createElement('span');
    caret.className = 'caret';
    caret.textContent = '▸';
    header.appendChild(caret);

    const icon = document.createElement('span');
    icon.className = 'folder-icon';
    icon.textContent = '📁';
    header.appendChild(icon);

    const name = document.createElement('span');
    name.className = 'folder-name';
    name.textContent = node.title || 'Untitled Folder';
    header.appendChild(name);

    const count = document.createElement('span');
    count.className = 'folder-count';
    const totalBookmarks = countBookmarks(node);
    count.textContent = totalBookmarks > 0 ? totalBookmarks : '';
    header.appendChild(count);

    const children = document.createElement('div');
    children.className = 'folder-children';

    header.addEventListener('click', () => {
      children.classList.toggle('open');
      caret.classList.toggle('open');
    });

    folder.appendChild(header);

    for (const child of node.children) {
      renderBookmarkNode(child, children);
    }

    folder.appendChild(children);

    if (node.children.length > 0) {
      container.appendChild(folder);
    }
  } else if (node.url) {
    const el = document.createElement('div');
    el.className = 'item';
    el.setAttribute('data-title', node.title || '');
    el.setAttribute('data-url', node.url);

    const favicon = document.createElement('img');
    favicon.className = 'favicon';
    favicon.src = getFaviconUrl(node.url);
    favicon.onerror = createFaviconErrorHandler(node.url, node.title);
    el.appendChild(favicon);

    const title = document.createElement('span');
    title.className = 'item-title';
    title.textContent = node.title || node.url;
    title.title = node.url;
    el.appendChild(title);

    el.addEventListener('click', async () => {
      const existing = allTabs.find((t) => t.url === node.url);
      if (existing) {
        chrome.tabs.update(existing.id, { active: true });
        chrome.windows.update(existing.windowId, { focused: true });
      } else {
        chrome.tabs.create({ url: node.url });
      }
    });

    el.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      contextType = 'bookmark';
      contextBookmark = { title: node.title || '', url: node.url };
      showContextMenu(e.clientX, e.clientY, null);
    });

    container.appendChild(el);
  }
}

function countBookmarks(node) {
  if (!node.children) return node.url ? 1 : 0;
  return node.children.reduce((sum, child) => sum + countBookmarks(child), 0);
}

// ---------------------------------------------------------------------------
// Settings Footer
// ---------------------------------------------------------------------------

async function loadSettings() {
  const { settings = { enabled: true, idleTimeoutHours: 24 } } = await chrome.storage.local.get('settings');
  document.getElementById('auto-close-enabled').checked = settings.enabled;
  document.getElementById('idle-timeout').value = settings.idleTimeoutHours;
}

function wireSettingsFooter() {
  document.getElementById('auto-close-enabled').addEventListener('change', saveSettings);
  document.getElementById('idle-timeout').addEventListener('change', saveSettings);
}

async function saveSettings() {
  const settings = {
    enabled: document.getElementById('auto-close-enabled').checked,
    idleTimeoutHours: parseInt(document.getElementById('idle-timeout').value, 10),
  };
  await chrome.storage.local.set({ settings });
}

// ---------------------------------------------------------------------------
// Context Menu
// ---------------------------------------------------------------------------

function setupContextMenu() {
  document.addEventListener('click', () => hideContextMenu());

  document.getElementById('ctx-pin').addEventListener('click', async () => {
    if (contextTabId != null) {
      await chrome.runtime.sendMessage({ type: 'togglePinTab', tabId: contextTabId });
      await renderTabs();
    }
    hideContextMenu();
  });

  document.getElementById('ctx-close').addEventListener('click', () => {
    if (contextTabId != null) {
      chrome.tabs.remove(contextTabId);
    }
    hideContextMenu();
  });

  document.getElementById('ctx-pin-to-top').addEventListener('click', async () => {
    if (contextBookmark) {
      await chrome.runtime.sendMessage({ type: 'addPinnedBookmark', bookmark: contextBookmark });
      renderPinnedBookmarks();
    }
    hideContextMenu();
  });

  document.getElementById('ctx-edit-pinned').addEventListener('click', () => {
    if (contextBookmark) {
      openEditModal(contextBookmark);
    }
    hideContextMenu();
  });

  document.getElementById('ctx-unpin').addEventListener('click', async () => {
    if (contextBookmark) {
      await chrome.runtime.sendMessage({ type: 'removePinnedBookmark', url: contextBookmark.url });
      renderPinnedBookmarks();
    }
    hideContextMenu();
  });
}

function showContextMenu(x, y, tabId) {
  contextTabId = tabId;
  const isTab = tabId != null;
  const isPinned = contextType === 'pinned';
  const isBookmark = contextType === 'bookmark';

  const show = (id, visible) => {
    const el = document.getElementById(id);
    if (el) el.style.display = visible ? '' : 'none';
  };
  show('ctx-pin', isTab);
  show('ctx-pin-to-top', isTab || isBookmark);
  show('ctx-close', isTab);
  show('ctx-edit-pinned', isPinned);
  show('ctx-unpin', isPinned);

  contextMenu.style.left = x + 'px';
  contextMenu.style.top = y + 'px';
  contextMenu.classList.remove('hidden');
}

function hideContextMenu() {
  contextMenu.classList.add('hidden');
  contextTabId = null;
  contextType = null;
  contextBookmark = null;
}

function setupEditModal() {
  const modal = document.getElementById('edit-modal');
  const titleInput = document.getElementById('edit-title');
  const urlInput = document.getElementById('edit-url');
  const saveBtn = document.getElementById('edit-save');
  const cancelBtn = document.getElementById('edit-cancel');
  const iconPicker = document.getElementById('icon-picker');

  renderIconPicker();

  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeEditModal();
  });

  saveBtn.addEventListener('click', async () => {
    if (editingBookmark && titleInput.value.trim() && urlInput.value.trim()) {
      const updatedBookmark = {
        title: titleInput.value.trim(),
        url: urlInput.value.trim(),
      };
      const selectedIcon = iconPicker.querySelector('.icon-picker-item.selected');
      if (selectedIcon && selectedIcon.textContent !== 'favicon') {
        updatedBookmark.icon = selectedIcon.textContent;
      }
      await chrome.runtime.sendMessage({
        type: 'updatePinnedBookmark',
        oldUrl: editingBookmark.oldUrl,
        bookmark: updatedBookmark,
      });
      renderPinnedBookmarks();
      closeEditModal();
    }
  });

  cancelBtn.addEventListener('click', closeEditModal);
}

function renderIconPicker() {
  const iconPicker = document.getElementById('icon-picker');
  iconPicker.innerHTML = '';

  const faviconOption = document.createElement('div');
  faviconOption.className = 'icon-picker-item favicon-option';
  faviconOption.textContent = 'favicon';
  faviconOption.title = 'Use favicon instead';
  faviconOption.addEventListener('click', () => {
    iconPicker.querySelectorAll('.icon-picker-item').forEach(el => el.classList.remove('selected'));
    faviconOption.classList.add('selected');
  });
  iconPicker.appendChild(faviconOption);

  for (const emoji of EMOJI_ICONS) {
    const item = document.createElement('div');
    item.className = 'icon-picker-item';
    item.textContent = emoji;
    item.addEventListener('click', () => {
      iconPicker.querySelectorAll('.icon-picker-item').forEach(el => el.classList.remove('selected'));
      item.classList.add('selected');
    });
    iconPicker.appendChild(item);
  }
}

function openEditModal(bookmark) {
  editingBookmark = { ...bookmark, oldUrl: bookmark.url };
  document.getElementById('edit-title').value = bookmark.title || '';
  document.getElementById('edit-url').value = bookmark.url || '';

  const iconPicker = document.getElementById('icon-picker');
  iconPicker.querySelectorAll('.icon-picker-item').forEach(el => el.classList.remove('selected'));
  if (bookmark.icon) {
    const item = Array.from(iconPicker.querySelectorAll('.icon-picker-item')).find(el => el.textContent === bookmark.icon);
    if (item) item.classList.add('selected');
  } else {
    iconPicker.querySelector('.favicon-option').classList.add('selected');
  }

  document.getElementById('edit-modal').classList.remove('hidden');
  document.getElementById('edit-title').focus();
}

function closeEditModal() {
  document.getElementById('edit-modal').classList.add('hidden');
  editingBookmark = null;
  document.getElementById('edit-title').value = '';
  document.getElementById('edit-url').value = '';
}
