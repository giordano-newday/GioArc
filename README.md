# 🔄 GioArc

A Chrome extension that brings Arc browser's best features to Chrome — an always-visible sidebar with pinned bookmarks, smart tab management, and auto-close for idle tabs.

## Features

- **Arc-style sidebar** — Always-visible side panel with pinned bookmarks grid, bookmark spaces, and open tabs
- **Pinned bookmarks** — Top grid of frequently-used sites with emoji icons and favicons; right-click to edit or unpin
- **Auto-close idle tabs** — Configurable timer (default 24h) automatically closes tabs you haven't used, keeping your browser clean. Never closes pinned tabs, audible tabs, or the active tab
- **Unified command bar** — Press **Ctrl+Shift+T** to search across open tabs, bookmarks, and Google — all from one place
- **Tab activity tracking** — Badge shows open tab count; idle tabs are visually marked
- **Bookmark spaces** — Chrome bookmarks displayed as a collapsible folder tree (Arc-style "Spaces")
- **Context menus** — Right-click on tabs to pin/close, on bookmarks to pin-to-top, on pinned items to edit/unpin
- **Light sage/green theme** — Clean, minimal design inspired by Arc's aesthetic

## Installation

1. Clone this repository
2. Open `chrome://extensions/` in Chrome
3. Enable "Developer mode" (top right)
4. Click "Load unpacked" and select the project folder
5. Click the GioArc icon in the toolbar to open the sidebar
6. (Optional) Right-click the side panel and choose "Move side panel to left" for Arc-like layout

## Usage

- Click the GioArc toolbar icon to toggle the sidebar
- **Ctrl+Shift+T** — Open command bar to search tabs, bookmarks, and the web
- Right-click items for context menu options
- Configure auto-close timeout in the settings footer

## Tech Stack

- Chrome Manifest V3
- Chrome Side Panel API
- Vanilla JS/CSS (no frameworks, no build step)
- Chrome Storage API for settings persistence

## Permissions

- `sidePanel` — Sidebar UI
- `tabs` — Tab tracking and management
- `bookmarks` — Read Chrome bookmarks
- `storage` — Persist settings and pinned bookmarks
- `alarms` — Schedule idle tab cleanup
- `favicon` — Display tab favicons

## License

MIT
