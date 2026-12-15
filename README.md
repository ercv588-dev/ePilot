# 🧭 ePilot (eGain Knowledge Hub Scanner & Suite)

A zero-install, cross-browser bookmarklet suite (**v6.2**) for **eGain AI Knowledge Hub** (`vertiv.egain.cloud`). Features a crisp **High-Contrast Daylight Modern UI**, a clean **Tool Selector** (`Import`, `Media`, `Actions`, `Update`, `Review`, `Scan`) paired with a separate **Live Tree** tab (always showing both folders and articles), **Auto-Updating Bookmarklet + 1-click `↻` Update Check**, **Automated Folder & Article Peer Review** (`/develop-egain-content` + media & article link verification with per-article CSV ZIP export to Downloads), **Bulk Import & Media Server Upload/Linking**, **Bulk Actions**, **Update from Excel**, and **Recursive Folder/Article Scanning**.

Works on **Chrome, Edge, Firefox, and Safari** across both **macOS and Windows** (no Python, Node, or admin privileges required).

## Quick Install (Install Once — Auto-Updates Forever!)

1. Open the live installer page in Chrome, Edge, Firefox, or Safari: **https://ercv588-dev.github.io/ePilot/** (or download `install-epilot.html` from Google Drive).
2. Show your Bookmarks / Favorites Bar (`Cmd + Shift + B` on Mac · `Ctrl + Shift + B` on Windows).
3. Drag the blue **🧭 ePilot** button onto your Bookmarks Bar **once** (~279 bytes — auto-syncs via Chrome Sync to your Windows work laptop!).
4. Every time you click **🧭 ePilot** (or click the small **`↻`** button in the ePilot header), it automatically pulls the latest version from GitHub Pages.

> **Offline / Firewall Fallback:** If a corporate network ever blocks `github.io`, use the **Copy Offline Bookmarklet** or **Copy DevTools Console Script** button inside `install-epilot.html`.

## How to Use

1. Log in to **eGain AI Knowledge Hub** and click any folder in the **Folders** tree (e.g., `SmartCabinet2-M`).
2. Click **🧭 ePilot** in your Bookmarks Bar.
3. Choose your options in the floating panel:
   - **Include Article Body & Properties** — ON by default (uncheck for a fast metadata-only inventory).
   - **Include Raw HTML column in Excel** — ON by default.
   - **Include empty folders as rows in Excel** — OFF by default.
   - **Scan Speed** — `Fast`, `Balanced` (recommended), or `Thorough` (for slower networks).
4. Click **Start Scan**:
   - Switch to the **Live Tree** tab anytime to watch the scanner move through the indented folder hierarchy in real time (`⬜` pending, `🔵` scanning + current article, `✅` done with count, `⚠️` error).
   - Click **Pause** / **Resume**, or click **Stop** partway through—then click **Resume Scan** to continue from the exact folder where you left off (or **Reset** to start fresh).
   - When finished (or stopped), a **Scan Accuracy %** badge verifies folder coverage, errors, folder-ID alignment, and article completeness.
5. Export your results:
   - **Download Excel (`.xlsx`)** — Multi-tab workbook (**Summary**, **Articles**, **Folders**) with frozen headers, AutoFilter, exact text IDs, clickable `Article URL` hyperlinks, and wrapped body text/HTML (cells over 32,000 characters are safely truncated with a notice pointing to JSON/HTML).
   - **HTML Report** — Self-contained 3-pane **eGain-style offline viewer** with collapsible folder tree, search & filter pills, Light/Dark toggle, Rendered / Plain Text / Raw HTML reader, Properties panel, Copy Text/HTML, and keyboard navigation (`↑` / `↓`).
   - **Full JSON** — Lossless folder hierarchy + full article records + raw HTML.
   - **Copy Markdown** — Copies a clean Markdown summary table to your clipboard.

### Review (`Review` Tab — `/develop-egain-content` + Media/Article Link Check)
1. Select any folder in eGain and switch to the **Review** tab.
2. Click **Start Review** to recursively audit every subfolder and article against `/develop-egain-content` & SGO rules (wrapper, `<h1>`, `<p>` vs `<div>`, sequential `.section` IDs, notices, single-item lists, Vertiv Manuals format, `alt` text, repeated images, `ref-modal`, PNG naming, units, procedures) **and** verify all media & article links (unlinked local paths, live image load checks, PDF/DWG `class="pdf"` / `class="dwg"`, internal `#anchor` targets, and cross-article links).
3. Automatically packages `Article_Review_Register.csv` + one individual `<ArticleID>_<ArticleTitle>_Review.csv` per article into `<FolderName>_Article_Peer_Review.zip` and saves it directly to your **Downloads** folder.

### Bulk Actions (`Actions` Tab)
1. Click any folder in eGain, open **🧭 ePilot**, and switch to the **Actions** tab.
2. Choose whether to **Include subfolders** (unchecked = current folder only).
3. Click **📥 Check-In All** or **🚀 Publish All** and confirm the safety prompt (automatically clicks **Edit** first when needed).
4. Use **Pause / Resume** anytime, or click **Stop** and then **Resume Check-In / Resume Publish** to continue right where you left off without re-processing completed articles (or **Reset** to clear).

### Update from Excel (`Update` Tab)
1. Scan a folder with **ePilot**, download the `.xlsx`, apply review edits to the `Articles` sheet (updating `Body HTML` and `Body Text`), and save the updated `.xlsx`.
2. In eGain, select the target folder, open **🧭 ePilot**, and switch to the **Update** tab.
3. Click **📂 Choose Updated Excel (.xlsx)** — ePilot parses the workbook offline and automatically verifies whether **`Body HTML` and `Body Text` match** across all rows (flagging any mismatched Article IDs).
4. Choose your options:
   - **Include subfolders** (ON by default)
   - **Only update changed articles** (ON by default — strips CKEditor `data-cke-*` noise so unchanged articles are accurately skipped)
   - **Also update Article Title if changed** (OFF by default)
   - **After edit:** `Save & Check-In` (default), `Save & Publish`, or `Save Only (keep Checked Out)`
5. Click **👁 Preview** for a read-only dry run to inspect what would change, or **🚀 Apply Excel** to apply updates. When done, click **📋 Download Update Log (.csv)** to save a timestamped audit trail.

## Files

- `install-epilot.html` — Drag-and-drop installer page (copy this single file to your Windows laptop to install there too).
- `epilot.js` — Readable source code (also runnable directly in DevTools Console).
- `epilot-bookmarklet.txt` — Pre-encoded `javascript:...` bookmarklet URI.
- `build.js` — Run `node build.js` if you edit `epilot.js` and want to regenerate `install-epilot.html` and `epilot-bookmarklet.txt`.
