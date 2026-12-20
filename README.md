# ePilot (eGain Knowledge Hub Automation & Scanner Suite)

A zero-install, pure vanilla JavaScript bookmarklet suite (**v8.0.1**) for **eGain AI Knowledge Hub**. Features a crisp **High-Contrast Daylight Modern Light UI**, a 5-tool **Tool Selector** (`Import Flow`, `Media Linker`, `Bulk Actions`, `Excel Update`, `Scan & Review`) paired with a dedicated **Live Tree** view, **REST API acceleration**, **Auto-Updating Bookmarklet + 1-click `↻` Update Check**, and full **Pause / Resume / Stop** recovery across every workflow.

Works on **Chrome, Edge, Firefox, and Safari** across **Windows and macOS** — no Python, Node.js, or admin privileges required.

---

## Quick Install (Install Once — Auto-Updates Forever)

1. Open the live installer page: **https://ercv588-dev.github.io/ePilot/** (or open `install-epilot.html` locally).
2. Show your Bookmarks / Favorites Bar (`Ctrl + Shift + B` on Windows · `Cmd + Shift + B` on Mac).
3. Drag the blue **ePilot** button onto your Bookmarks Bar **once** (`279` bytes — Chrome Sync safe).
4. Click **ePilot** on any eGain Knowledge Hub page (or click **`↻`** in the ePilot header anytime) to pull the latest release automatically.

> **Offline / Firewall Fallback:** If a network blocks `github.io`, use the **Copy Offline Bookmarklet** or **Copy DevTools Console Script** button inside `install-epilot.html`.

---

## Core Tools

### 1. Import Flow
- Creates full nested folder hierarchies and HTML articles directly from a local folder or `.zip` package with built-in preflight validation.
- Captures **Custom Attributes** once on Article #1 (auto-continues hands-free as soon as you finish), and supports optional **Media Server** folder upload + automatic media linking in the same run.
- **Smart Re-Run / Idempotent Skip:** Re-running on an existing target folder skips already-uploaded media, reuses existing folders, skips existing articles (auto-dismissing eGain conflict/cancel modals), and automatically checks in or publishes any existing Checked-Out drafts.

### 2. Media Linker
- Links local images, PDFs (`class="pdf"`), and DWGs (`class="dwg"`) inside existing eGain articles to **eGain Media Server** URLs.
- Uses **REST API pre-filtering** to skip already-linked articles in milliseconds, plus a standalone Media Server folder upload mode.

### 3. Bulk Actions
- Recursively runs **Check-In All** or **Publish All** across the selected folder and its subfolders.
- Uses **REST API pre-filtering** to skip articles already in the target state, automatically opens **Edit** when required, and permanently blocks **Publish All** inside `Zzz Archive` folders.

### 4. Excel Update
- Loads an edited `.xlsx` export from ePilot, verifies **`Body HTML` vs `Body Text`** consistency offline, and applies changes back to eGain.
- Strips CKEditor noise (`data-cke-*`) and uses **REST API pre-filtering** to skip unchanged articles before opening the editor.
- Includes read-only **Preview** dry-run mode and exports a timestamped `.csv` audit log.

### 5. Scan & Review
- Crawls every subfolder and article in **one single pass** (REST API accelerated with automatic DOM fallback), simultaneously building a full inventory and auditing each article against HTML, style-guide, media-link, and article-link checks.
- **Click-to-Filter Metric Cards:** Click **Comments**, **Link Issues**, or **Clean** to filter the live review log instantly.
- **One-Click Exports** (with tactile `✓ Saved!` / `✓ Copied!` button feedback):
  - **Download Review (`.zip`)** — `Article_Review_Register.csv` + individual `<ArticleID>_<Title>_Review.csv` for **every** scanned article (including 0-issue articles).
  - **Excel (`.xlsx`)** — Multi-tab workbook (**Summary**, **Articles**, **Folders**) with frozen headers, AutoFilter, exact text IDs, and clickable `Article URL` links.
  - **HTML Report** — Self-contained 3-pane offline eGain-style viewer with collapsible tree, search, Rendered / Plain Text / Raw HTML views, and keyboard navigation.
  - **Full JSON** & **Copy Markdown**.

---

## Interface & Quality-of-Life Highlights

- **Premium Live Tree:** Custom vector SVG icons, true `├─` / `└─` branch connectors, single-spotlight active highlight, recursive folder collapse/expand on click, inline **`🔍` quick-search**, `All` / `Errors` filter pills, live folder & article counters, and an auto-hiding circular **`↑`/`↓` Jump-to-Active** button.
- **Live Running Indicators:** Vibrant primary buttons with spinning status icons (`Importing to eGain...`, `Linking Media...`, `Checking-In...`, `Updating eGain...`, `Scanning & Reviewing...`), a subtle shimmering progress bar (turns emerald green at 100%), live header timer + ETA (`~2m left`), live browser tab-title progress, and a gentle completion chime.
- **Workspace Comfort:** Draggable floating panel with saved position, smooth drag-left-edge width resizing (`380px`–`560px`), double-click header to minimize/restore, mouse-wheel Tool Selector switching, `Esc` to dismiss dropdowns/search, click-to-copy error log entries, and automatic dismissal of transient eGain error banners.

---

## Repository Files

- `epilot.js` — Full readable vanilla JS source (also runnable directly in DevTools Console).
- `build.js` — Run `node build.js` after editing `epilot.js` to regenerate `install-epilot.html`, `index.html`, `epilot-bookmarklet.txt`, and `version.json`.
- `install-epilot.html` / `index.html` — Drag-and-drop installer page (also served via GitHub Pages).
- `epilot-bookmarklet.txt` — Pre-encoded 279-byte auto-updating `javascript:...` bookmarklet URI.
- `version.json` — Live version manifest checked by the **`↻`** update button.
