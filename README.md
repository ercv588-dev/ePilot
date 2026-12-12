# 🧭 ePilot (eGain Knowledge Hub Scanner & Suite)

A zero-install, cross-browser bookmarklet suite (**v3.0.2**) for **eGain AI Knowledge Hub** (`vertiv.egain.cloud`). Includes recursive folder & article scanning with **Live Tree** progress, **Resume after Stop**, **Scan Accuracy %**, **Excel (`.xlsx`) / HTML / JSON / Markdown** exports, **Bulk Actions** (**Check-In All** and **Publish All**), and **Update from Excel** (apply reviewer-updated `.xlsx` edits directly back to eGain).

Works on **Chrome, Edge, Firefox, and Safari** across both **macOS and Windows** (no Python, Node, or admin privileges required).

## Quick Install on Windows Work Laptop (from Google Drive)

> **Important:** Google Drive's web preview shows HTML files as code and blocks dragging bookmarklets. Use one of the 3 options below:

### Option A — Drag & Drop (Easiest)
1. In Google Drive, click the **`⋮`** menu on **`install-epilot.html`** → **Download**.
2. Open your Windows **Downloads** folder and double-click **`install-epilot.html`** (opens in Edge or Chrome).
3. Show your Bookmarks / Favorites Bar (`Ctrl + Shift + B`).
4. Drag the blue **🧭 ePilot v3.0** button onto your Bookmarks / Favorites Bar.

### Option B — Copy & Paste Bookmark (No Download Needed)
1. Open **`epilot-bookmarklet.txt`** in Google Drive → Select all (`Ctrl + A`) → Copy (`Ctrl + C`).
2. In Edge or Chrome, right-click your Favorites / Bookmarks Bar → **Add page** (Chrome) or **Add favorite** (Edge).
3. Name it `ePilot v3.0`, paste (`Ctrl + V`) into the **URL** box, and click **Save**.

### Option C — DevTools Console (If Corporate Policy Blocks Bookmarklets)
1. Open `vertiv.egain.cloud` and click the folder you want to scan.
2. Press **`F12`** → click the **Console** tab.
3. Open **`epilot.js`** in Google Drive, copy all (`Ctrl + A`, `Ctrl + C`), paste into Console, and press **Enter**.

## Quick Install on Mac (Local)

1. Double-click **`install-epilot.html`** to open it in Chrome, Edge, or Safari.
2. Show the Bookmarks / Favorites Bar (`Cmd + Shift + B`) and drag **🧭 ePilot v3.0** onto it.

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
   - **HTML Report** — Self-contained, searchable, filterable dashboard (filter by *Checked Out* or *Empty Body*, inspect Plain Text / Raw HTML / Rendered HTML).
   - **Full JSON** — Lossless folder hierarchy + full article records + raw HTML.
   - **Copy Markdown** — Copies a clean Markdown summary table to your clipboard.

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
   - **Only update changed articles** (ON by default — skips articles whose live HTML already matches Excel)
   - **After edit:** `Save & Check-In` (default), `Save & Publish`, or `Save Only (keep Checked Out)`
5. Click **🚀 Apply Excel to eGain** and confirm. Watch live progress in **Live Tree** or the Update log, with **Pause / Resume / Stop** anytime.

## Files

- `install-epilot.html` — Drag-and-drop installer page (copy this single file to your Windows laptop to install there too).
- `epilot.js` — Readable source code (also runnable directly in DevTools Console).
- `epilot-bookmarklet.txt` — Pre-encoded `javascript:...` bookmarklet URI.
- `build.js` — Run `node build.js` if you edit `epilot.js` and want to regenerate `install-epilot.html` and `epilot-bookmarklet.txt`.
