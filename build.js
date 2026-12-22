const fs = require('fs');
const path = require('path');

const dir = __dirname;
const srcPath = path.join(dir, 'epilot.js');
const rawCode = fs.readFileSync(srcPath, 'utf8');
const versionMatch = rawCode.match(/const\s+VERSION\s*=\s*['"]([^'"]+)['"]/);
const VERSION = versionMatch ? versionMatch[1] : '1.0';

// Safe JS-aware whitespace & comment compactor (preserves strings, template literals, and regexes verbatim)
function compactJs(src) {
  let out = '';
  let i = 0;
  const n = src.length;
  const isIdent = (ch) => /[A-Za-z0-9_$]/.test(ch);
  let lastNonWs = '';

  while (i < n) {
    const ch = src[i];
    const next = src[i + 1] || '';

    // Block comment
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) i++;
      i += 2;
      continue;
    }
    // Line comment
    if (ch === '/' && next === '/') {
      i += 2;
      while (i < n && src[i] !== '\n') i++;
      continue;
    }
    // Single or double quoted string
    if (ch === '\'' || ch === '"') {
      const q = ch;
      out += ch;
      i++;
      while (i < n) {
        const c = src[i];
        out += c;
        i++;
        if (c === '\\' && i < n) { out += src[i]; i++; continue; }
        if (c === q) break;
      }
      lastNonWs = q;
      continue;
    }
    // Template literal (preserve verbatim, but collapse >\n+< inside HTML templates)
    if (ch === '`') {
      let tpl = '`';
      i++;
      while (i < n) {
        const c = src[i];
        tpl += c;
        i++;
        if (c === '\\' && i < n) { tpl += src[i]; i++; continue; }
        if (c === '`') break;
      }
      tpl = tpl.replace(/\n[ \t]+/g, '\n').replace(/>\n+</g, '><');
      if (tpl.includes('<style>')) {
        tpl = tpl.replace(/<style>[\s\S]*?<\/style>/g, (s) =>
          s.replace(/\n/g, '').replace(/\s*([{};:,])\s*/g, '$1')
        );
      }
      out += tpl;
      lastNonWs = '`';
      continue;
    }
    // Regex literal heuristic
    if (ch === '/' && (!lastNonWs || '(=,[!&|?:;{}\n'.includes(lastNonWs))) {
      out += ch;
      i++;
      let inClass = false;
      while (i < n) {
        const c = src[i];
        out += c;
        i++;
        if (c === '\\' && i < n) { out += src[i]; i++; continue; }
        if (c === '[') inClass = true;
        else if (c === ']') inClass = false;
        else if (c === '/' && !inClass) break;
      }
      lastNonWs = '/';
      continue;
    }
    // Whitespace
    if (/\s/.test(ch)) {
      let hasNewline = false;
      while (i < n && /\s/.test(src[i])) {
        if (src[i] === '\n') hasNewline = true;
        i++;
      }
      const nextCh = src[i] || '';
      const prevCh = out[out.length - 1] || '';
      if (!prevCh || !nextCh) continue;
      if (isIdent(prevCh) && isIdent(nextCh)) {
        out += hasNewline ? '\n' : ' ';
      } else if (hasNewline && (prevCh === ')' || prevCh === ']' || prevCh === '\'' || prevCh === '"' || prevCh === '`' || isIdent(prevCh)) && (nextCh === '(' || nextCh === '[' || nextCh === '`' || isIdent(nextCh))) {
        out += '\n';
      } else if ((prevCh === '+' && nextCh === '+') || (prevCh === '-' && nextCh === '-')) {
        out += ' ';
      }
      continue;
    }
    out += ch;
    lastNonWs = ch;
    i++;
  }
  return out;
}

const compactCode = compactJs(rawCode);

const LIVE_HOST = 'https://ercv588-dev.github.io/ePilot';
const LIVE_SCRIPT_URL = `${LIVE_HOST}/epilot.js`;

// Tiny auto-updating loader bookmarklet (~230 bytes — syncs automatically via Chrome Sync!)
const autoLoaderCode = `(()=>{const s=document.createElement('script');s.src='${LIVE_SCRIPT_URL}?t='+Date.now();s.onerror=()=>alert('ePilot could not reach GitHub Pages. Use the Offline Bookmarklet in install-epilot.html.');document.head.appendChild(s);})();`;
const autoLoaderUri = 'javascript:' + autoLoaderCode.replace(/[%#?"<>\n\r\t]/g, (ch) => encodeURIComponent(ch));
new Function(decodeURIComponent(autoLoaderUri.slice('javascript:'.length)));

// Offline full bookmarklet URI (fallback if corporate firewall blocks external scripts)
const offlineBookmarkletUri =
  'javascript:' +
  compactCode.replace(/[%#?"<>\n\r\t]/g, (ch) => encodeURIComponent(ch));

// Verify the decoded offline bookmarklet is 100% valid JS
const decoded = decodeURIComponent(offlineBookmarkletUri.slice('javascript:'.length));
new Function(decoded);

fs.writeFileSync(path.join(dir, 'epilot-bookmarklet.txt'), autoLoaderUri, 'utf8');
fs.writeFileSync(path.join(dir, 'version.json'), JSON.stringify({ version: VERSION, updatedAt: new Date().toISOString() }, null, 2), 'utf8');

function escapeHtmlAttr(s) {
  return s
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

const installerHtml = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>Install ePilot v${VERSION}</title>
<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Crect width='24' height='24' rx='6' fill='%232563eb'/%3E%3Cpath d='M19.5 4.5L4.5 10.9c-.6.3-.5 1.1.1 1.3l5.7 1.8 1.8 5.7c.2.6 1 .7 1.3.1L19.5 4.5Z' fill='rgba(255,255,255,0.22)' stroke='%23ffffff' stroke-width='1.8' stroke-linejoin='round'/%3E%3Cpath d='M19 5L10.3 13.7' stroke='%23ffffff' stroke-width='1.8' stroke-linecap='round'/%3E%3C/svg%3E" />
<style>
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto, sans-serif;
    background: #141925;
    color: #e2e8f0;
    line-height: 1.55;
    padding: 32px 16px;
  }
  .wrap {
    max-width: 780px;
    margin: 0 auto;
    background: #1e2433;
    border: 1px solid rgba(148,163,184,0.2);
    border-radius: 16px;
    box-shadow: 0 20px 50px rgba(0,0,0,0.45);
    overflow: hidden;
  }
  .hero {
    background: linear-gradient(135deg, #171c28 0%, #262f47 100%);
    color: #f8fafc;
    padding: 28px 32px;
    border-bottom: 1px solid rgba(148,163,184,0.16);
  }
  .hero h1 { margin: 0 0 6px; font-size: 22px; }
  .hero p { margin: 0; color: #94a3b8; font-size: 14px; }
  .content { padding: 28px 32px; }
  .drag-box {
    border: 1.5px dashed rgba(129,140,248,0.45);
    background: rgba(99,102,241,0.1);
    border-radius: 12px;
    padding: 24px;
    text-align: center;
    margin-bottom: 24px;
  }
  .bookmarklet-btn {
    display: inline-block;
    background: linear-gradient(180deg, #6366f1 0%, #4f46e5 100%);
    color: #ffffff;
    text-decoration: none;
    font-weight: 700;
    font-size: 15px;
    padding: 12px 26px;
    border-radius: 999px;
    box-shadow: 0 6px 20px rgba(99,102,241,0.42);
    cursor: grab;
  }
  .bookmarklet-btn:hover { filter: brightness(1.1); }
  .hint { font-size: 13px; color: #cbd5e1; margin-top: 12px; }
  h2 { font-size: 16px; margin: 22px 0 8px; color: #f8fafc; }
  ol, ul { padding-left: 20px; margin: 6px 0 14px; font-size: 14px; color: #cbd5e1; }
  li { margin-bottom: 6px; }
  .btn-row { display: flex; gap: 10px; flex-wrap: wrap; margin-top: 10px; }
  button.copy-btn {
    background: linear-gradient(180deg, #6366f1 0%, #4f46e5 100%);
    color: #fff;
    border: none;
    border-radius: 8px;
    padding: 9px 14px;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
  }
  button.copy-btn.secondary { background: #2f3950; color: #e2e8f0; border: 1px solid rgba(148,163,184,0.25); }
  button.copy-btn:hover { filter: brightness(1.12); }
  .toast {
    display: inline-block;
    margin-left: 10px;
    font-size: 13px;
    color: #6ee7b7;
    font-weight: 600;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
    gap: 12px;
    margin-top: 12px;
  }
  .card {
    background: #262e40;
    border: 1px solid rgba(148,163,184,0.16);
    border-radius: 10px;
    padding: 12px 14px;
    font-size: 13px;
    color: #cbd5e1;
  }
  .card b { display: block; margin-bottom: 4px; color: #f8fafc; }
  code { background: #171c28; color: #c7d2fe; padding: 2px 6px; border-radius: 5px; font-size: 12.5px; }
</style>
</head>
<body>
  <div class="wrap">
    <div class="hero">
      <h1 style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" style="flex-shrink:0;"><path d="M21 3L3.5 10.6c-.7.3-.6 1.3.1 1.5l6.8 2.1 2.1 6.8c.2.7 1.2.8 1.5.1L21 3Z" fill="rgba(37,99,235,0.16)" stroke="#2563eb" stroke-width="2" stroke-linejoin="round"/><path d="M20.5 3.5L10.4 13.6" stroke="#2563eb" stroke-width="2" stroke-linecap="round"/></svg><span>ePilot</span><span style="font-size:12px;background:#2563eb;color:#fff;padding:3px 9px;border-radius:999px;">v${VERSION}</span></h1>
      <p>Zero-install eGain Knowledge Hub automation suite for Chrome, Edge, Firefox &amp; Safari on macOS and Windows.</p>
    </div>
    <div class="content">
      <div class="drag-box">
        <a class="bookmarklet-btn" href="${escapeHtmlAttr(autoLoaderUri)}">&#9992;&#65039; ePilot</a>
        <div class="hint">
          <b>Drag this blue button up to your browser's Bookmarks Bar — once!</b><br />
          Auto-updates to the latest version (<b>v${VERSION}</b>) on every click &amp; syncs across Chrome on Mac &amp; Windows.<br />
          (Show Bookmarks Bar: <code>Cmd + Shift + B</code> on Mac · <code>Ctrl + Shift + B</code> on Windows)
        </div>
      </div>

      <h2>How to Use</h2>
      <ol>
        <li>Open <b>eGain AI Knowledge Hub</b> in any browser.</li>
        <li>Click any product or archive folder in the left <b>Folders</b> tree.</li>
        <li>Click the <b>&#9992;&#65039; ePilot</b> bookmark in your bookmarks bar.</li>
        <li>A floating <b>ePilot</b> panel appears in the top-right corner with <b>Scan</b>, <b>Tree</b>, <b>Actions</b>, <b>Update</b>, and <b>Import</b> tabs.</li>
        <li>When finished (or even if you click <b>Stop</b> partway through), export as <b>Excel (.xlsx)</b>, <b>Interactive HTML Report</b>, <b>Full JSON</b>, or <b>Markdown</b>.</li>
      </ol>

      <h2>What It Captures</h2>
      <div class="grid">
        <div class="card"><b>Full Folder Tree</b>Recursively expands all nested subfolders and handles multi-page article lists.</div>
        <div class="card"><b>Article Body &amp; Stats</b>Extracts plain text, raw HTML, word count, empty-body flag, image/link/table counts.</div>
        <div class="card"><b>Metadata &amp; Lock Status</b>Article ID, stage, availability, checked-out user, last modified by/date, language, AI flag, custom attributes.</div>
        <div class="card"><b>Bulk Actions</b>Check-In All or Publish All articles in the current folder (or subfolders) with Pause/Resume &amp; live log.</div>
        <div class="card"><b>Update from Excel</b>Load an updated <code>.xlsx</code>, verify Body HTML &amp; Body Text match, and push edits back to eGain (Check-In, Publish, or Save Only).</div>
        <div class="card"><b>Import Local Folder (.htm)</b>Mirror a Windows Explorer / Finder folder tree &amp; <code>.htm</code> files into eGain with customizable Custom Attributes.</div>
      </div>

      <h2>Alternative Install (Manual Bookmark or DevTools Console)</h2>
      <p style="font-size:13.5px;color:#94a3b8;margin:4px 0 8px;">
        If dragging doesn't work or your Windows work laptop restricts bookmarklets, use one of the copy buttons below:
      </p>
      <div class="btn-row">
        <button class="copy-btn" id="copy-bm">Copy Auto-Update Bookmarklet</button>
        <button class="copy-btn secondary" id="copy-off">Copy Offline Bookmarklet</button>
        <button class="copy-btn secondary" id="copy-js">Copy DevTools Console Script</button>
        <span class="toast" id="toast"></span>
      </div>
      <ul>
        <li><b>Manual Bookmark:</b> Right-click your Bookmarks Bar → <i>Add page / Add favorite</i> → Name it <code>ePilot</code> → Paste the Bookmarklet URL into the URL field.</li>
        <li><b>DevTools Console (Fallback):</b> On eGain, press <code>F12</code> (Windows) or <code>Cmd + Option + J</code> (Mac) → Console tab → Paste the Console Script → Press Enter.</li>
      </ul>
    </div>
  </div>

  <textarea id="raw-bm" style="display:none;">${escapeHtmlAttr(autoLoaderUri)}</textarea>
  <textarea id="raw-off" style="display:none;">${escapeHtmlAttr(offlineBookmarkletUri)}</textarea>
  <textarea id="raw-js" style="display:none;">${escapeHtmlAttr(rawCode)}</textarea>
  <script>
    function showToast(msg) {
      const t = document.getElementById('toast');
      t.textContent = msg;
      setTimeout(() => { if (t.textContent === msg) t.textContent = ''; }, 2500);
    }
    async function copyFrom(id, label) {
      const val = document.getElementById(id).value;
      try {
        await navigator.clipboard.writeText(val);
        showToast('Copied ' + label + '!');
      } catch (e) {
        const ta = document.createElement('textarea');
        ta.value = val;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        showToast('Copied ' + label + '!');
      }
    }
    document.getElementById('copy-bm').addEventListener('click', () => copyFrom('raw-bm', 'Auto-Update Bookmarklet'));
    document.getElementById('copy-off').addEventListener('click', () => copyFrom('raw-off', 'Offline Bookmarklet'));
    document.getElementById('copy-js').addEventListener('click', () => copyFrom('raw-js', 'DevTools Console Script'));
  </script>
</body>
</html>
`;

fs.writeFileSync(path.join(dir, 'install-epilot.html'), installerHtml, 'utf8');
fs.writeFileSync(path.join(dir, 'index.html'), installerHtml, 'utf8');
console.log('Built install-epilot.html, index.html, epilot-bookmarklet.txt, and version.json');
console.log('Auto-Update Bookmarklet length:', autoLoaderUri.length, 'chars (Chrome Sync safe!)');
console.log('Offline Bookmarklet length:', offlineBookmarkletUri.length, 'chars');

// ---- Build eView (Standalone AssistiveTouch Article Preview Bookmarklet) ----
const eviewSrcPath = path.join(dir, 'eview.js');
if (fs.existsSync(eviewSrcPath)) {
  const eviewRaw = fs.readFileSync(eviewSrcPath, 'utf8');
  const evMatch = eviewRaw.match(/const\s+VERSION\s*=\s*['"]([^'"]+)['"]/);
  const EV_VERSION = evMatch ? evMatch[1] : '1.0.0';
  const eviewCompact = compactJs(eviewRaw);
  const EV_LIVE_URL = `${LIVE_HOST}/eview.js`;
  const evAutoCode = `(()=>{const s=document.createElement('script');s.src='${EV_LIVE_URL}?t='+Date.now();s.onerror=()=>alert('eView could not reach GitHub Pages. Use the Offline Bookmarklet in install-eview.html.');document.head.appendChild(s);})();`;
  const evAutoUri = 'javascript:' + encodeURIComponent(evAutoCode);
  const evOfflineUri = 'javascript:' + encodeURIComponent(eviewCompact);

  fs.writeFileSync(path.join(dir, 'eview-bookmarklet.txt'), evAutoUri, 'utf8');
  fs.writeFileSync(
    path.join(dir, 'eview-version.json'),
    JSON.stringify({ version: EV_VERSION, updatedAt: new Date().toISOString() }, null, 2) + '\n',
    'utf8'
  );

  const eviewInstallerHtml = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Cdefs%3E%3ClinearGradient id='g' x1='0' y1='0' x2='1' y2='1'%3E%3Cstop offset='0%25' stop-color='%231e3a8a'/%3E%3Cstop offset='100%25' stop-color='%232563eb'/%3E%3C/linearGradient%3E%3C/defs%3E%3Ccircle cx='16' cy='16' r='15' fill='url(%23g)'/%3E%3Cpath d='M6.5 16s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z' fill='none' stroke='%23fff' stroke-width='2.1' stroke-linecap='round' stroke-linejoin='round'/%3E%3Ccircle cx='16' cy='16' r='2.8' fill='none' stroke='%23fff' stroke-width='2.1'/%3E%3C/svg%3E" />
<title>Install eView v${EV_VERSION} — Instant Article Preview for eGain</title>
<style>
  *,*::before,*::after{box-sizing:border-box;}
  body{margin:0;min-height:100vh;background:linear-gradient(180deg,#f8fafc 0%,#eef2f6 100%);color:#0f172a;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Inter,Arial,sans-serif;padding:36px 18px;line-height:1.55;}
  .wrap{max-width:720px;margin:0 auto;}
  .hero{background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;padding:28px 30px;box-shadow:0 12px 32px rgba(15,23,42,0.07);margin-bottom:18px;}
  .brand-row{display:flex;align-items:center;gap:12px;margin-bottom:10px;}
  .orb-demo{width:42px;height:42px;border-radius:999px;background:linear-gradient(135deg,#1e3a8a 0%,#2563eb 100%);display:flex;align-items:center;justify-content:center;color:#ffffff;box-shadow:0 8px 20px rgba(37,99,235,0.3);flex-shrink:0;}
  h1{margin:0;font-size:22px;letter-spacing:-0.02em;color:#0f172a;}
  .ver{font-size:11.5px;font-weight:700;background:#eff6ff;color:#1d4ed8;border:1px solid #bfdbfe;padding:2px 9px;border-radius:999px;margin-left:8px;vertical-align:2px;}
  .lead{margin:6px 0 20px;color:#475569;font-size:14px;}
  .drag-box{background:#f8fafc;border:1.5px dashed #93c5fd;border-radius:12px;padding:22px 18px;text-align:center;}
  .drag-hint{font-size:12.5px;color:#475569;margin-bottom:14px;}
  .bm-btn{display:inline-flex;align-items:center;gap:8px;background:linear-gradient(135deg,#1e3a8a 0%,#2563eb 100%);color:#ffffff;text-decoration:none;font-weight:700;font-size:15px;padding:12px 26px;border-radius:999px;box-shadow:0 10px 24px rgba(37,99,235,0.32);cursor:grab;transition:transform 0.14s ease,box-shadow 0.14s ease;}
  .bm-btn:hover{transform:translateY(-1px);box-shadow:0 14px 28px rgba(37,99,235,0.4);}
  .bm-btn:active{cursor:grabbing;transform:translateY(0);}
  .sub-note{margin-top:12px;font-size:12px;color:#64748b;}
  .card{background:#ffffff;border:1px solid #e2e8f0;border-radius:14px;padding:20px 24px;box-shadow:0 4px 16px rgba(15,23,42,0.04);margin-bottom:16px;}
  .card h2{margin:0 0 10px;font-size:15px;color:#0f172a;}
  ol,ul{margin:0;padding-left:20px;color:#334155;font-size:13.5px;}
  li{margin:7px 0;}
  code{background:#f1f5f9;color:#1e293b;padding:1.5px 6px;border-radius:5px;font-size:12px;}
  .btn-row{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:12px;}
  .copy-btn{background:#2563eb;color:#ffffff;border:none;border-radius:8px;padding:7px 13px;font-size:12px;font-weight:600;cursor:pointer;}
  .copy-btn.secondary{background:#f1f5f9;color:#0f172a;border:1px solid #cbd5e1;}
  .copy-btn:hover{filter:brightness(0.96);}
  .toast{font-size:12px;font-weight:600;color:#047857;}
  details{margin-top:10px;font-size:12.5px;color:#475569;}
  summary{cursor:pointer;font-weight:600;color:#334155;}
</style>
</head>
<body>
  <div class="wrap">
    <div class="hero">
      <div class="brand-row">
        <div class="orb-demo">
          <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7z"/><circle cx="12" cy="12" r="3"/></svg>
        </div>
        <div>
          <h1>eView <span class="ver">v${EV_VERSION}</span></h1>
        </div>
      </div>
      <p class="lead">A lightweight floating preview &amp; live editor orb for eGain Knowledge. Inspect any article side-by-side in VS Code Dark+ HTML + Rendered preview, edit safely with 1-click Apply to eGain — zero installs and auto-updating.</p>
      <div class="drag-box">
        <div class="drag-hint">Drag this button up to your browser's <b>Bookmarks Bar</b> (press <code>Ctrl + Shift + B</code> if hidden):</div>
        <a class="bm-btn" href="${escapeHtmlAttr(evAutoUri)}" onclick="event.preventDefault();alert('Drag this button onto your Bookmarks Bar instead of clicking it here.');">eView</a>
        <div class="sub-note">Auto-updates automatically · Read-only by default · Works on Chrome &amp; Edge</div>
      </div>
    </div>

    <div class="card">
      <h2>How to Use</h2>
      <ol>
        <li><b>Open eGain Knowledge</b> and click any article.</li>
        <li>Click <b>eView</b> in your Bookmarks Bar to show the floating blue eye orb.</li>
        <li><b>Click the orb</b> anytime to open the <b>Live Editor</b> in a new tab (VS Code Dark+ HTML + Rendered preview, Properties, Copy HTML, Download PDF, and Open in eGain).</li>
        <li>Click <b>Edit</b> to unlock both panes for live two-way editing, then click <b>Apply to eGain</b> (with Check-In, Publish, Save Only, or Draft Only — Publish is automatically blocked in Zzz Archive).</li>
        <li><b>Drag the orb</b> anywhere on screen to reposition it. Hover over it and click <code>&times;</code> (or click the bookmarklet again) to hide it.</li>
      </ol>
    </div>

    <div class="card">
      <h2>Manual Setup &amp; Offline Fallback</h2>
      <div class="btn-row">
        <button class="copy-btn" id="ev-copy-auto">Copy Auto-Update Bookmarklet</button>
        <button class="copy-btn secondary" id="ev-copy-off">Copy Offline Bookmarklet</button>
        <span class="toast" id="ev-toast"></span>
      </div>
      <details>
        <summary>Offline Drag Button (if GitHub Pages is ever blocked)</summary>
        <div style="margin-top:10px;">
          <a class="bm-btn" style="padding:8px 18px;font-size:13px;" href="${escapeHtmlAttr(evOfflineUri)}" onclick="event.preventDefault();alert('Drag this button onto your Bookmarks Bar.');">eView (Offline)</a>
        </div>
      </details>
    </div>
  </div>
  <textarea id="ev-raw-auto" style="display:none;">${escapeHtmlAttr(evAutoUri)}</textarea>
  <textarea id="ev-raw-off" style="display:none;">${escapeHtmlAttr(evOfflineUri)}</textarea>
  <script>
    function showEvToast(m){const t=document.getElementById('ev-toast');t.textContent=m;setTimeout(()=>{if(t.textContent===m)t.textContent='';},2400);}
    async function copyEv(id,lbl){const v=document.getElementById(id).value;try{await navigator.clipboard.writeText(v);showEvToast('Copied '+lbl+'!');}catch(e){const ta=document.createElement('textarea');ta.value=v;document.body.appendChild(ta);ta.select();document.execCommand('copy');ta.remove();showEvToast('Copied '+lbl+'!');}}
    document.getElementById('ev-copy-auto').addEventListener('click',()=>copyEv('ev-raw-auto','Auto-Update Bookmarklet'));
    document.getElementById('ev-copy-off').addEventListener('click',()=>copyEv('ev-raw-off','Offline Bookmarklet'));
  </script>
</body>
</html>`;

  fs.writeFileSync(path.join(dir, 'install-eview.html'), eviewInstallerHtml, 'utf8');
  console.log('Built install-eview.html, eview-bookmarklet.txt, and eview-version.json');
  console.log('eView Auto-Update Bookmarklet length:', evAutoUri.length, 'chars (Chrome Sync safe!)');
  console.log('eView Offline Bookmarklet length:', evOfflineUri.length, 'chars');
}
