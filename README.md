# ePilot & eView (eGain Knowledge Hub Automation, Preview & Review Suite)

A zero-install, pure vanilla JavaScript bookmarklet suite (**ePilot v9.11.3** + **eView v2.3.0**) for **eGain AI Knowledge Hub**. Features a crisp **High-Contrast Daylight Modern Light UI**, a 5-tool **Tool Selector** (`Import Flow`, `Media & Article Linker`, `Bulk Actions`, `Excel Update`, `Scan & Review`) paired with a dedicated **Live Tree** view, **Official TKO Theme Article & Folder Preview**, **Session Keep-Alive**, **REST API acceleration**, **Auto-Updating Bookmarklets**, and full **Pause / Resume / Stop** recovery across every workflow.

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
- Creates full nested folder hierarchies and HTML articles directly from a local folder or `.zip` package with built-in preflight validation, **Preflight Link & Media Readiness Check** (`🔗 N article link(s) · 🖼️ N media ref(s)`), and support for intentionally empty placeholder `.htm` files.
- Captures **Custom Attributes** once on Article #1 and automatically applies them to every remaining article in the import.
- **2-Pass Media & Article Linking:** Automatically uploads & links local media (images, PDFs, DWGs, Office docs) and resolves bare `Article Name.htm` cross-references across all imported subfolders to native `eGainArticleLink` markup.
- **Auto Self-Heal & Smart Re-Run:** Automatically runs a 1-round self-heal pass to retry transient Pass 1 / Pass 2 errors without needing a manual re-run, and idempotently skips already-created folders/articles on re-runs.

### 2. Media & Article Linker
- Links local images, PDFs (`class="pdf"`), schematic PDFs (`class="dwg"`), and Office docs inside existing eGain articles to **eGain Media Server** URLs, and resolves bare Article IDs (`href="<Article ID>"`) to native `eGainArticleLink` markup across any folder in eGain.
- **`Folder` | `This Article` Scope Toggle:** Run across an entire folder tree or target only the currently open article.
- **1-Click `Link All (Media + Articles)`:** Chains Media Linking and Article Linking in a single pass with one upfront confirmation.
- Uses **REST API pre-filtering** to skip already-linked articles in milliseconds, plus a standalone Media Server folder upload mode.

### 3. Bulk Actions
- Recursively runs **Check-In All** or **Publish All** across the selected folder and its subfolders.
- Uses **REST API pre-filtering** to skip articles already in the target state, automatically opens **Edit** when required, and permanently blocks **Publish All** inside `Zzz Archive` folders.

### 4. Excel Update
- Loads an edited `.xlsx` export from ePilot, verifies **`Body HTML` vs `Body Text`** consistency offline, and applies changes back to eGain.
- Strips CKEditor noise (`data-cke-*`) and uses **REST API pre-filtering** to skip unchanged articles before opening the editor.
- Includes read-only **Preview** dry-run mode and exports a timestamped `.csv` audit log.

### 5. Scan & Review
- Crawls every subfolder and article in **one single pass** (REST API accelerated with automatic DOM fallback), simultaneously building a full inventory and auditing each article against HTML, style-guide, media-link, and article-link checks (recognizing valid native `eGainArticleLink` markup and flagging authoring-only URLs).
- **✨ Auto-Fix Safe Issues (Both in Folder Preview & Bulk in Scan & Review):** 1-click deterministic auto-fix for HTML & Style Guide issues (`title="fLoadTKOTheme"`, `<p>` → `<div>`, sequential section IDs + anchor updates, single-item lists, notice labels, missing `pdf`/`dwg` classes, `<b>`/`<i>`, link/trigger emphasis, numeric-unit spacing), **PLUS** auto-relinking broken images & unlinked PDFs/DWGs via auto-detected/specified Media Server folder and exact-unique-match broken article links — live-previewable with `Apply to eGain` / `Reset` in Folder Preview, or bulk-applied as **Save & Check-In only** with a Pre-Fix Backup `.json` in **Scan & Review**.
- **Scope Selector (`All in Folder` | `This Article` | `Pick Articles`):** Scan an entire folder tree, spot-check only the currently open article in ~1s, or pick specific articles via a fast searchable checkbox list.
- **Folder Preview (Interactive HTML Viewer + 1-Click `.html` Download):** 3-pane offline & live-editable viewer styled with the official TKO theme CSS, featuring collapsible **Inline Peer Review Comments** (click any comment to **scroll & highlight** the exact spot in both HTML Source and Rendered Preview, cycling through multiple occurrences), an **`Issues` filter chip**, split HTML/Rendered editing, **Download PDF**, and direct `.html` download from both the ePilot panel and inside the preview tab.
- **One-Click Exports:** **Download Review (`.zip`)**, **Scan (`.xlsx`)**, **Folder Preview**, **Full JSON**, and **Copy Markdown**.

---

## Interface & Quality-of-Life Highlights

- **Session Keep-Alive (ePilot & eView):** Built-in background Keep-Alive shield toggle in ePilot (and always-on in **eView v2.3.0**) using authenticated 1-minute API pings, idle-modal auto-dismissal, and background Web Worker / Web Lock anti-freeze protection so your eGain session stays active even when working in other apps.
- **Quick Article Jump by ID & Clickable Log Rows:** Click the `🔍` icon next to the breadcrumb bar to jump directly to any Article ID in eGain, or click any log entry containing an Article ID (`Ctrl+Click` for a new tab).
- **Smart Log Auto-Scroll:** All log panes stay pinned to the bottom while running, automatically pause auto-scroll when you scroll up to inspect earlier lines, and show a floating blue `↓` **Jump-to-Latest** button.
- **Official TKO Theme Preview:** Rendered article content in ePilot Article Preview, Folder Preview, and **eView** matches the production TKO theme (`Calibre`, dotted `h2` dividers, styled tables, and Note/Caution/Warning boxes).
- **Premium Live Tree:** Custom vector SVG icons, true `├─` / `└─` branch connectors, single-spotlight active highlight, recursive folder collapse/expand on click, inline `🔍` quick-search, `All` / `Errors` filter pills, live folder & article counters, and an auto-hiding circular `↑`/`↓` Jump-to-Active button.

---

## Repository Files

- `epilot.js` — Full readable vanilla JS source (also runnable directly in DevTools Console).
- `build.js` — Run `node build.js` after editing `epilot.js` to regenerate `install-epilot.html`, `index.html`, `epilot-bookmarklet.txt`, and `version.json`.
- `install-epilot.html` / `index.html` — Drag-and-drop installer page (also served via GitHub Pages).
- `epilot-bookmarklet.txt` — Pre-encoded 279-byte auto-updating `javascript:...` bookmarklet URI.
- `version.json` — Live version manifest checked by the **`↻`** update button.
