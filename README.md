# 🧭 ePilot (eGain Knowledge Hub Scanner & Suite)

A zero-install, cross-browser bookmarklet suite (**v6.0**) for **eGain AI Knowledge Hub** (`vertiv.egain.cloud`). Features an 8-tab **2×4** **Soft-Slate Dark Mode** UI (`Roadmap`, `Develop`, `Import`, `Media`, `Actions`, `Update`, `Scan`, `Tree`) with **Auto-Updating Bookmarklet + 1-click `↻` Update Check**, **TKO Roadmap Audit & Builder** (`/create-tko-roadmap`), **eGain Content Audit & Safe Auto-Fix** (`/develop-egain-content`), **Bulk Import & Media Server Upload/Linking**, **Bulk Actions**, **Update from Excel**, and **Recursive Folder/Article Scanning**.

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

### Roadmap (`Roadmap` Tab — `/create-tko-roadmap`)
1. **Audit Roadmap (`.xlsx`)**: Upload any TKO Roadmap workbook to run automated structural, header, formula, filename, hierarchy, Fibonacci Story Points / Touch Time, duplicate source-section ownership, and completeness checks, with live stats and CSV findings export.
2. **Create Roadmap (`.xlsx`)**: Enter required **Document ID** and **Assigned To** metadata, paste an outline (or click **From Scan** to pull from your latest eGain scan), and generate a compliant multi-sheet TKO Roadmap workbook with live Excel formulas, Fibonacci estimates, and hierarchy-based `.htm` filenames.

### Develop (`Develop` Tab — `/develop-egain-content`)
1. **Live Article Audit & Safe Auto-Fix**: Audit the currently open eGain article against `/develop-egain-content` rules (wrapper `custom-article-div`, heading hierarchy, `ref-modal` image links, approved lowercase PNG naming skipping `i/j/l/o`, PDF/DWG link classes, clean markup) and apply **Safe Auto-Fix** without touching existing eGain Media Server URLs.
2. **Batch Folder / `.zip` Audit**: Audit an entire local folder of `.htm` articles or a `.zip` package offline with per-article pass/warn/fail findings and CSV export.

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
