/**
 * ePilot — eGain Knowledge Hub Automation & Scanner Suite
 * Works in any modern browser (Chrome, Edge, Firefox, Safari) on macOS & Windows.
 *
 * Capabilities:
 * - Scan: Recursively scans folders & articles and exports formatted Excel (.xlsx), HTML, JSON, or Markdown.
 * - Live Tree: Real-time visual folder hierarchy progress during Scan, Actions, and Upload.
 * - Actions: Bulk Check-In All or Publish All with Pause/Resume/Stop.
 * - Update: Load an updated Excel (.xlsx), verify Body HTML vs Body Text, and apply changes back to eGain.
 */
(function () {
  'use strict';

  const VERSION = '9.11.3';
  const LIVE_HOST = 'https://ercv588-dev.github.io/ePilot';
  const LIVE_SCRIPT_URL = `${LIVE_HOST}/epilot.js`;
  const LIVE_VERSION_URL = `${LIVE_HOST}/version.json`;
  const PANEL_ID = 'egain-kb-scanner-panel';
  const TENANT_STORAGE_KEY = 'epilot_egain_tenant_id_v1';

  function detectTenantId() {
    try {
      const saved = localStorage.getItem(TENANT_STORAGE_KEY) || '';
      if (saved) return saved.trim();
    } catch (_) {}
    try {
      const q = new URLSearchParams(location.search).get('tenantId');
      if (q) {
        try { localStorage.setItem(TENANT_STORAGE_KEY, q.trim()); } catch (_) {}
        return q.trim();
      }
    } catch (_) {}
    const scanText = (txt) => {
      if (!txt) return '';
      const m = String(txt).match(/tenantId=([A-Za-z0-9_-]{6,})/i) || String(txt).match(/\b(TM(?:PROD|STAGE|DEV)[A-Za-z0-9]{4,})\b/);
      return m ? m[1] : '';
    };
    try {
      const sTid = sessionStorage.getItem('eg_tenantId');
      if (sTid) { try { localStorage.setItem(TENANT_STORAGE_KEY, sTid.trim()); } catch (_) {} return sTid.trim(); }
      for (let i = 0; i < sessionStorage.length; i++) {
        const hit = scanText(sessionStorage.getItem(sessionStorage.key(i)));
        if (hit) { try { localStorage.setItem(TENANT_STORAGE_KEY, hit); } catch (_) {} return hit; }
      }
      for (let i = 0; i < localStorage.length; i++) {
        const hit = scanText(localStorage.getItem(localStorage.key(i)));
        if (hit) { try { localStorage.setItem(TENANT_STORAGE_KEY, hit); } catch (_) {} return hit; }
      }
    } catch (_) {}
    try {
      const entries = performance.getEntriesByType ? performance.getEntriesByType('resource') : [];
      for (const e of entries) {
        const hit = scanText(e && e.name);
        if (hit) { try { localStorage.setItem(TENANT_STORAGE_KEY, hit); } catch (_) {} return hit; }
      }
    } catch (_) {}
    try {
      const hit = scanText(document.documentElement ? document.documentElement.innerHTML.slice(0, 120000) : '');
      if (hit) { try { localStorage.setItem(TENANT_STORAGE_KEY, hit); } catch (_) {} return hit; }
    } catch (_) {}
    return '';
  }

  function getMediaServerLandingUrl(hash = '') {
    let tid = (typeof mediaState !== 'undefined' && mediaState.auth && mediaState.auth.tenantId) || detectTenantId();
    if (!tid) {
      const entered = window.prompt('Enter your eGain Media Server Tenant ID (saved locally in this browser only):', '');
      if (!entered || !entered.trim()) return '';
      tid = entered.trim();
      try { localStorage.setItem(TENANT_STORAGE_KEY, tid); } catch (_) {}
    }
    const dom = location.hostname || '';
    return `https://apps.egain.services/media-server/web/v2/landing?tenantId=${encodeURIComponent(tid)}&region=NA&domain=${encodeURIComponent(dom)}${hash}`;
  }

  // Always replace any older panel version on click so upgrading bookmarklets takes effect immediately
  const existing = document.getElementById(PANEL_ID);
  if (existing) {
    try {
      if (typeof window.__epilotCleanup === 'function') window.__epilotCleanup();
      else if (window.__egainScanner && window.__egainScanner.state) {
        window.__egainScanner.state.stopRequested = true;
      }
    } catch (_) {}
    existing.remove();
  }

  // ---------- Media Server Bridge Mode (auto-activates on apps.egain.services / Media Server) ----------
  const isMediaServerHost = /apps\.egain\.services$/i.test(location.hostname) || location.pathname.includes('/media-server');
  if (isMediaServerHost) {
    const getMediaServerSession = () => {
      let token = sessionStorage.getItem('eg_token') || '';
      if (!token) {
        for (let i = 0; i < sessionStorage.length; i++) {
          const k = sessionStorage.key(i);
          if (k && /accesstoken/i.test(k)) {
            try {
              const obj = JSON.parse(sessionStorage.getItem(k) || '{}');
              if (obj && obj.secret) { token = obj.secret; break; }
            } catch (_) {}
          }
        }
      }
      const tenantId = sessionStorage.getItem('eg_tenantId') || detectTenantId() || '';
      if (tenantId) { try { localStorage.setItem(TENANT_STORAGE_KEY, tenantId); } catch (_) {} }
      const deptId = sessionStorage.getItem('eg_selectedDepartment') || '999';
      const domain = sessionStorage.getItem('eg_domain') || new URLSearchParams(location.search).get('domain') || '';
      let serviceHost = (sessionStorage.getItem('eg_serviceHost') || 'https://napsapps.egain.services').replace(/\/+$/, '');
      if (!/^https?:\/\//i.test(serviceHost)) serviceHost = `https://${serviceHost}`;
      return { token, tenantId, deptId, domain, serviceHost };
    };

    const inferMediaKind = (name, mime) => {
      const n = String(name || '').toLowerCase();
      const m = String(mime || '').toLowerCase();
      if (m.startsWith('image/') || /\.(png|jpe?g|gif|svg|webp|bmp|ico|tif|tiff)$/i.test(n)) return 'image';
      if (m.includes('pdf') || /\.pdf$/i.test(n)) return 'pdf';
      if (/\.(dwg|dxf|vsd|vsdx)$/i.test(n)) return 'dwg';
      return 'file';
    };

    const inferFallbackMime = (name) => {
      const n = String(name || '').toLowerCase();
      if (n.endsWith('.pdf')) return 'application/pdf';
      if (n.endsWith('.dwg')) return 'application/acad';
      if (n.endsWith('.dxf')) return 'application/dxf';
      if (n.endsWith('.png')) return 'image/png';
      if (n.endsWith('.jpg') || n.endsWith('.jpeg')) return 'image/jpeg';
      if (n.endsWith('.gif')) return 'image/gif';
      if (n.endsWith('.svg')) return 'image/svg+xml';
      if (n.endsWith('.webp')) return 'image/webp';
      if (n.endsWith('.zip')) return 'application/zip';
      return 'application/octet-stream';
    };

    const buildMediaAssetUrl = (asset, tenantId, serviceHost) => {
      const kind = inferMediaKind(asset.name, asset.mimeType);
      if (kind === 'image' && asset.location) {
        return `${serviceHost}/media-server/public/inline/${tenantId}/${asset.location}`;
      }
      const mime = asset.mimeType || inferFallbackMime(asset.name);
      return `${serviceHost}/media-server/v1/asset/${asset.assetId}?mimeType=${encodeURIComponent(mime)}&type=file&display=link`;
    };

    const msPanel = document.createElement('div');
    msPanel.id = PANEL_ID;
    msPanel.style.cssText = [
      'position:fixed', 'top:16px', 'right:16px', 'width:370px', 'max-height:88vh',
      'display:flex', 'flex-direction:column', 'background:#ffffff', 'color:#0f172a',
      'color-scheme:light', 'border:1px solid #cbd5e1', 'border-radius:14px',
      'box-shadow:0 18px 46px rgba(15,23,42,0.18),0 2px 8px rgba(15,23,42,0.08)', 'z-index:2147483647',
      'font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif',
      'font-size:12.5px', 'overflow:hidden'
    ].join(';');

    msPanel.innerHTML = `
      <style>
        #${PANEL_ID} *{box-sizing:border-box;}
        #${PANEL_ID} button{transition:background 0.15s,opacity 0.15s;font-family:inherit;}
        #${PANEL_ID} button:not(:disabled):hover{filter:brightness(0.97);}
        #${PANEL_ID} input[type="checkbox"]{accent-color:#2563eb;width:14px;height:14px;cursor:pointer;margin:0;}
      </style>
      <div id="egs-ms-hdr" style="background:linear-gradient(135deg,#1e3a8a 0%,#2563eb 100%);color:#ffffff;padding:10px 12px 10px 14px;display:flex;justify-content:space-between;align-items:center;cursor:move;user-select:none;">
        <div style="font-weight:700;font-size:13.5px;display:flex;align-items:center;gap:7px;">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" style="flex-shrink:0;"><path d="M21 3L3.5 10.6c-.7.3-.6 1.3.1 1.5l6.8 2.1 2.1 6.8c.2.7 1.2.8 1.5.1L21 3Z" fill="rgba(255,255,255,0.22)" stroke="#ffffff" stroke-width="2" stroke-linejoin="round"/><path d="M20.5 3.5L10.4 13.6" stroke="#ffffff" stroke-width="2" stroke-linecap="round"/></svg>
          <span>ePilot</span>
          <button id="egs-ms-refresh" type="button" title="Click to check &amp; pull latest ePilot update" style="display:inline-flex;align-items:center;font-size:10px;font-weight:700;background:rgba(255,255,255,0.16);color:#ffffff;border:1px solid rgba(255,255,255,0.34);padding:2px 8px;border-radius:999px;cursor:pointer;line-height:1.35;">v${VERSION}</button>
          <span style="font-size:10px;font-weight:700;background:rgba(16,185,129,0.28);color:#ecfdf5;border:1px solid rgba(167,243,208,0.45);padding:1.5px 7px;border-radius:999px;">Media Server</span>
        </div>
        <div style="display:flex;gap:4px;align-items:center;">
          <button id="egs-ms-close" title="Close" style="width:27px;height:27px;border-radius:8px;background:rgba(255,255,255,0.12);border:1px solid rgba(255,255,255,0.2);color:#ffffff;cursor:pointer;font-size:16px;line-height:1;">×</button>
        </div>
      </div>
      <div style="padding:10px 12px;display:flex;flex-direction:column;gap:8px;overflow-y:auto;background:#ffffff;">
        <div style="background:#f8fafc;border:1px solid #cbd5e1;border-radius:10px;padding:7px 10px;display:flex;justify-content:space-between;align-items:center;gap:6px;">
          <div id="egs-ms-status" style="font-size:11.5px;font-weight:600;color:#047857;line-height:1.35;">Connecting...</div>
          <button id="egs-ms-copy-key" style="background:#ffffff;color:#0f172a;border:1px solid #cbd5e1;border-radius:7px;padding:4px 9px;font-size:10.5px;font-weight:600;cursor:pointer;white-space:nowrap;">Copy Key</button>
        </div>

        <div style="background:#f8fafc;border:1px solid #cbd5e1;border-radius:10px;padding:9px 10px;display:flex;flex-direction:column;gap:7px;">
          <div style="font-size:10px;text-transform:uppercase;letter-spacing:0.04em;color:#475569;font-weight:700;">Upload Local Folder to Media Server</div>
          <input type="file" id="egs-ms-dir" webkitdirectory directory multiple style="display:none;" />
          <button id="egs-ms-pick" style="width:100%;background:#ffffff;color:#0f172a;border:1px solid #cbd5e1;border-radius:8px;padding:7px 10px;font-size:12px;font-weight:600;cursor:pointer;">📁 Choose Local Folder (e.g. media_folder)</button>
          <div id="egs-ms-info" style="display:none;border-radius:8px;padding:6px 9px;font-size:11px;line-height:1.35;border:1px solid #34d399;background:#ecfdf5;color:#065f46;font-weight:600;"></div>

          <details style="font-size:11px;color:#475569;">
            <summary style="cursor:pointer;user-select:none;font-weight:600;color:#334155;padding:1px 0;">Options</summary>
            <label style="display:flex;align-items:center;gap:7px;cursor:pointer;margin-top:6px;color:#1e293b;font-size:11.5px;">
              <input type="checkbox" id="egs-ms-skip-ex" checked />
              <span>Skip existing files (uncheck to upload new version)</span>
            </label>
          </details>

          <div style="background:#e2e8f0;height:4px;border-radius:999px;overflow:hidden;flex-shrink:0;">
            <div id="egs-ms-bar" style="height:100%;width:0%;background:linear-gradient(90deg,#2563eb,#059669);transition:width 0.2s ease;"></div>
          </div>

          <div style="display:flex;gap:6px;">
            <button id="egs-ms-upload" disabled style="flex:1;background:linear-gradient(180deg,#2563eb 0%,#1d4ed8 100%);color:#ffffff;border:none;border-radius:8px;padding:8px 10px;font-size:12px;font-weight:600;cursor:pointer;opacity:0.45;">Upload Folder</button>
            <button id="egs-ms-pause" disabled style="background:#fef3c7;color:#92400e;border:1px solid #f59e0b;border-radius:8px;padding:7px 9px;font-size:11.5px;font-weight:600;cursor:pointer;opacity:0.45;">Pause</button>
            <button id="egs-ms-stop" disabled style="background:#ffe4e6;color:#be123c;border:1px solid #fb7185;border-radius:8px;padding:7px 9px;font-size:11.5px;font-weight:600;cursor:pointer;opacity:0.45;">Stop</button>
          </div>

          <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:5px;text-align:center;">
            <div style="background:#ffffff;border:1px solid #cbd5e1;border-radius:8px;padding:5px 3px;">
              <div id="egs-ms-cfold" style="font-weight:700;font-size:13px;color:#2563eb;">0</div>
              <div style="font-size:9.5px;color:#475569;">Folders</div>
            </div>
            <div style="background:#ffffff;border:1px solid #cbd5e1;border-radius:8px;padding:5px 3px;">
              <div id="egs-ms-cup" style="font-weight:700;font-size:13px;color:#059669;">0</div>
              <div style="font-size:9.5px;color:#475569;">Uploaded</div>
            </div>
            <div style="background:#ffffff;border:1px solid #cbd5e1;border-radius:8px;padding:5px 3px;">
              <div id="egs-ms-cskip" style="font-weight:700;font-size:13px;color:#475569;">0</div>
              <div style="font-size:9.5px;color:#475569;">Skipped</div>
            </div>
            <div style="background:#ffffff;border:1px solid #cbd5e1;border-radius:8px;padding:5px 3px;">
              <div id="egs-ms-cerr" style="font-weight:700;font-size:13px;color:#dc2626;">0</div>
              <div style="font-size:9.5px;color:#475569;">Errors</div>
            </div>
          </div>

          <div id="egs-ms-up-status" style="font-size:11px;color:#334155;line-height:1.4;">Choose a local folder (like media_folder) and click Upload Folder.</div>
          <div id="egs-ms-log" style="max-height:150px;overflow-y:auto;border:1px solid #cbd5e1;border-radius:8px;padding:6px;background:#ffffff;font-size:10.5px;display:flex;flex-direction:column;gap:3px;">
            <div style="color:#64748b;text-align:center;padding:8px;">Upload log will appear here.</div>
          </div>
          <button id="egs-ms-reload" style="display:none;width:100%;background:#ecfdf5;color:#065f46;border:1px solid #34d399;border-radius:8px;padding:6px 10px;font-size:11.5px;font-weight:600;cursor:pointer;">Refresh Media Server View</button>
        </div>
      </div>
    `;
    document.body.appendChild(msPanel);

    const msHdr = msPanel.querySelector('#egs-ms-hdr');
    let mDrag = false, mdx = 0, mdy = 0;
    msHdr.addEventListener('mousedown', (e) => {
      if (e.target.closest('button')) return;
      mDrag = true;
      const r = msPanel.getBoundingClientRect();
      mdx = e.clientX - r.left;
      mdy = e.clientY - r.top;
    });
    window.addEventListener('mousemove', (e) => {
      if (!mDrag) return;
      msPanel.style.left = `${Math.max(0, Math.min(window.innerWidth - 60, e.clientX - mdx))}px`;
      msPanel.style.top = `${Math.max(0, Math.min(window.innerHeight - 40, e.clientY - mdy))}px`;
      msPanel.style.right = 'auto';
    });
    window.addEventListener('mouseup', () => { mDrag = false; });

    msPanel.querySelector('#egs-ms-close').addEventListener('click', () => msPanel.remove());
    msPanel.querySelector('#egs-ms-refresh').addEventListener('click', () => {
      const s = document.createElement('script');
      s.src = `${LIVE_SCRIPT_URL}?v=${Date.now()}`;
      document.head.appendChild(s);
    });
    const msStatus = msPanel.querySelector('#egs-ms-status');
    const msCopyBtn = msPanel.querySelector('#egs-ms-copy-key');
    const msDir = msPanel.querySelector('#egs-ms-dir');
    const msPick = msPanel.querySelector('#egs-ms-pick');
    const msInfo = msPanel.querySelector('#egs-ms-info');
    const msIncRoot = msPanel.querySelector('#egs-ms-inc-root');
    const msSkipEx = msPanel.querySelector('#egs-ms-skip-ex');
    const msBar = msPanel.querySelector('#egs-ms-bar');
    const msUploadBtn = msPanel.querySelector('#egs-ms-upload');
    const msPauseBtn = msPanel.querySelector('#egs-ms-pause');
    const msStopBtn = msPanel.querySelector('#egs-ms-stop');
    const msCFold = msPanel.querySelector('#egs-ms-cfold');
    const msCUp = msPanel.querySelector('#egs-ms-cup');
    const msCSkip = msPanel.querySelector('#egs-ms-cskip');
    const msCErr = msPanel.querySelector('#egs-ms-cerr');
    const msUpStatus = msPanel.querySelector('#egs-ms-up-status');
    const msLog = msPanel.querySelector('#egs-ms-log');
    const msReload = msPanel.querySelector('#egs-ms-reload');

    const copySessionKey = async (allowAutoClose = false) => {
      const sess = getMediaServerSession();
      if (!sess.token) {
        msStatus.style.color = '#be123c';
        msStatus.textContent = '⚠️ Sign in to Media Server first';
        return;
      }
      const keyObj = {
        __epilotMediaAuth: true,
        token: sess.token,
        tenantId: sess.tenantId,
        deptId: sess.deptId,
        serviceHost: sess.serviceHost,
        copiedAt: new Date().toISOString(),
      };
      const keyStr = JSON.stringify(keyObj);
      let sentViaOpener = false;
      try {
        if (window.opener && !window.opener.closed) {
          window.opener.postMessage(keyObj, sess.domain ? `https://${sess.domain}` : '*');
          sentViaOpener = true;
        }
      } catch (_) {}
      try { await navigator.clipboard.writeText(keyStr); } catch (_) {
        try {
          const ta = document.createElement('textarea');
          ta.value = keyStr;
          ta.style.cssText = 'position:fixed;opacity:0;left:-9999px;';
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          ta.remove();
        } catch (__) {}
      }
      msStatus.style.color = '#047857';
      msStatus.textContent = sentViaOpener ? '✅ Connected to eGain (ready to upload or link!)' : '✅ Key copied for eGain (ready to upload!)';
      if (msCopyBtn) msCopyBtn.style.display = sentViaOpener ? 'none' : 'inline-flex';
      if (allowAutoClose && sentViaOpener && location.hash === '#epilot-autoconnect') {
        setTimeout(() => { try { window.close(); } catch (_) {} }, 500);
      }
    };

    msCopyBtn.addEventListener('click', () => copySessionKey(false));
    copySessionKey(true);

    // Media Server Folder Uploader State & Helpers
    const msState = { items: [], folderOrder: [], rootName: '', running: false, paused: false, stopReq: false };
    const addMsLog = (icon, txt, color = '#334155') => {
      const row = document.createElement('div');
      row.style.cssText = `color:${color};line-height:1.3;word-break:break-word;`;
      row.textContent = `${icon} ${txt}`;
      const nearBottom = (msLog.scrollHeight - msLog.scrollTop - msLog.clientHeight) <= 28;
      msLog.appendChild(row);
      if (nearBottom) msLog.scrollTop = msLog.scrollHeight;
      if (msLog.__syncMsJump) msLog.__syncMsJump();
    };
    (() => {
      const wrap = document.createElement('div');
      wrap.style.cssText = 'position:relative;';
      msLog.parentNode.insertBefore(wrap, msLog);
      wrap.appendChild(msLog);
      const jb = document.createElement('button');
      jb.type = 'button';
      jb.title = 'Jump to latest log';
      jb.style.cssText = 'display:none;position:absolute;right:12px;bottom:8px;width:26px;height:26px;align-items:center;justify-content:center;background:#2563eb;color:#ffffff;border:none;border-radius:999px;cursor:pointer;box-shadow:0 4px 12px rgba(37,99,235,0.38);padding:0;z-index:5;';
      jb.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><polyline points="19 12 12 19 5 12"/></svg>';
      wrap.appendChild(jb);
      const sync = () => {
        const near = (msLog.scrollHeight - msLog.scrollTop - msLog.clientHeight) <= 28;
        jb.style.display = (msLog.scrollHeight > msLog.clientHeight + 24 && !near) ? 'inline-flex' : 'none';
      };
      msLog.__syncMsJump = sync;
      msLog.addEventListener('scroll', sync, { passive: true });
      jb.addEventListener('click', () => { msLog.scrollTo({ top: msLog.scrollHeight, behavior: 'smooth' }); setTimeout(sync, 120); });
    })();
    const setMsUpStatus = (msg, tone = 'info') => {
      msUpStatus.textContent = msg;
      if (tone === 'done') {
        msUpStatus.style.cssText = 'font-size:12px;font-weight:700;line-height:1.4;padding:8px 10px;border-radius:9px;background:#ecfdf5;border:1px solid #34d399;color:#047857;';
      } else if (tone === 'warn') {
        msUpStatus.style.cssText = 'font-size:12px;font-weight:700;line-height:1.4;padding:8px 10px;border-radius:9px;background:#fffbeb;border:1px solid #f59e0b;color:#b45309;';
      } else if (tone === 'error') {
        msUpStatus.style.cssText = 'font-size:12px;font-weight:700;line-height:1.4;padding:8px 10px;border-radius:9px;background:#fff1f2;border:1px solid #fb7185;color:#be123c;';
      } else {
        msUpStatus.style.cssText = 'font-size:11.5px;font-weight:500;line-height:1.4;padding:0;border-radius:0;background:transparent;border:none;color:#334155;';
      }
    };
    const updateMsBtns = () => {
      const hasItems = msState.items.length > 0;
      msUploadBtn.disabled = msState.running || !hasItems;
      msUploadBtn.style.opacity = (msState.running || !hasItems) ? '0.45' : '1';
      msPauseBtn.disabled = !msState.running;
      msPauseBtn.style.opacity = msState.running ? '1' : '0.45';
      msPauseBtn.textContent = msState.paused ? 'Resume' : 'Pause';
      msPauseBtn.style.background = msState.paused ? '#dcfce7' : '#fef3c7';
      msPauseBtn.style.borderColor = msState.paused ? '#34d399' : '#f59e0b';
      msPauseBtn.style.color = msState.paused ? '#047857' : '#b45309';
      msStopBtn.disabled = !msState.running;
      msStopBtn.style.opacity = msState.running ? '1' : '0.45';
      msPick.disabled = msState.running;
      msPick.style.opacity = msState.running ? '0.5' : '1';
    };

    msPick.addEventListener('click', () => msDir.click());
    msDir.addEventListener('change', (e) => {
      const junk = new Set(['.ds_store', 'thumbs.db', 'desktop.ini']);
      const files = Array.from(e.target.files || []).filter((f) => f.name && !f.name.startsWith('.') && !junk.has(f.name.toLowerCase()));
      if (!files.length) {
        msState.items = [];
        msInfo.style.display = 'none';
        setMsUpStatus('No uploadable files found in that folder.', 'error');
        updateMsBtns();
        e.target.value = '';
        return;
      }
      const folderSet = new Set();
      const items = [];
      let totalBytes = 0;
      for (const f of files) {
        const rel = (f.webkitRelativePath || f.name).replace(/\\/g, '/');
        const segs = rel.split('/').filter(Boolean);
        const fileName = segs.pop();
        const relFolderParts = segs;
        const relFolderKey = relFolderParts.join('/');
        totalBytes += f.size || 0;
        items.push({ relFolderParts, relFolderKey, fileName, file: f });
        let acc = [];
        for (const p of relFolderParts) {
          acc.push(p);
          folderSet.add(acc.join('/'));
        }
      }
      items.sort((a, b) => `${a.relFolderKey}/${a.fileName}`.localeCompare(`${b.relFolderKey}/${b.fileName}`, undefined, { numeric: true }));
      msState.rootName = items[0].relFolderParts[0] || 'Folder';
      msState.items = items;
      msState.folderOrder = Array.from(folderSet).sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b, undefined, { numeric: true }));
      const mb = (totalBytes / (1024 * 1024)).toFixed(1);
      msInfo.style.display = 'block';
      msInfo.innerHTML = `<div style="font-weight:700;">&#9989; ${msState.rootName}</div><div style="opacity:0.9;">${msState.folderOrder.length} folder(s) · ${items.length} file(s) · ${mb} MB</div>`;
      setMsUpStatus(`Ready! Click Upload Folder to upload "${msState.rootName}" to Media Server.`, 'info');
      msBar.style.width = '0%';
      msReload.style.display = 'none';
      updateMsBtns();
      e.target.value = '';
    });

    msPauseBtn.addEventListener('click', () => {
      msState.paused = !msState.paused;
      updateMsBtns();
      setMsUpStatus(msState.paused ? '⏸ Paused. Click Resume to continue.' : 'Resuming upload...', msState.paused ? 'warn' : 'info');
    });
    msStopBtn.addEventListener('click', () => {
      msState.stopReq = true;
      msState.paused = false;
      setMsUpStatus('Stopping after current file...', 'warn');
    });
    msReload.addEventListener('click', () => location.reload());

    msUploadBtn.addEventListener('click', async () => {
      if (msState.running || !msState.items.length) return;
      const sess = getMediaServerSession();
      if (!sess.token) {
        setMsUpStatus('⚠️ Media Server session token not found. Refresh the page and try again.', 'error');
        return;
      }
      const incRoot = true;
      const skipEx = msSkipEx ? msSkipEx.checked : true;
      msState.running = true;
      msState.paused = false;
      msState.stopReq = false;
      msLog.innerHTML = '';
      msReload.style.display = 'none';
      let cFold = 0, cFoldCreated = 0, cUp = 0, cSkip = 0, cErr = 0;
      const syncStats = () => {
        msCFold.textContent = String(cFold);
        msCUp.textContent = String(cUp);
        msCSkip.textContent = String(cSkip);
        msCErr.textContent = String(cErr);
      };
      syncStats();
      updateMsBtns();

      const waitMsPaused = async () => {
        while (msState.paused && !msState.stopReq) await new Promise((r) => setTimeout(r, 150));
      };

      const listChildFolders = async (parentId) => {
        const all = [];
        let lastKey = null;
        for (let g = 0; g < 60; g++) {
          let url = `${sess.serviceHost}/media-server/v1/assets?departmentId=${encodeURIComponent(sess.deptId)}&type=folder`;
          if (parentId) url += `&assetId=${encodeURIComponent(parentId)}`;
          if (lastKey) url += `&lastEvaluatedKey=${encodeURIComponent(typeof lastKey === 'string' ? lastKey : JSON.stringify(lastKey))}`;
          const resp = await fetch(url, { headers: { Authorization: `Bearer ${sess.token}`, Accept: 'application/json' } });
          if (!resp.ok) throw new Error(`List folders failed (${resp.status})`);
          const data = await resp.json();
          const batch = Array.isArray(data) ? data : (data.assets || data.items || data.data || []);
          all.push(...batch);
          lastKey = data && (data.lastEvaluatedKey || data.LastEvaluatedKey || null);
          if (!lastKey || !batch.length) break;
        }
        return all;
      };

      const folderIdCache = new Map();
      folderIdCache.set('', '');

      const ensureRemoteFolder = async (parentId, folderName) => {
        const createUrl = `${sess.serviceHost}/media-server/v1/create/folder?departmentId=${encodeURIComponent(sess.deptId)}`;
        const resp = await fetch(createUrl, {
          method: 'POST',
          headers: { Authorization: `Bearer ${sess.token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ domain: sess.domain, parentAssetId: parentId || '', currentFolderName: folderName }),
        });
        let data = {};
        try { data = await resp.json(); } catch (_) {}
        if (resp.ok && data && data.asset && data.asset.assetId) {
          return { assetId: data.asset.assetId, created: true };
        }
        // Folder already exists (409 or isError) -> look up its assetId under parentId
        const children = await listChildFolders(parentId || '');
        const hit = children.find((f) => (f.name || '').trim().toLowerCase() === folderName.toLowerCase());
        if (hit && hit.assetId) return { assetId: hit.assetId, created: false };
        throw new Error((data && data.message) || `Create folder "${folderName}" failed (${resp.status})`);
      };

      try {
        // Phase 1: Ensure all folders top-down
        const folderPaths = Array.from(new Set(
          msState.folderOrder
            .map((k) => {
              const parts = k.split('/').filter(Boolean);
              return (incRoot ? parts : parts.slice(1)).join('/');
            })
            .filter(Boolean)
        )).sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b, undefined, { numeric: true }));

        setMsUpStatus(`Phase 1/2: Creating ${folderPaths.length} folder(s)...`, 'info');
        for (let i = 0; i < folderPaths.length; i++) {
          if (msState.stopReq) break;
          await waitMsPaused();
          if (msState.stopReq) break;
          const relKey = folderPaths[i];
          const parts = relKey.split('/');
          let curParts = [];
          let parentId = '';
          for (const part of parts) {
            curParts.push(part);
            const key = curParts.join('/');
            if (folderIdCache.has(key)) {
              parentId = folderIdCache.get(key);
              continue;
            }
            const res = await ensureRemoteFolder(parentId, part);
            folderIdCache.set(key, res.assetId);
            parentId = res.assetId;
            cFold++;
            if (res.created) cFoldCreated++;
            syncStats();
            addMsLog(res.created ? '📁' : '📂', `${res.created ? 'Created' : 'Found'} folder: ${key}`, res.created ? '#7dd3fc' : '#94a3b8');
          }
          msBar.style.width = `${Math.min(18, Math.round(((i + 1) / Math.max(1, folderPaths.length)) * 18))}%`;
        }

        // Phase 2: Upload all files in parallel batches of 4 (fast direct S3 PUTs, full pause/stop support)
        const MS_UPLOAD_BATCH = 4;
        let doneCount = 0;
        for (let bStart = 0; bStart < msState.items.length; bStart += MS_UPLOAD_BATCH) {
          if (msState.stopReq) break;
          await waitMsPaused();
          if (msState.stopReq) break;
          const batch = msState.items.slice(bStart, bStart + MS_UPLOAD_BATCH);
          setMsUpStatus(`Uploading (${bStart + 1}–${Math.min(msState.items.length, bStart + batch.length)}/${msState.items.length}): ${batch[0].fileName}`, 'info');
          await Promise.all(batch.map(async (item) => {
            const targetParts = incRoot ? item.relFolderParts : item.relFolderParts.slice(1);
            const folderKey = targetParts.join('/');
            const parentFolderAssetId = folderIdCache.get(folderKey) || '';
            const mimeType = item.file.type || inferFallbackMime(item.fileName);
            try {
              const reqBody = {
                domain: sess.domain,
                parentFolderAssetId,
                assets: [{ name: item.fileName, size: item.file.size, mimeType, type: 'file' }],
              };
              const reqResp = await fetch(`${sess.serviceHost}/media-server/v1/upload/files?departmentId=${encodeURIComponent(sess.deptId)}`, {
                method: 'POST',
                headers: { Authorization: `Bearer ${sess.token}`, 'Content-Type': 'application/json' },
                body: JSON.stringify(reqBody),
              });
              const reqData = await reqResp.json();
              let assetRes = reqData && Array.isArray(reqData.assets) ? reqData.assets[0] : null;
              if (!assetRes) throw new Error((reqData && reqData.message) || `Upload URL request failed (${reqResp.status})`);

              if (assetRes.fileExists) {
                if (skipEx) {
                  cSkip++;
                  addMsLog('⏭️', `Skipped (exists): ${folderKey ? folderKey + '/' : ''}${item.fileName}`, '#94a3b8');
                  return;
                }
                const verResp = await fetch(`${sess.serviceHost}/media-server/v1/upload/files/version?departmentId=${encodeURIComponent(sess.deptId)}`, {
                  method: 'POST',
                  headers: { Authorization: `Bearer ${sess.token}`, 'Content-Type': 'application/json' },
                  body: JSON.stringify(reqBody),
                });
                const verData = await verResp.json();
                assetRes = verData && Array.isArray(verData.assets) ? verData.assets[0] : null;
                if (!assetRes || !assetRes.uploadURL) throw new Error((assetRes && (assetRes.message || assetRes.errorMessage)) || 'Version upload URL failed');
              }

              if (assetRes.isError || !assetRes.uploadURL) {
                throw new Error(assetRes.message || assetRes.errorMessage || 'No presigned uploadURL returned');
              }

              const buf = await item.file.arrayBuffer();
              const putResp = await fetch(assetRes.uploadURL, {
                method: 'PUT',
                headers: { 'Content-Type': mimeType },
                body: buf,
              });
              if (!putResp.ok) throw new Error(`S3 PUT failed (${putResp.status})`);

              cUp++;
              addMsLog('✅', `Uploaded: ${folderKey ? folderKey + '/' : ''}${item.fileName}`, '#047857');
            } catch (err) {
              cErr++;
              addMsLog('⚠️', `Error on ${item.fileName}: ${err.message || err}`, '#be123c');
            } finally {
              doneCount++;
              syncStats();
              msBar.style.width = `${18 + Math.round((doneCount / msState.items.length) * 82)}%`;
            }
          }));
        }

        if (msState.stopReq) {
          setMsUpStatus(`⏸ Stopped · Folders: ${cFold} · Uploaded: ${cUp} · Skipped: ${cSkip} · Errors: ${cErr}`, 'warn');
        } else {
          setMsUpStatus(`${cErr ? '⚠️' : '✅'} Done! Folders: ${cFold} · Uploaded: ${cUp} · Skipped: ${cSkip} · Errors: ${cErr}`, cErr ? 'warn' : 'done');
        }
        msReload.style.display = (cUp > 0 || cFoldCreated > 0) ? 'block' : 'none';
        copySessionKey(false);
      } catch (err) {
        setMsUpStatus(`⚠️ Error: ${err.message || err}`, 'error');
      } finally {
        msState.running = false;
        msState.paused = false;
        updateMsBtns();
      }
    });
    return;
  }
  // Ensure Chrome/Edge/Firefox don't cap the PerformanceResourceTiming buffer at 250 entries during large scans
  try {
    if (performance.setResourceTimingBufferSize) {
      performance.setResourceTimingBufferSize(10000);
    }
  } catch (_) {}

  // Native PerformanceResourceTiming tracker (sees ALL XHR/fetch requests even if axios captured XHR before bookmarklet ran)
  function getRecentApiResources(sincePerfTime) {
    return performance.getEntriesByType('resource').filter(
      (e) =>
        (e.initiatorType === 'xmlhttprequest' || e.initiatorType === 'fetch') &&
        e.startTime >= sincePerfTime - 50
    );
  }

  async function waitForApiSettle(sincePerfTime, matchSubstrings = [], quietMs = 600, maxWaitMs = 10000, earlyExitFn = null) {
    const needles = Array.isArray(matchSubstrings) ? matchSubstrings.filter(Boolean) : [matchSubstrings].filter(Boolean);
    let found = false;
    const waitStart = Date.now();
    while (Date.now() - waitStart < maxWaitMs) {
      if (state.stopRequested) return false;
      if (earlyExitFn && earlyExitFn()) return true;
      const entries = getRecentApiResources(sincePerfTime);
      if (needles.length > 0) {
        if (entries.some((e) => needles.every((n) => e.name.toLowerCase().includes(String(n).toLowerCase())))) {
          found = true;
          break;
        }
        if (Date.now() - waitStart > 2200 && entries.length > 0) {
          found = true;
          break;
        }
        if (Date.now() - waitStart > 2800 && entries.length === 0) break;
      } else {
        if (entries.length > 0) {
          found = true;
          break;
        }
        if (Date.now() - waitStart > 1800) break;
      }
      await sleep(60);
    }

    // Wait for a quiet window where no new XHR/fetch completes for quietMs (exiting immediately if earlyExitFn becomes true)
    let lastCount = getRecentApiResources(sincePerfTime).length;
    let lastChangeAt = Date.now();
    while (Date.now() - lastChangeAt < quietMs) {
      if (state.stopRequested) return found;
      if (earlyExitFn && earlyExitFn()) return true;
      await sleep(70);
      const curCount = getRecentApiResources(sincePerfTime).length;
      if (curCount !== lastCount) {
        lastCount = curCount;
        lastChangeAt = Date.now();
      }
    }
    return found;
  }

  // ---------- Helpers (Background-Proof Web Worker Timer + Web Lock) ----------
  let bgTimerWorker = null;
  let bgTimerFailed = false;
  let bgTimerSeq = 1;
  const bgTimerCbs = new Map();
  function getBgTimerWorker() {
    if (bgTimerFailed) return null;
    if (bgTimerWorker) return bgTimerWorker;
    try {
      const code = 'self.onmessage=function(e){var d=e.data;setTimeout(function(){self.postMessage(d.id);},d.ms);};';
      const blob = new Blob([code], { type: 'application/javascript' });
      const url = URL.createObjectURL(blob);
      const w = new Worker(url);
      w.onmessage = (e) => {
        const cb = bgTimerCbs.get(e.data);
        if (cb) { bgTimerCbs.delete(e.data); cb(); }
      };
      w.onerror = () => {
        bgTimerFailed = true;
        try { w.terminate(); } catch (_) {}
        bgTimerWorker = null;
        for (const cb of bgTimerCbs.values()) { try { cb(); } catch (_) {} }
        bgTimerCbs.clear();
      };
      setTimeout(() => { try { URL.revokeObjectURL(url); } catch (_) {} }, 5000);
      bgTimerWorker = w;
      return w;
    } catch (_) {
      bgTimerFailed = true;
      return null;
    }
  }
  const sleep = (ms) => new Promise((resolve) => {
    const delay = Math.max(0, Number(ms) || 0);
    const w = getBgTimerWorker();
    if (!w) { setTimeout(resolve, delay); return; }
    let settled = false;
    const id = bgTimerSeq++;
    const done = () => {
      if (settled) return;
      settled = true;
      bgTimerCbs.delete(id);
      resolve();
    };
    bgTimerCbs.set(id, done);
    // Fallback main-thread timer in case worker is ever terminated externally
    setTimeout(done, delay + 2500);
    try { w.postMessage({ id, ms: delay }); } catch (_) { done(); }
  });
  let bgLockRelease = null;
  function acquireRunKeepAlive() {
    if (bgLockRelease) return;
    try {
      if (navigator.locks && typeof navigator.locks.request === 'function') {
        navigator.locks.request('epilot-active-run-lock', () => new Promise((r) => { bgLockRelease = r; })).catch(() => {});
      }
    } catch (_) {}
  }
  function releaseRunKeepAlive() {
    if (bgLockRelease) {
      try { bgLockRelease(); } catch (_) {}
      bgLockRelease = null;
    }
  }

  function cleanText(str) {
    return (str || '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function getLevel(tr) {
    if (!tr || !tr.className) return -1;
    const m = tr.className.match(/\blevel-(\d+)\b/);
    return m ? parseInt(m[1], 10) : -1;
  }

  function getFolderRows() {
    return Array.from(document.querySelectorAll('table[data-testid="grid-folders"] tbody tr'));
  }

  function getFolderInfo(tr) {
    if (!tr) return null;
    const level = getLevel(tr);
    const labelEl = tr.querySelector('.listViewForTree .common-ellipses');
    const titleHost =
      tr.querySelector('.listViewForTree > div[title]:not(.expand-icon)') ||
      tr.querySelector('.listViewForTree div[title]:not(.expand-icon):not([role="button"])');
    const name = cleanText(
      (titleHost && titleHost.getAttribute('title')) ||
      (labelEl && labelEl.textContent) ||
      ''
    );
    const expandBtn = tr.querySelector('[role="button"].expand-icon');
    const expandState = expandBtn ? expandBtn.getAttribute('title') : 'Leaf'; // 'Expand' | 'Collapse' | 'Leaf'
    let folderId = '';
    if (expandBtn && expandBtn.id) {
      const m = expandBtn.id.match(/-(?:expand|collapse)-(\d+)-folder-tree-comp/);
      if (m) folderId = m[1];
    }
    return { tr, level, name, expandBtn, expandState, folderId };
  }

  function findLiveFolderRow(folderObj) {
    const rows = getFolderRows();
    // 1. Exact folderId match if known
    if (folderObj.folderId) {
      for (const tr of rows) {
        const info = getFolderInfo(tr);
        if (info.folderId && info.folderId === folderObj.folderId) return tr;
      }
    }
    // Pre-filter by exact folder name so we ONLY compute full paths for the 1-2 matching rows (O(N) instead of O(N^2) in huge folders like Power Management!)
    const targetName = folderObj.name || (folderObj.path ? folderObj.path.split(' > ').pop() : '');
    // 2. Exact full path match + 2b. Virtual-scroll suffix match (single pass over name-matched candidates)
    if (folderObj.path) {
      const suffixHits = [];
      for (let i = 0; i < rows.length; i++) {
        const tr = rows[i];
        const info = getFolderInfo(tr);
        if (targetName && info.name !== targetName) continue;
        const trPath = computeFolderPath(tr, rows, i);
        if (trPath === folderObj.path) return tr;
        if (trPath && folderObj.path.endsWith(' > ' + trPath)) {
          suffixHits.push({ tr, segs: trPath.split(' > ').length });
        }
      }
      if (suffixHits.length > 0) {
        suffixHits.sort((a, b) => b.segs - a.segs);
        const bestSegs = suffixHits[0].segs;
        const bestMatches = suffixHits.filter((h) => h.segs === bestSegs);
        if (bestMatches.length === 1 && (bestSegs >= 2 || folderObj.path.split(' > ').length <= 2)) {
          return bestMatches[0].tr;
        }
      }
    }
    // 3. Fallback: level + name match
    if (typeof folderObj.level === 'number' && folderObj.level >= 0) {
      for (const tr of rows) {
        const info = getFolderInfo(tr);
        if (info.level === folderObj.level && info.name === folderObj.name) return tr;
      }
    }
    return null;
  }

  function getSelectedFolderRow() {
    return document.querySelector('table[data-testid="grid-folders"] tbody tr.selected-table-row');
  }

  function computeFolderPath(targetTr, cachedRows = null, cachedIdx = -1) {
    const rows = cachedRows || getFolderRows();
    const idx = cachedIdx >= 0 ? cachedIdx : rows.indexOf(targetTr);
    if (idx === -1) return '';
    const info = getFolderInfo(targetTr);
    const parts = [info.name];
    let wantLevel = info.level - 1;
    for (let i = idx - 1; i >= 0 && wantLevel >= 0; i--) {
      const rInfo = getFolderInfo(rows[i]);
      if (rInfo.level === wantLevel) {
        parts.unshift(rInfo.name);
        wantLevel--;
      }
    }
    return parts.join(' > ');
  }

  function parseFolderIdFromUrl() {
    const m = window.location.pathname.match(/\/folder\/(\d+)/);
    return m ? m[1] : '';
  }

  function parseArticleIdFromUrl() {
    const m = window.location.pathname.match(/\/article\/(\d+)/);
    return m ? m[1] : '';
  }

  function formatDuration(ms) {
    const sec = Math.floor(ms / 1000);
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return m > 0 ? `${m}m ${s}s` : `${s}s`;
  }

  function sanitizeFilename(name) {
    return (name || 'egain-export')
      .replace(/[<>:"/\\|?*\x00-\x1F]+/g, '_')
      .replace(/\s+/g, '_')
      .replace(/_+/g, '_')
      .slice(0, 80);
  }

  function timestampSlug() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`;
  }

  function triggerDownload(content, filename, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 500);
  }

  // ---------- Scanner State ----------
  const state = {
    running: false,
    paused: false,
    stopRequested: false,
    stoppedMidScan: false,
    resumeIndex: 0,
    seenArticleKeys: new Set(),
    startedAt: 0,
    rootName: '',
    rootPath: '',
    folders: [],
    articles: [],
    errors: [],
    editorCss: '',
    editorLinks: [],
    stats: {
      foldersTotal: 0,
      foldersDone: 0,
      articlesDone: 0,
      emptyArticles: 0,
      checkedOutArticles: 0,
    },
  };

  async function waitWhilePaused() {
    while (state.paused && !state.stopRequested) {
      await sleep(200);
    }
  }

  async function waitFor(predicate, timeoutMs = 10000, intervalMs = 120) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (state.stopRequested) return false;
      try {
        const res = predicate();
        if (res) return res;
      } catch (_) {}
      await sleep(intervalMs);
    }
    return false;
  }

  // ---------- Tree Expansion ----------
  async function expandSubtree(rootTr) {
    const rootInfo = getFolderInfo(rootTr);
    const rootLevel = rootInfo.level;
    const rootFolderObj = {
      name: rootInfo.name,
      level: rootInfo.level,
      path: computeFolderPath(rootTr),
      folderId: rootInfo.folderId || parseFolderIdFromUrl(),
    };

    // Expand root if collapsed
    if (rootInfo.expandBtn && rootInfo.expandState === 'Expand') {
      rootInfo.tr.scrollIntoView({ block: 'nearest' });
      rootInfo.expandBtn.click();
      await waitFor(() => {
        const cur = findLiveFolderRow(rootFolderObj);
        const btn = cur && cur.querySelector('[role="button"].expand-icon');
        return btn && btn.getAttribute('title') === 'Collapse';
      }, 8000, 60);
      await sleep(80);
    }

    // Iteratively expand any collapsed descendant
    let expandedSomething = true;
    let safetyPasses = 0;
    while (expandedSomething && safetyPasses < 100 && !state.stopRequested) {
      await waitWhilePaused();
      expandedSomething = false;
      safetyPasses++;

      const rows = getFolderRows();
      const liveRoot = findLiveFolderRow(rootFolderObj);
      const rootIdx = liveRoot ? rows.indexOf(liveRoot) : -1;
      if (rootIdx === -1) break;

      for (let i = rootIdx + 1; i < rows.length; i++) {
        if (state.stopRequested) break;
        const rInfo = getFolderInfo(rows[i]);
        if (rInfo.level <= rootLevel) break;

        if (rInfo.expandBtn && rInfo.expandState === 'Expand') {
          const targetObj = {
            name: rInfo.name,
            level: rInfo.level,
            path: computeFolderPath(rows[i]),
            folderId: rInfo.folderId,
          };
          setStatus(`Expanding folder: ${rInfo.name}...`);
          rInfo.tr.scrollIntoView({ block: 'nearest' });
          rInfo.expandBtn.click();
          await waitFor(() => {
            const cur = findLiveFolderRow(targetObj);
            const btn = cur && cur.querySelector('[role="button"].expand-icon');
            return btn && btn.getAttribute('title') === 'Collapse';
          }, 8000, 60);
          await sleep(80);
          expandedSomething = true;
          break; // Re-read rows since DOM updated
        }
      }
    }

    // Collect full subtree in order (store stable identifiers, not DOM nodes)
    const finalRows = getFolderRows();
    const liveRoot = findLiveFolderRow(rootFolderObj);
    const finalRootIdx = liveRoot ? finalRows.indexOf(liveRoot) : -1;
    if (finalRootIdx === -1) return [];

    const collected = [];
    for (let i = finalRootIdx; i < finalRows.length; i++) {
      const rInfo = getFolderInfo(finalRows[i]);
      if (i > finalRootIdx && rInfo.level <= rootLevel) break;
      collected.push({
        name: rInfo.name,
        level: rInfo.level,
        relativeDepth: rInfo.level - rootLevel,
        path: computeFolderPath(finalRows[i]),
        folderId: rInfo.folderId || '',
        isLeaf: rInfo.expandState === 'Leaf',
        articleCount: 0,
        articleTotal: 0,
        status: 'pending',
        currentArticle: '',
      });
    }
    return collected;
  }

  // ---------- Folder Selection & Article List ----------
  function getArticleRows() {
    return Array.from(
      document.querySelectorAll('table#table-article_list tbody[data-testid="grid-body-articles"] tr')
    ).filter((tr) => tr.querySelector('.article-name, [data-testid^="label-articles-alternate-id-"]'));
  }

  function isArticleListEmpty() {
    const tbody = document.querySelector('tbody[data-testid="grid-body-articles"]');
    if (!tbody) return false;
    return tbody.querySelectorAll('tr').length === 0 && tbody.textContent.includes('No article to display');
  }

  function getPaginationInfo() {
    const input = document.querySelector('#in-eg-paginator-pg-no, [data-testid="text-input-field-articles-current-page"]');
    const totalEl = document.querySelector('[data-testid="label-articles-total-pages"]');
    const nextBtn = document.querySelector('a#ic-eg-paginator-next-page-articles, [data-testid="button-articles-next-page"]');
    const current = input ? parseInt(input.value, 10) || 1 : 1;
    let total = 1;
    if (totalEl) {
      const m = totalEl.textContent.match(/(\d+)/);
      if (m) total = parseInt(m[1], 10) || 1;
    }
    return { current, total, nextBtn };
  }

  function getArticleListSignature() {
    if (isArticleListEmpty()) return '__EMPTY__';
    const rows = getArticleRows();
    if (rows.length === 0) return '__LOADING__';
    return rows
      .map((tr) => {
        const m = parseArticleRowMetadata(tr);
        return `${m.articleId}|${m.title}`;
      })
      .join('||');
  }

  function hasVisibleLoader(root) {
    const scope = root || document;
    const loaders = scope.querySelectorAll('.spinner, .loading, [role="progressbar"], [aria-busy="true"], [class*="loader" i]');
    for (const el of loaders) {
      const style = window.getComputedStyle(el);
      if (style.display !== 'none' && style.visibility !== 'hidden' && el.offsetParent !== null) {
        return true;
      }
    }
    return false;
  }

  async function selectFolderAndWait(folderObj, forceClick = false) {
    const prevFolderId = parseFolderIdFromUrl();
    const prevSig = getArticleListSignature();
    const prevRowKeys = new Set(
      getArticleRows()
        .map((tr) => {
          const m = parseArticleRowMetadata(tr);
          return m.articleId || m.title || '';
        })
        .filter(Boolean)
    );
    const clickPerfTime = performance.now();

    let liveTr = findLiveFolderRow(folderObj);
    if (!liveTr && folderObj && folderObj.path) {
      // Auto-recover: expand ancestor chain, and if still missing, click Folders Refresh + collapse/re-expand parent
      if (typeof ensureAncestorChainExpanded === 'function') {
        await ensureAncestorChainExpanded(folderObj.path);
        liveTr = await waitFor(() => findLiveFolderRow(folderObj), 3000, 100);
      }
      if (!liveTr && folderObj.path.includes(' > ')) {
        const leftRefresh = Array.from(document.querySelectorAll('[data-testid*="refresh" i], [title*="Refresh" i], [aria-label*="Refresh" i]')).find((el) => {
          if (panel.contains(el) || typeof isElVisible !== 'function' || !isElVisible(el)) return false;
          const r = el.getBoundingClientRect();
          return r.left < 520;
        });
        if (leftRefresh) {
          leftRefresh.click();
          await sleep(1000);
        }
        const parts = folderObj.path.split(' > ');
        parts.pop(); // immediate parent path
        const parentPath = parts.join(' > ');
        const parentName = parts[parts.length - 1];
        const parentRow = findLiveFolderRow({ name: parentName, path: parentPath, level: -1, folderId: '' });
        if (parentRow) {
          const pInfo = getFolderInfo(parentRow);
          if (pInfo.expandBtn && pInfo.expandState === 'Collapse') {
            pInfo.expandBtn.click();
            await sleep(500);
          }
        }
        if (typeof ensureAncestorChainExpanded === 'function') {
          await ensureAncestorChainExpanded(parentPath);
        }
        liveTr = await waitFor(() => findLiveFolderRow(folderObj), 6000, 120);
      }
    }
    if (!liveTr && folderObj && folderObj.folderId && /\/folder\/\d+/i.test(window.location.pathname)) {
      // Direct SPA route fallback when folderId is already known from creation
      const nextPath = window.location.pathname.replace(/\/folder\/\d+/i, `/folder/${folderObj.folderId}`);
      if (nextPath !== window.location.pathname) {
        window.history.pushState({}, '', nextPath + window.location.search);
        window.dispatchEvent(new PopStateEvent('popstate'));
        await waitFor(() => parseFolderIdFromUrl() === folderObj.folderId, 5000, 100);
        await waitForApiSettle(clickPerfTime, [], 350, 3500);
        await sleep(300);
      }
      return;
    }
    if (!liveTr) {
      throw new Error(`Could not locate folder row in DOM: ${folderObj.path}`);
    }

    liveTr.scrollIntoView({ block: 'nearest' });
    await sleep(40);

    const urlMatchesTarget = Boolean(folderObj.folderId && prevFolderId && folderObj.folderId === prevFolderId);
    const alreadySelected = !forceClick && liveTr.classList.contains('selected-table-row') && (!folderObj.folderId || urlMatchesTarget);
    if (!alreadySelected) {
      const clickTarget =
        liveTr.querySelector('.listViewForTree .common-ellipses') ||
        liveTr.querySelector('.listViewForTree > div[title]:not(.expand-icon)') ||
        liveTr.querySelector('td.listViewForTreeContainer') ||
        liveTr;

      clickTarget.click();

      let selected = await waitFor(() => {
        if (typeof tryClickModifiedFormYesNow === 'function') tryClickModifiedFormYesNow();
        const cur = findLiveFolderRow(folderObj);
        return cur && cur.classList.contains('selected-table-row');
      }, 3500, 50);

      // Retry click on the <td> cell if the inner span didn't trigger selection
      if (!selected) {
        liveTr = findLiveFolderRow(folderObj);
        const td = liveTr && (liveTr.querySelector('td.listViewForTreeContainer') || liveTr);
        if (td) td.click();
        selected = await waitFor(() => {
          const cur = findLiveFolderRow(folderObj);
          return cur && cur.classList.contains('selected-table-row');
        }, 3500, 50);
      }

      if (!selected) {
        throw new Error(`Failed to select folder: ${folderObj.path}`);
      }

      // Wait for URL folder ID to change
      await waitFor(() => {
        const curId = parseFolderIdFromUrl();
        return curId && curId !== prevFolderId;
      }, 5000, 50);

      const newFolderId = parseFolderIdFromUrl() || folderObj.folderId || '';
      const articleListWrap = document.querySelector('div.article_list_css') || document;

      const hasNoOverlapWithPrev = () => {
        if (prevRowKeys.size === 0) return true;
        if (isArticleListEmpty()) return true;
        const curRows = getArticleRows();
        if (!curRows.length) return false;
        return curRows.every((tr) => {
          const m = parseArticleRowMetadata(tr);
          const k = m.articleId || m.title || '';
          return !k || !prevRowKeys.has(k);
        });
      };

      const hasNewRowsNow = () => {
        const curSig = getArticleListSignature();
        return (
          curSig !== '__LOADING__' &&
          curSig !== '__EMPTY__' &&
          curSig !== prevSig &&
          hasNoOverlapWithPrev() &&
          !hasVisibleLoader(articleListWrap)
        );
      };

      const quietWait = 750;
      const emptyExtraWait = 2000;

      const hasFolderArticleXhrDone = () => {
        if (!newFolderId) return false;
        return getRecentApiResources(clickPerfTime).some((e) => {
          const nm = String(e.name || '').toLowerCase();
          return nm.includes(String(newFolderId).toLowerCase()) && (nm.includes('article') || nm.includes('content')) && e.responseEnd > 0;
        });
      };

      await waitForApiSettle(clickPerfTime, [newFolderId, 'article'], quietWait, 12000, hasNewRowsNow);

      // If previous folder had articles, ensure the DOM list actually updated away from prevSig with zero leftover rows
      if (prevSig !== '__EMPTY__' && prevSig !== '__LOADING__') {
        await waitFor(() => {
          const curSig = getArticleListSignature();
          return curSig !== '__LOADING__' && curSig !== prevSig && (hasNoOverlapWithPrev() || hasFolderArticleXhrDone()) && !hasVisibleLoader(articleListWrap);
        }, 8000, 60);
      } else {
        await waitFor(() => !hasVisibleLoader(articleListWrap), 6000, 60);
        // When moving from an empty folder to another folder, wait until either real rows appear OR the target folder's article XHR completes and empty holds steady
        if (isArticleListEmpty()) {
          await waitFor(() => hasNewRowsNow() || hasFolderArticleXhrDone(), emptyExtraWait, 60);
          if (isArticleListEmpty()) {
            await sleep(350);
            if (!hasNewRowsNow()) await waitFor(hasNewRowsNow, 500, 60);
          }
        }
      }

      // Require 2 consecutive identical article-list signatures 160ms apart so React has finished rendering
      let stableSig = getArticleListSignature();
      for (let st = 0; st < 8; st++) {
        await sleep(160);
        const nextSig = getArticleListSignature();
        if (nextSig === stableSig && nextSig !== '__LOADING__' && !hasVisibleLoader(articleListWrap)) break;
        stableSig = nextSig;
      }
    }

    // Final check: wait for either real article rows or "No article to display"
    await waitFor(() => isArticleListEmpty() || getArticleRows().length > 0, 6000, 60);

    // Always capture the live folder ID from the URL
    const urlFolderId = parseFolderIdFromUrl();
    if (urlFolderId) {
      folderObj.folderId = urlFolderId;
    }
  }

  function parseArticleRowMetadata(tr) {
    const nameEl = tr.querySelector('.article-name, [data-testid^="label-articles-article-name-"]');
    const altIdEl = tr.querySelector('[data-testid^="label-articles-alternate-id-"]');
    const checkedOutEl = tr.querySelector('[data-testid^="label-articles-article-checked-out-by-"], [title*="Checked out" i], [aria-label*="Checked out" i]');
    const availEl = tr.querySelector('span[data-testid^="label-articles-article-available-"]');
    const modByEl = tr.querySelector('[data-testid^="label-articles-article-last-modified-by-"]');
    const modDateEl = tr.querySelector('span.list-time-cell, [data-testid^="label-articles-last-modified-date-"]');

    const checkedOutTitle = checkedOutEl ? checkedOutEl.getAttribute('title') || 'Checked out' : '';
    const checkedOutBy = checkedOutTitle.replace(/^Checked out by\s*/i, '').trim();

    return {
      clickEl: nameEl || tr.querySelector('.article-list-tile-row') || tr,
      title: cleanText(nameEl ? nameEl.textContent : ''),
      articleId: cleanText(altIdEl ? altIdEl.textContent : ''),
      isCheckedOut: Boolean(checkedOutEl),
      checkedOutBy,
      isAvailable: Boolean(availEl),
      listModifiedBy: cleanText(modByEl ? modByEl.textContent : ''),
      listModifiedDate: cleanText(modDateEl ? modDateEl.textContent : ''),
    };
  }

  function captureEditorStyles(doc) {
    if (!doc) return;
    try {
      const links = [];
      for (const lnk of Array.from(doc.querySelectorAll('link[rel="stylesheet"][href]'))) {
        if (lnk.href && !links.includes(lnk.href)) links.push(lnk.href);
      }
      if (links.length && !state.editorLinks.length) state.editorLinks = links;
      if (!state.editorCss) {
        const parts = [];
        for (const sheet of Array.from(doc.styleSheets || [])) {
          try {
            if (sheet.cssRules) {
              for (const rule of Array.from(sheet.cssRules)) parts.push(rule.cssText);
            }
          } catch (_) {}
        }
        for (const st of Array.from(doc.querySelectorAll('style'))) {
          if (st.textContent) parts.push(st.textContent);
        }
        if (parts.length) state.editorCss = parts.join('\n');
      }
    } catch (_) {}
  }

  // ---------- Article Preview / Body Extraction ----------
  async function openAndExtractArticle(rowMeta) {
    const prevArticleId = parseArticleIdFromUrl();
    const prevIframe = document.querySelector('iframe.cke_wysiwyg_frame');
    const prevIframeTitle = prevIframe ? prevIframe.getAttribute('title') || '' : '';
    const prevBodyHtml =
      prevIframe && prevIframe.contentDocument && prevIframe.contentDocument.body
        ? (prevIframe.contentDocument.body.innerHTML || '').trim()
        : '';
    const clickPerfTime = performance.now();

    const readLiveIframeHtml = () => {
      const f = document.querySelector('iframe.cke_wysiwyg_frame');
      if (f && f.contentDocument && f.contentDocument.body) {
        return (f.contentDocument.body.innerHTML || '').trim();
      }
      const ta = document.querySelector('textarea.cke_source');
      return ta ? (ta.value || '').trim() : '';
    };

    rowMeta.clickEl.scrollIntoView({ block: 'nearest' });
    rowMeta.clickEl.click();

    // 1. Wait until the NEW article's header/URL and CKEditor iframe mount with its exact ID
    await waitFor(() => {
      // If eGain popped "The form has been modified..." on navigation, click Yes immediately so navigation proceeds
      if (typeof tryClickModifiedFormYesNow === 'function') tryClickModifiedFormYesNow();
      const curArtId = parseArticleIdFromUrl();
      const titleEl = document.querySelector('.article-name-component_input-span');
      const shownTitle = titleEl ? cleanText(titleEl.getAttribute('title') || titleEl.textContent) : '';
      const iframe = document.querySelector('iframe.cke_wysiwyg_frame');
      const iframeTitle = iframe ? iframe.getAttribute('title') || '' : '';

      const idChanged = curArtId && curArtId !== prevArticleId;
      const titleMatches = shownTitle && shownTitle === rowMeta.title;
      const iframeReady =
        iframe &&
        iframe.contentDocument &&
        iframe.contentDocument.body &&
        (curArtId ? iframeTitle.includes(curArtId) : iframeTitle !== prevIframeTitle || titleMatches);

      return (idChanged || titleMatches) && iframeReady;
    }, 8000, 50);

    const switchedArticle = Boolean(parseArticleIdFromUrl() && parseArticleIdFromUrl() !== prevArticleId);

    // 2. CRITICAL: Never read the previous article's stale HTML while CKEditor is still loading the new article!
    if (switchedArticle && prevBodyHtml.length > 0) {
      const bodyTransitioned = await waitFor(() => {
        const curHtml = readLiveIframeHtml();
        return curHtml !== prevBodyHtml;
      }, 5000, 50);
      if (!bodyTransitioned) {
        await waitForApiSettle(clickPerfTime, [parseArticleIdFromUrl()], 400, 4000);
      }
    }

    // 3. Wait for the new article's body HTML to populate (exits immediately once non-empty & not stale; caps at 1.5s for genuinely empty drafts)
    await waitFor(() => {
      const html = readLiveIframeHtml();
      const nonEmpty = html.length > 0 && html !== '<p><br></p>' && html !== '<p></p>' && html !== '<br>';
      if (!nonEmpty) return false;
      if (switchedArticle && prevBodyHtml.length > 0 && html === prevBodyHtml) return false;
      return true;
    }, 1500, 50);

    // 4. Confirm DOM body has settled (two identical readings 80ms apart)
    let snap1 = readLiveIframeHtml();
    await sleep(80);
    let snap2 = readLiveIframeHtml();
    if (snap1 !== snap2) {
      await sleep(160);
    }

    const url = window.location.href;
    const numericId = parseArticleIdFromUrl();

    // Stage & availability badges
    const stageEl = document.querySelector('[data-testid="button-article-stage"] #article-workflow-stage .article_stage');
    const availBadgeEl = document.querySelector('[data-testid="button-article-stage"] .availability-badge');
    const stage = cleanText((stageEl && (stageEl.getAttribute('title') || stageEl.textContent)) || '');
    const availabilityBadge = cleanText((availBadgeEl && (availBadgeEl.getAttribute('title') || availBadgeEl.textContent)) || '');

    // Properties panel
    const propModByEl = document.querySelector('#summary-last-modified-by, [data-testid="label-article-properties-additional-details-last-modified-by-value"]');
    const propModOnEl = document.querySelector('#summary-last-modified-on, [data-testid="label-article-properties-additional-details-last-modified-on-value"]');
    const propLangEl = document.querySelector('#summary-language, [data-testid="label-article-properties-additional-details-language-value"]');
    const availDateEl = document.querySelector('[data-testid="label-article-publishing-dates-availability-date-value"]');
    const artTypeEl = document.querySelector('[data-testid="label-article-article-type-value"]');

    let aiInstantAnswer = '';
    const aiQuestionEl = document.querySelector('[data-testid="label-article-ai-value"]');
    if (aiQuestionEl && aiQuestionEl.parentElement) {
      const siblingVal = aiQuestionEl.parentElement.querySelector('div.d-focus[title]');
      aiInstantAnswer = cleanText((siblingVal && (siblingVal.getAttribute('title') || siblingVal.textContent)) || '');
    }

    // Custom attributes
    const attrTitles = Array.from(document.querySelectorAll('[data-testid="label-article-custom-attribute-title"]'));
    const attrValues = Array.from(document.querySelectorAll('[data-testid="label-article-custom-attribute-value"]'));
    const customAttrs = [];
    for (let i = 0; i < Math.max(attrTitles.length, attrValues.length); i++) {
      const k = cleanText(attrTitles[i] ? attrTitles[i].textContent : '');
      const v = cleanText(attrValues[i] ? attrValues[i].textContent : '');
      if (k || v) customAttrs.push(`${k}: ${v}`);
    }

    // Body HTML & Text from same-origin CKEditor iframe
    let bodyHtml = '';
    let bodyText = '';
    let imageCount = 0;
    let linkCount = 0;
    let tableCount = 0;
    let editorMode = 'unknown';

    const iframe = document.querySelector('iframe.cke_wysiwyg_frame');
    if (iframe && iframe.contentDocument && iframe.contentDocument.body) {
      const doc = iframe.contentDocument;
      captureEditorStyles(doc);
      const body = doc.body;
      editorMode = body.getAttribute('contenteditable') === 'true' ? 'draft-editor' : 'read-only-preview';
      bodyHtml = (body.innerHTML || '').trim();
      bodyText = (body.innerText || '').replace(/\u00a0/g, ' ').trim();
      imageCount = body.querySelectorAll('img').length;
      linkCount = body.querySelectorAll('a[href]').length;
      tableCount = body.querySelectorAll('table').length;
    } else {
      // Fallback: check if CKEditor is in raw Source mode
      const sourceArea = document.querySelector('textarea.cke_source');
      if (sourceArea) {
        editorMode = 'source-mode';
        bodyHtml = (sourceArea.value || '').trim();
        const tmp = document.createElement('div');
        tmp.innerHTML = bodyHtml;
        bodyText = (tmp.innerText || tmp.textContent || '').trim();
        imageCount = tmp.querySelectorAll('img').length;
        linkCount = tmp.querySelectorAll('a[href]').length;
        tableCount = tmp.querySelectorAll('table').length;
      }
    }

    const words = bodyText ? bodyText.split(/\s+/).filter(Boolean).length : 0;
    const isEmpty = words === 0 && imageCount === 0 && tableCount === 0;

    return {
      url,
      numericId,
      stage: stage || (rowMeta.isCheckedOut ? 'Draft' : rowMeta.isAvailable ? 'Published' : ''),
      availabilityBadge,
      editorMode,
      lastModifiedBy: cleanText(propModByEl ? propModByEl.textContent : '') || rowMeta.listModifiedBy,
      lastModifiedOn: cleanText(propModOnEl ? propModOnEl.textContent : '') || rowMeta.listModifiedDate,
      language: cleanText(propLangEl ? propLangEl.textContent : ''),
      availabilityDate: cleanText(availDateEl ? availDateEl.textContent : ''),
      articleType: cleanText(artTypeEl ? artTypeEl.textContent : ''),
      aiInstantAnswer,
      customAttributes: customAttrs.join(' | '),
      wordCount: words,
      isEmpty,
      imageCount,
      linkCount,
      tableCount,
      bodyText,
      bodyHtml,
    };
  }

  // ---------- eGain Same-Origin REST API Engine (v7.5.3 — Clean OrigFetch + Auto-Captured Auth Headers) ----------
  const capturedEgainApiHeaders = (window.__epilotCapturedApiHeaders = window.__epilotCapturedApiHeaders || {});
  const rawFetch = window.__epilotOrigFetch || (window.__epilotOrigFetch = window.fetch.bind(window));
  const isEgainAuthHeaderName = (k) => /^(x-egain-session|authorization|x-xsrf-token|x-egain-csrf-token)$/i.test(String(k || '').trim());
  const storeCapturedAuthHeader = (k, v) => {
    const lk = String(k || '').trim().toLowerCase();
    if (!lk || !isEgainAuthHeaderName(lk) || v == null || v === '') return;
    // Remove any differently-cased duplicate before storing
    for (const ek of Object.keys(capturedEgainApiHeaders)) {
      if (ek.toLowerCase() === lk && ek !== k) delete capturedEgainApiHeaders[ek];
    }
    capturedEgainApiHeaders[k] = String(v);
  };
  if (window.__epilotNetHookVer !== 7) {
    window.__epilotNetHookVer = 7;
    for (const ek of Object.keys(capturedEgainApiHeaders)) delete capturedEgainApiHeaders[ek];
    const isWsPath = (u) => {
      const s = String(u || '').trim();
      if (!s) return false;
      if (/^https?:\/\//i.test(s) && !s.startsWith(location.origin + '/')) return false;
      return s.toLowerCase().indexOf('ws/v') >= 0;
    };
    const storeWsHeader = (k, v) => {
      const lk = String(k || '').trim().toLowerCase();
      if (!lk || lk === 'content-type' || lk === 'content-length' || lk === 'accept' || v == null || v === '') return;
      for (const ek of Object.keys(capturedEgainApiHeaders)) {
        if (ek.toLowerCase() === lk && ek !== k) delete capturedEgainApiHeaders[ek];
      }
      capturedEgainApiHeaders[k] = String(v);
    };
    try {
      const origOpen = window.__epilotOrigXhrOpen || (window.__epilotOrigXhrOpen = XMLHttpRequest.prototype.open);
      const origSetHdr = window.__epilotOrigXhrSetHdr || (window.__epilotOrigXhrSetHdr = XMLHttpRequest.prototype.setRequestHeader);
      XMLHttpRequest.prototype.open = function (method, url) {
        this.__epUrl = String(url || '');
        return origOpen.apply(this, arguments);
      };
      XMLHttpRequest.prototype.setRequestHeader = function (k, v) {
        if (isWsPath(this.__epUrl)) {
          storeWsHeader(k, v);
        }
        return origSetHdr.apply(this, arguments);
      };
    } catch (_) {}
    try {
      const captureHdrs = (hdrs, url) => {
        if (!hdrs || !isWsPath(url)) return;
        const entries = hdrs instanceof Headers
          ? Array.from(hdrs.entries())
          : (Array.isArray(hdrs) ? hdrs : Object.entries(hdrs));
        for (const [k, v] of entries) {
          storeWsHeader(k, v);
        }
      };
      window.fetch = function (input, init) {
        try {
          if (!(init && init.__epilotInternal)) {
            const url = typeof input === 'string' ? input : (input && input.url) || '';
            if (input && typeof input === 'object' && input.headers) captureHdrs(input.headers, url);
            if (init && init.headers) captureHdrs(init.headers, url);
          }
        } catch (_) {}
        return rawFetch(input, init);
      };
    } catch (_) {}
  }

  function unquoteSessionVal(val) {
    const s = String(val || '').trim();
    if (s.startsWith('"') && s.endsWith('"')) {
      try { return JSON.parse(s); } catch (_) { return s.slice(1, -1); }
    }
    return s;
  }

  function hasCapturedAuthHeader() {
    return Object.keys(capturedEgainApiHeaders).length > 0;
  }

  let activeApiAuthMode = 'auto';
  function getEgainApiHeaders(mode = activeApiAuthMode) {
    const h = { Accept: 'application/json', 'x-egain-error-message': 'yes' };
    if (mode === 'captured' || mode === 'auto') {
      for (const [k, v] of Object.entries(capturedEgainApiHeaders)) {
        if (v != null && v !== '') h[k] = v;
      }
      if (mode === 'captured') return h;
    }
    try {
      const sessTok = unquoteSessionVal(sessionStorage.getItem('session-sessionToken'));
      const xsrfTok = unquoteSessionVal(sessionStorage.getItem('session-xsrfToken'));
      const accTok = unquoteSessionVal(sessionStorage.getItem('accessToken'));
      if (mode === 'cookies-only') {
        return h;
      }
      if (mode === 'cookies') {
        if (xsrfTok) h['X-XSRF-TOKEN'] = xsrfTok;
        return h;
      }
      if (mode === 'bearer-only') {
        if (accTok) h['Authorization'] = `Bearer ${accTok}`;
        return h;
      }
      if (mode === 'bearer') {
        if (accTok) h['Authorization'] = `Bearer ${accTok}`;
        if (sessTok) h['X-egain-session'] = sessTok;
        if (xsrfTok) h['X-XSRF-TOKEN'] = xsrfTok;
        return h;
      }
      if (mode === 'session') {
        if (sessTok) h['X-egain-session'] = sessTok;
        if (xsrfTok) h['X-XSRF-TOKEN'] = xsrfTok;
        return h;
      }
      // auto mode: fill any missing standard headers
      const hasSess = Object.keys(h).some((k) => k.toLowerCase() === 'x-egain-session');
      const hasXsrf = Object.keys(h).some((k) => k.toLowerCase() === 'x-xsrf-token');
      const hasAuth = Object.keys(h).some((k) => k.toLowerCase() === 'authorization');
      if (!hasSess && sessTok) h['X-egain-session'] = sessTok;
      if (!hasXsrf && xsrfTok) h['X-XSRF-TOKEN'] = xsrfTok;
      if (!hasAuth && accTok) h['Authorization'] = `Bearer ${accTok}`;
    } catch (_) {}
    return h;
  }

  async function egainApiGet(path, mode = activeApiAuthMode) {
    const url = path.startsWith('http') ? path : `${location.origin}${path}`;
    const retryStatuses = new Set([429, 502, 503, 504]);
    let lastErr = null;
    for (let attempt = 0; attempt < 4; attempt++) {
      if (state.stopRequested) throw new Error('Stopped by user');
      try {
        const resp = await rawFetch(url, {
          method: 'GET',
          credentials: 'include',
          headers: getEgainApiHeaders(mode),
          __epilotInternal: true,
        });
        if (resp.status === 204) return {};
        if (resp.ok) return await resp.json();
        let detail = '';
        try {
          const raw = await resp.text();
          detail = raw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
        } catch (_) {}
        lastErr = new Error(`eGain API ${resp.status}: ${detail || resp.statusText}`);
        if (!retryStatuses.has(resp.status) || attempt === 3) throw lastErr;
      } catch (err) {
        if (err === lastErr) throw err;
        lastErr = err;
        if (attempt === 3 || state.stopRequested) throw err;
      }
      // Exponential backoff on transient 502/503/504/429 gateway hiccups (1s -> 2s -> 4s)
      await sleep(1000 * Math.pow(2, attempt));
    }
    throw lastErr || new Error('eGain API request failed');
  }

  async function apiListChildFolders(parentFolderId) {
    const all = [];
    let page = 1;
    for (let guard = 0; guard < 100; guard++) {
      const data = await egainApiGet(
        `/system/ws/v20/internal/kb/folder?fetchChildrenCount&parent=${encodeURIComponent(parentFolderId)}&$pagesize=25&$pagenum=${page}&$lang=en-us&$sort=name&$order=asc&$attribute=description,created`
      );
      const batch = Array.isArray(data.folder) ? data.folder : [];
      all.push(...batch);
      const total = data.paginationInfo ? Number(data.paginationInfo.count || 0) : batch.length;
      if (!batch.length || all.length >= total) break;
      page++;
    }
    return all;
  }

  async function apiBuildFolderTree(rootFolderId, rootName, rootPath, rootLevel) {
    let foundCount = 0;
    const walk = async (folderId, name, path, relDepth) => {
      if (state.stopRequested) return [];
      const children = await apiListChildFolders(folderId);
      foundCount++;
      setStatus(`Mapping folders via API... (${foundCount} found)`);
      const node = {
        name,
        level: rootLevel + relDepth,
        relativeDepth: relDepth,
        path,
        folderId: String(folderId),
        isLeaf: children.length === 0,
        articleCount: 0,
        articleTotal: 0,
        treeArticles: [],
        status: 'pending',
        currentArticle: '',
      };
      const out = [node];
      const validChildren = children
        .map((ch) => ({ chName: cleanText(ch.name || ''), chId: String(ch.id || '') }))
        .filter((c) => c.chId);
      // Walk sibling subfolders in gentle parallel batches of 3 while preserving exact DFS tree order
      for (let i = 0; i < validChildren.length; i += 3) {
        if (state.stopRequested) break;
        const batch = validChildren.slice(i, i + 3);
        const sublists = await Promise.all(
          batch.map((c) => walk(c.chId, c.chName, `${path} > ${c.chName}`, relDepth + 1))
        );
        for (const sub of sublists) out.push(...sub);
      }
      return out;
    };
    return await walk(rootFolderId, rootName, rootPath, 0);
  }

  async function apiListArticlesInFolder(folderId) {
    const all = [];
    let page = 1;
    for (let guard = 0; guard < 100; guard++) {
      const data = await egainApiGet(
        `/system/ws/v20/internal/kb/article?folder=${encodeURIComponent(folderId)}&$attribute=returnArticleStateInfo,suggestionResolutionCode,articleType&$lang=en-us&$pagesize=25&$pagenum=${page}&$sort=name&$order=asc`
      );
      const batch = Array.isArray(data.article) ? data.article : [];
      all.push(...batch);
      const total = data.paginationInfo ? Number(data.paginationInfo.count || 0) : batch.length;
      if (!batch.length || all.length >= total) break;
      page++;
    }
    return all;
  }

  function extractAltIdFromApiArticle(art) {
    if (art.alternateId) return String(art.alternateId);
    const links = Array.isArray(art.link) ? art.link : (art.link ? [art.link] : []);
    for (const l of links) {
      if (l && l.href) {
        const m = String(l.href).match(/\/article\/([^/?#]+)/i);
        if (m && m[1]) return m[1];
      }
    }
    return art.id ? String(art.id) : '';
  }

  function extractUserDisplay(userObj) {
    if (!userObj) return '';
    const full = cleanText([userObj.firstName, userObj.lastName].filter(Boolean).join(' '));
    return full || cleanText(userObj.name || '');
  }

  function extractCustomAttrsFromApi(ver, art) {
    const rawList =
      (ver && ver.customAttributes && (ver.customAttributes.customAttribute || ver.customAttributes)) ||
      (art && art.customAttributes && (art.customAttributes.customAttribute || art.customAttributes)) ||
      [];
    if (!Array.isArray(rawList)) return '';
    const out = [];
    for (const ca of rawList) {
      if (!ca) continue;
      const k = cleanText(ca.displayName || ca.name || '');
      let v = '';
      if (Array.isArray(ca.value)) v = ca.value.map((x) => cleanText(typeof x === 'object' ? (x.displayValue || x.value || x.name || '') : x)).filter(Boolean).join(', ');
      else if (ca.value && typeof ca.value === 'object') v = cleanText(ca.value.displayValue || ca.value.value || ca.value.name || '');
      else v = cleanText(ca.value || '');
      if (k && v) out.push(`${k}: ${v}`);
    }
    return out.join(' | ');
  }

  let lastApiProbeErr = '';
  async function probeEgainApi(rootFolderId, rootTr) {
    lastApiProbeErr = '';
    let fId = rootFolderId || (rootTr && getFolderInfo(rootTr) && getFolderInfo(rootTr).folderId) || parseFolderIdFromUrl() || '';
    const tryModes = async () => {
      if (!fId) return false;
      const modes = hasCapturedAuthHeader()
        ? ['captured', 'bearer-only', 'cookies-only', 'cookies', 'bearer', 'session']
        : ['bearer-only', 'cookies-only', 'cookies', 'bearer', 'session'];
      const probePath = `/system/ws/v20/internal/kb/folder?fetchChildrenCount&parent=${encodeURIComponent(fId)}&$pagesize=25&$pagenum=1&$lang=en-us`;
      for (const m of modes) {
        try {
          await egainApiGet(probePath, m);
          activeApiAuthMode = m;
          return true;
        } catch (err) {
          lastApiProbeErr = `${m}: ${err && err.message ? err.message : String(err)}`;
        }
      }
      return false;
    };
    if (await tryModes()) return true;
    // Trigger a live eGain API call by clicking a different article row (guaranteed fresh XHR) or selected folder row!
    try {
      const curArtId = parseArticleIdFromUrl();
      const rows = getArticleRows();
      const pickRow = rows.find((tr) => {
        const m = parseArticleRowMetadata(tr);
        return m && m.clickEl && (!curArtId || (m.articleId !== curArtId && !String(location.pathname).includes(m.articleId || '__none__')));
      }) || rows[0];
      if (pickRow) {
        const meta = parseArticleRowMetadata(pickRow);
        if (meta && meta.clickEl) {
          meta.clickEl.click();
          await waitFor(() => hasCapturedAuthHeader(), 3500, 60);
        }
      }
      if (!hasCapturedAuthHeader()) {
        const liveTr = (rootTr && document.contains(rootTr)) ? rootTr : getSelectedFolderRow();
        if (liveTr) {
          const clickEl = liveTr.querySelector('.listViewForTree .common-ellipses') || liveTr;
          clickEl.click();
          await waitFor(() => hasCapturedAuthHeader(), 2000, 60);
        }
      }
      await sleep(200);
      if (!fId) fId = parseFolderIdFromUrl() || '';
      if (await tryModes()) return true;
      lastApiProbeErr = `capturedKeys=[${Object.keys(capturedEgainApiHeaders).join(',')}] · ${lastApiProbeErr}`;
    } catch (_) {}
    return false;
  }

  // ---------- Main Scan Loop ----------
  const scanScopeState = {
    scope: 'all', // 'all' | 'article' | 'pick'
    loadedFolderId: '',
    loading: false,
    items: [],
    selectedIds: new Set(),
  };

  async function runScan(resume = false) {
    const canResume = resume && state.stoppedMidScan && state.folders.length > 0 && state.resumeIndex < state.folders.length;
    const isSingleScope = !canResume && scanScopeState.scope === 'article';
    const isPickScope = !canResume && scanScopeState.scope === 'pick';
    const rootTr = getSelectedFolderRow();
    const openArtId = parseArticleIdFromUrl();
    if (isSingleScope && !openArtId) {
      flashQuickToast('Open an article in eGain first (or switch Scope to All in Folder).', 'warn', 3400);
      return;
    }
    if (isPickScope && scanScopeState.selectedIds.size === 0) {
      flashQuickToast('Check at least 1 article in the Pick Articles list first.', 'warn', 3400);
      return;
    }
    if (!isSingleScope && !canResume && !rootTr) {
      flashQuickToast('Please click a folder in the Folders tree first, then click Start Scan.', 'warn', 3400);
      return;
    }

    const optIncludeBody = true;
    const optIncludeEmptyFolders = true;

    state.running = true;
    state.paused = false;
    state.stopRequested = false;
    activeRunTab = 'overview';
    startRunTimer('overview', canResume);
    renderTabRunIndicators();

    if (!canResume) {
      state.stoppedMidScan = false;
      state.resumeIndex = 0;
      state.seenArticleKeys = new Set();
      state.startedAt = Date.now();
      state.folders = [];
      state.articles = [];
      state.errors = [];
      state.stats = {
        foldersTotal: 0,
        foldersDone: 0,
        articlesDone: 0,
        emptyArticles: 0,
        checkedOutArticles: 0,
      };
      const rootInfo = rootTr ? getFolderInfo(rootTr) : { name: 'Current Article', folderId: parseFolderIdFromUrl() || '' };
      state.rootName = isSingleScope ? (cleanText(document.querySelector('h1, [data-testid*="article-title" i]')?.textContent || '') || `Article ${openArtId}`) : rootInfo.name;
      state.rootPath = rootTr ? computeFolderPath(rootTr) : (ui.selected ? cleanText(ui.selected.textContent) : state.rootName);
      reviewState.rootName = state.rootName;
      reviewState.rootPath = state.rootPath;
      reviewState.results = [];
      reviewState.counts = { reviewed: 0, clean: 0, comments: 0, linkIssues: 0 };
      reviewState.mediaCache = new Map();
      if (ui.revLog) ui.revLog.innerHTML = '';
      revLogFilter = 'all';
      applyReviewLogFilter();
      ui.accuracy.style.display = 'none';
      updateButtons();
      updateStatsUI();
      setStatus(`Scanning "${state.rootName}" via eGain API...`);
    } else {
      state.stoppedMidScan = false;
      updateButtons();
      updateStatsUI();
      setStatus(`Continuing scan of "${state.rootName}" from folder ${state.resumeIndex + 1}/${state.folders.length}...`);
    }

    // Clear old resource timings at scan start/resume so buffer stays clean
    try {
      if (performance.clearResourceTimings) performance.clearResourceTimings();
    } catch (_) {}

    const seenArticleKeys = state.seenArticleKeys;

    try {
      // Probe eGain's authoritative same-origin REST API (zero DOM bleed, 100% exact counts, 20x faster!)
      let rootFolderId = canResume
        ? (state.folders[0] && state.folders[0].folderId) || ''
        : ((rootTr && getFolderInfo(rootTr).folderId) || parseFolderIdFromUrl() || '');
      const useApiMode = await probeEgainApi(rootFolderId, rootTr);
      if (!rootFolderId) rootFolderId = (rootTr && getFolderInfo(rootTr) && getFolderInfo(rootTr).folderId) || parseFolderIdFromUrl() || '';
      if (!useApiMode && lastApiProbeErr) {
        try { console.warn('[ePilot] REST API probe fell back to DOM:', lastApiProbeErr); } catch (_) {}
      }

      if (isSingleScope) {
        const optTestMedia = ui.revTestMedia ? !!ui.revTestMedia.checked : true;
        setStatus(`Scanning & reviewing current article (${openArtId})...`);
        const detailData = await egainApiGet(`/system/ws/v20/internal/kb/article/${encodeURIComponent(openArtId)}/latest?$attribute=all&$lang=en-us&expandMacros=no`);
        const dArt = Array.isArray(detailData.article) ? detailData.article[0] : (detailData.article || {});
        const dVer = dArt && dArt.versions && Array.isArray(dArt.versions.version) ? dArt.versions.version[0] : {};
        const numericId = String((dArt && dArt.id) || openArtId);
        const altId = extractAltIdFromApiArticle(dArt) || numericId;
        const title = cleanText((dVer && dVer.name) || (dArt && dArt.name) || altId || 'Untitled');
        const folderId = String((dArt && dArt.folder && dArt.folder.id) || (dArt && dArt.parentFolder && dArt.parentFolder.id) || parseFolderIdFromUrl() || '');
        const folderPath = state.rootPath || title;
        const folderName = (folderPath.split(' > ').pop() || title);
        state.rootName = title;
        reviewState.rootName = title;
        const bodyHtml = String((dVer && dVer.content) || '').trim();
        const tmp = document.createElement('div');
        tmp.innerHTML = bodyHtml;
        const bodyText = (tmp.innerText || tmp.textContent || '').replace(/\u00a0/g, ' ').trim();
        const wordCount = bodyText ? bodyText.split(/\s+/).filter(Boolean).length : 0;
        const imageCount = tmp.querySelectorAll('img').length;
        const linkCount = tmp.querySelectorAll('a[href]').length;
        const tableCount = tmp.querySelectorAll('table').length;
        const isEmpty = wordCount === 0 && imageCount === 0 && tableCount === 0;
        const stage = cleanText((dVer && dVer.articleState) || (dArt && dArt.publishedVersionIsAvailable ? 'Published' : 'Draft'));
        const isCheckedOut = Boolean((dArt && dArt.checkedOutBy) || (dVer && dVer.checkedOutBy) || /checked\s*out/i.test(stage));
        const checkedOutBy = extractUserDisplay((dArt && dArt.checkedOutBy) || (dVer && dVer.checkedOutBy));
        const record = {
          recordType: 'Article',
          folderPath,
          folderName,
          folderId,
          title,
          articleId: altId,
          numericId,
          stage,
          availabilityBadge: (dArt && dArt.publishedVersionIsAvailable) ? 'Available' : '',
          isAvailable: (dArt && dArt.publishedVersionIsAvailable) ? 'Yes' : 'No',
          isCheckedOut: isCheckedOut ? 'Yes' : 'No',
          checkedOutBy,
          lastModifiedBy: extractUserDisplay((dVer && dVer.lastModified && dVer.lastModified.user) || (dArt && dArt.lastModified && dArt.lastModified.user)),
          lastModifiedOn: cleanText((dVer && dVer.lastModified && dVer.lastModified.date) || (dArt && dArt.lastModified && dArt.lastModified.date) || ''),
          language: cleanText((dArt && dArt.language && (dArt.language.label || dArt.language.code)) || ''),
          availabilityDate: cleanText((dVer && dVer.availabilityDate) || ''),
          articleType: cleanText((dVer && dVer.articleType && dVer.articleType.name) || ''),
          aiInstantAnswer: dVer && typeof dVer.includeInGenAI === 'boolean' ? (dVer.includeInGenAI ? 'Yes' : 'No') : '',
          customAttributes: extractCustomAttrsFromApi(dVer, dArt),
          articleUrl: `${location.origin}/system/web/apps/kb/work/Service/folder/${folderId}/article/${numericId}`,
          isEmpty: isEmpty ? 'TRUE' : 'FALSE',
          wordCount,
          imageCount,
          linkCount,
          tableCount,
          bodyText,
          bodyHtml,
        };
        const singleFolder = {
          name: folderName,
          path: folderPath,
          folderId,
          relativeDepth: 0,
          status: 'done',
          articleTotal: 1,
          articleCount: 1,
          treeArticles: [{ key: numericId, title, status: 'done' }],
        };
        state.folders = [singleFolder];
        state.articles = [record];
        state.stats = { foldersTotal: 1, foldersDone: 1, articlesDone: 1, emptyArticles: isEmpty ? 1 : 0, checkedOutArticles: isCheckedOut ? 1 : 0 };
        const rev = await reviewArticleForPeerCsv({
          articleId: record.articleId || record.numericId || '',
          title: record.title,
          folderPath: record.folderPath,
          bodyHtml: record.bodyHtml,
          bodyText: record.bodyText,
          testMedia: optTestMedia,
        });
        if (rev) {
          reviewState.results.push({ articleId: record.articleId || record.numericId || '', articleTitle: record.title, folderPath: record.folderPath, reviewScope: rev.reviewScope, findings: rev.findings });
          const lc = rev.findings.filter((f) => f.isLinkIssue).length;
          reviewState.counts.reviewed = 1;
          if (rev.findings.length === 0) {
            reviewState.counts.clean = 1;
            addReviewLog('✅', `${record.articleId || ''} ${record.title} — 0 issues`, '#047857');
          } else {
            reviewState.counts.comments = rev.findings.length;
            reviewState.counts.linkIssues = lc;
            const tag = lc > 0 ? `${rev.findings.length} comment(s), ${lc} link issue(s)` : `${rev.findings.length} comment(s)`;
            addReviewLog(lc > 0 ? '🔗' : '💬', `${record.articleId || ''} ${record.title} — ${tag}`, lc > 0 ? '#be123c' : '#1e40af');
          }
        }
        setTabProgress('overview', 100);
        updateStatsUI();
        renderLiveTree(false);
        setStatus('');
        updateAccuracyUI({ elapsed: formatDuration(getRunElapsedMs('overview')), viaApi: true, stopped: false, missedPending: 0 });
        return;
      } else if (useApiMode) {
        const rootLevel = rootTr ? getFolderInfo(rootTr).level : 0;
        let folders = canResume
          ? state.folders
          : await apiBuildFolderTree(rootFolderId, state.rootName, state.rootPath, rootLevel);
        const pickedSet = isPickScope ? new Set(scanScopeState.selectedIds) : null;
        if (pickedSet && scanScopeState.items.length > 0) {
          const pickedFolderIds = new Set(scanScopeState.items.filter((it) => pickedSet.has(it.key)).map((it) => it.folderId));
          const filteredF = folders.filter((f) => pickedFolderIds.has(f.folderId));
          if (filteredF.length > 0) folders = filteredF;
        }
        state.folders = folders;
        state.stats.foldersTotal = folders.length;
        updateStatsUI();
        renderLiveTree(true);

        const optTestMedia = ui.revTestMedia ? !!ui.revTestMedia.checked : true;

        for (let fIdx = canResume ? state.resumeIndex : 0; fIdx < folders.length; fIdx++) {
          if (state.stopRequested) { state.resumeIndex = fIdx; break; }
          await waitWhilePaused();
          if (state.stopRequested) { state.resumeIndex = fIdx; break; }

          const folder = folders[fIdx];
          folder.status = 'scanning';
          folder.currentArticle = '';
          renderLiveTree(true);
          setStatus(`Folder ${fIdx + 1}/${folders.length}: ${folder.name}`);

          try {
            let apiArticles = await apiListArticlesInFolder(folder.folderId);
            if (pickedSet) {
              apiArticles = apiArticles.filter((a) => {
                const k = String(a.id || extractAltIdFromApiArticle(a));
                return pickedSet.has(k);
              });
            }
            folder.articleTotal = apiArticles.length;
            folder.treeArticles = apiArticles.map((a) => {
              const v0 = a.versions && Array.isArray(a.versions.version) ? a.versions.version[0] : null;
              const altId = extractAltIdFromApiArticle(a);
              const title = cleanText((v0 && v0.name) || a.name || altId || 'Untitled');
              return { key: String(a.id || altId || title), title, status: 'pending' };
            });
            renderLiveTree(false);

            if (apiArticles.length === 0) {
              folder.articleCount = 0;
              if (optIncludeEmptyFolders) {
                state.articles.push({
                  recordType: 'Empty Folder',
                  folderPath: folder.path,
                  folderName: folder.name,
                  folderId: folder.folderId,
                  title: '',
                  articleId: '',
                  numericId: '',
                  stage: '',
                  availabilityBadge: '',
                  isAvailable: '',
                  isCheckedOut: '',
                  checkedOutBy: '',
                  lastModifiedBy: '',
                  lastModifiedOn: '',
                  language: '',
                  availabilityDate: '',
                  articleType: '',
                  aiInstantAnswer: '',
                  customAttributes: '',
                  articleUrl: `${location.origin}/system/web/apps/kb/work/Service/folder/${folder.folderId}`,
                  isEmpty: '',
                  wordCount: 0,
                  imageCount: 0,
                  linkCount: 0,
                  tableCount: 0,
                  bodyText: '',
                  bodyHtml: '',
                });
              }
            } else {
              const SCAN_BATCH_SIZE = 3;
              for (let bStart = 0; bStart < apiArticles.length; bStart += SCAN_BATCH_SIZE) {
                if (state.stopRequested) break;
                await waitWhilePaused();
                if (state.stopRequested) break;

                const slice = apiArticles.slice(bStart, bStart + SCAN_BATCH_SIZE);
                const workItems = [];
                for (let j = 0; j < slice.length; j++) {
                  const aIdx = bStart + j;
                  const a = slice[j];
                  const v0 = a.versions && Array.isArray(a.versions.version) ? a.versions.version[0] : {};
                  const numericId = String(a.id || '');
                  const altId = extractAltIdFromApiArticle(a);
                  const treeK = String(numericId || altId || (v0 && v0.name) || '');
                  const title = cleanText((v0 && v0.name) || a.name || altId || 'Untitled');
                  const dedupeKey = numericId || altId || `${folder.folderId}::${title}`;
                  if (seenArticleKeys.has(dedupeKey)) {
                    setTreeArticleStatus(folder, treeK, title, 'done');
                    continue;
                  }
                  seenArticleKeys.add(dedupeKey);
                  setTreeArticleStatus(folder, treeK, title, 'active');
                  workItems.push({ aIdx, a, v0, numericId, altId, treeK, title });
                }
                if (!workItems.length) continue;

                folder.currentArticle = workItems[0].title;
                renderLiveTree(true);
                const batchEnd = Math.min(apiArticles.length, bStart + slice.length);
                setStatus(`Folder ${fIdx + 1}/${folders.length} (${folder.name}) · Articles ${bStart + 1}–${batchEnd}/${apiArticles.length}: ${workItems[0].title}`);

                const batchResults = await Promise.all(workItems.map(async (item) => {
                  const { a, v0, numericId, altId, treeK } = item;
                  let title = item.title;
                  let bodyHtml = '';
                  let bodyText = '';
                  let wordCount = 0;
                  let imageCount = 0;
                  let linkCount = 0;
                  let tableCount = 0;
                  let isEmpty = true;
                  let customAttributes = '';
                  let stage = cleanText((v0 && v0.articleState) || (a.publishedVersionIsAvailable ? 'Published' : 'Draft'));
                  let lastModifiedBy = extractUserDisplay((v0 && v0.lastModified && v0.lastModified.user) || (a.lastModified && a.lastModified.user));
                  let lastModifiedOn = cleanText((v0 && v0.lastModified && v0.lastModified.date) || (a.lastModified && a.lastModified.date) || '');
                  let language = cleanText((a.language && (a.language.label || a.language.code)) || '');
                  let availabilityDate = cleanText((v0 && v0.availabilityDate) || '');
                  let articleType = cleanText((v0 && v0.articleType && v0.articleType.name) || '');
                  let aiInstantAnswer = v0 && typeof v0.includeInGenAI === 'boolean' ? (v0.includeInGenAI ? 'Yes' : 'No') : '';
                  let isCheckedOut = Boolean(a.checkedOutBy || (v0 && v0.checkedOutBy) || /checked\s*out/i.test(stage));
                  let checkedOutBy = extractUserDisplay(a.checkedOutBy || (v0 && v0.checkedOutBy));
                  let isAvailable = Boolean(a.publishedVersionIsAvailable);
                  let fetchError = null;

                  try {
                    const detailData = await egainApiGet(
                      `/system/ws/v20/internal/kb/article/${encodeURIComponent(numericId || altId)}/latest?$attribute=all&$lang=en-us&expandMacros=no`
                    );
                    const dArt = Array.isArray(detailData.article) ? detailData.article[0] : (detailData.article || {});
                    const dVer = dArt && dArt.versions && Array.isArray(dArt.versions.version) ? dArt.versions.version[0] : {};
                    if (dVer && dVer.name) title = cleanText(dVer.name);
                    bodyHtml = String((dVer && dVer.content) || '').trim();
                    const tmp = document.createElement('div');
                    tmp.innerHTML = bodyHtml;
                    bodyText = (tmp.innerText || tmp.textContent || '').replace(/\u00a0/g, ' ').trim();
                    wordCount = bodyText ? bodyText.split(/\s+/).filter(Boolean).length : 0;
                    imageCount = tmp.querySelectorAll('img').length;
                    linkCount = tmp.querySelectorAll('a[href]').length;
                    tableCount = tmp.querySelectorAll('table').length;
                    isEmpty = wordCount === 0 && imageCount === 0 && tableCount === 0;
                    customAttributes = extractCustomAttrsFromApi(dVer, dArt);
                    if (dVer && dVer.articleState) stage = cleanText(dVer.articleState);
                    if (dVer && dVer.lastModified && dVer.lastModified.user) lastModifiedBy = extractUserDisplay(dVer.lastModified.user) || lastModifiedBy;
                    if (dVer && dVer.lastModified && dVer.lastModified.date) lastModifiedOn = cleanText(dVer.lastModified.date) || lastModifiedOn;
                    if (dArt && dArt.language) language = cleanText(dArt.language.label || dArt.language.code || language);
                    if (dVer && dVer.availabilityDate) availabilityDate = cleanText(dVer.availabilityDate);
                    if (dVer && dVer.articleType && dVer.articleType.name) articleType = cleanText(dVer.articleType.name);
                    if (dVer && typeof dVer.includeInGenAI === 'boolean') aiInstantAnswer = dVer.includeInGenAI ? 'Yes' : 'No';
                    if (dArt && dArt.checkedOutBy) { isCheckedOut = true; checkedOutBy = extractUserDisplay(dArt.checkedOutBy); }
                  } catch (err) {
                    fetchError = String(err && err.message ? err.message : err);
                  }

                  const record = {
                    recordType: 'Article',
                    folderPath: folder.path,
                    folderName: folder.name,
                    folderId: folder.folderId,
                    title,
                    articleId: altId,
                    numericId,
                    stage,
                    availabilityBadge: isAvailable ? 'Available' : '',
                    isAvailable: isAvailable ? 'Yes' : 'No',
                    isCheckedOut: isCheckedOut ? 'Yes' : 'No',
                    checkedOutBy,
                    lastModifiedBy,
                    lastModifiedOn,
                    language,
                    availabilityDate,
                    articleType,
                    aiInstantAnswer,
                    customAttributes,
                    articleUrl: `${location.origin}/system/web/apps/kb/work/Service/folder/${folder.folderId}/article/${numericId || altId}`,
                    isEmpty: isEmpty ? 'TRUE' : 'FALSE',
                    wordCount,
                    imageCount,
                    linkCount,
                    tableCount,
                    bodyText,
                    bodyHtml,
                  };

                  let rev = null;
                  try {
                    rev = await reviewArticleForPeerCsv({
                      articleId: record.articleId || record.numericId || '',
                      title: record.title || 'Untitled',
                      folderPath: record.folderPath || folder.path,
                      bodyHtml: record.bodyHtml || '',
                      bodyText: record.bodyText || '',
                      testMedia: optTestMedia,
                    });
                  } catch (_) {}

                  return { treeK, title, altId, isCheckedOut, fetchError, record, rev };
                }));

                for (const res of batchResults) {
                  if (res.fetchError) {
                    setTreeArticleStatus(folder, res.treeK, res.title, 'error');
                    state.errors.push({
                      folderPath: folder.path,
                      articleTitle: res.title,
                      articleId: res.altId,
                      error: res.fetchError,
                    });
                  } else {
                    setTreeArticleStatus(folder, res.treeK, res.title, 'done');
                  }
                  folder.articleCount++;
                  state.articles.push(res.record);
                  state.stats.articlesDone++;
                  if (res.record.isEmpty === 'TRUE') state.stats.emptyArticles++;
                  if (res.isCheckedOut) state.stats.checkedOutArticles++;
                  if (res.rev) {
                    reviewState.results.push({
                      articleId: res.record.articleId || res.record.numericId || '',
                      articleTitle: res.record.title || 'Untitled',
                      folderPath: res.record.folderPath || folder.path,
                      reviewScope: res.rev.reviewScope,
                      findings: res.rev.findings,
                    });
                    const lc = res.rev.findings.filter((f) => f.isLinkIssue).length;
                    reviewState.counts.reviewed++;
                    if (res.rev.findings.length === 0) {
                      reviewState.counts.clean++;
                      addReviewLog('✅', `${res.record.articleId || ''} ${res.record.title} — 0 issues`, '#047857');
                    } else {
                      reviewState.counts.comments += res.rev.findings.length;
                      reviewState.counts.linkIssues += lc;
                      const tag = lc > 0 ? `${res.rev.findings.length} comment(s), ${lc} link issue(s)` : `${res.rev.findings.length} comment(s)`;
                      addReviewLog(lc > 0 ? '🔗' : '💬', `${res.record.articleId || ''} ${res.record.title} — ${tag}`, lc > 0 ? '#be123c' : '#1e40af');
                    }
                  }
                }

                const frac = (fIdx + batchEnd / Math.max(1, apiArticles.length)) / Math.max(1, folders.length);
                setTabProgress('overview', Math.min(99, Math.round(frac * 100)));
                updateStatsUI();
              }
            }

            if (state.stopRequested) {
              folder.status = 'pending';
              folder.currentArticle = '';
              state.resumeIndex = fIdx;
              renderLiveTree(false);
              break;
            }
            folder.status = 'done';
            folder.currentArticle = '';
          } catch (err) {
            folder.status = 'error';
            folder.currentArticle = '';
            state.errors.push({
              folderPath: folder.path,
              articleTitle: '',
              articleId: '',
              error: String(err && err.message ? err.message : err),
            });
          }

          state.stats.foldersDone = fIdx + 1;
          state.resumeIndex = fIdx + 1;
          updateStatsUI();
          renderLiveTree(false);
        }

        const elapsed = formatDuration(getRunElapsedMs('overview'));
        const acc = computeScanAccuracy();
        const missedPending = state.folders.reduce((sum, f) => sum + (f.treeArticles ? f.treeArticles.filter((a) => a.status === 'pending').length : 0), 0);
        if (state.stopRequested && state.resumeIndex < state.folders.length) {
          state.stoppedMidScan = true;
          setStatus(`Stopped at folder ${state.resumeIndex}/${state.stats.foldersTotal} (${state.stats.articlesDone} articles · ${acc.pct}% accuracy). Click Resume Scan to continue or export partial results below.`);
          updateAccuracyUI({ elapsed, viaApi: true, stopped: true, missedPending });
        } else {
          state.stoppedMidScan = false;
          setTabProgress('overview', 100);
          setStatus('');
          updateAccuracyUI({ elapsed, viaApi: true, stopped: false, missedPending });
        }
        return;
      }

      const liveRootTr = (rootTr && document.contains(rootTr)) ? rootTr : getSelectedFolderRow();
      const folders = canResume ? state.folders : await expandSubtree(liveRootTr);
      state.folders = folders;
      state.stats.foldersTotal = folders.length;
      updateStatsUI();
      renderLiveTree(true);

      for (let fIdx = canResume ? state.resumeIndex : 0; fIdx < folders.length; fIdx++) {
        if (state.stopRequested) {
          state.resumeIndex = fIdx;
          break;
        }
        await waitWhilePaused();
        if (state.stopRequested) {
          state.resumeIndex = fIdx;
          break;
        }

        const folder = folders[fIdx];
        folder.status = 'scanning';
        folder.currentArticle = '';
        renderLiveTree(true);
        setStatus(`Folder ${fIdx + 1}/${folders.length}: ${folder.name}`);

        try {
          await selectFolderAndWait(folder);

          if (isArticleListEmpty()) {
            folder.articleCount = 0;
            if (optIncludeEmptyFolders) {
              state.articles.push({
                recordType: 'Empty Folder',
                folderPath: folder.path,
                folderName: folder.name,
                folderId: folder.folderId,
                title: '',
                articleId: '',
                numericId: '',
                stage: '',
                availabilityBadge: '',
                isAvailable: '',
                isCheckedOut: '',
                checkedOutBy: '',
                lastModifiedBy: '',
                lastModifiedOn: '',
                language: '',
                availabilityDate: '',
                articleType: '',
                aiInstantAnswer: '',
                customAttributes: '',
                articleUrl: window.location.href,
                isEmpty: '',
                wordCount: 0,
                imageCount: 0,
                linkCount: 0,
                tableCount: 0,
                bodyText: '',
                bodyHtml: '',
              });
            }
          } else {
            let pageNum = 1;
            let totalPages = 1;

            do {
              if (state.stopRequested) break;
              await waitWhilePaused();

              const pag = getPaginationInfo();
              pageNum = pag.current;
              totalPages = pag.total;

              // Snapshot the articles on this page by stable ID/title so React re-renders can't shift indices
              const pageTargets = getArticleRows()
                .map((tr) => parseArticleRowMetadata(tr))
                .filter((m) => m.title || m.articleId);
              folder.articleTotal = pageNum === 1 ? pageTargets.length : (folder.articleTotal || 0) + pageTargets.length;
              if (!folder.treeArticles) folder.treeArticles = [];
              for (const pt of pageTargets) {
                const k = pt.articleId || pt.title;
                if (!folder.treeArticles.some((x) => x.key === k)) folder.treeArticles.push({ key: k, title: pt.title || pt.articleId, status: 'pending' });
              }
              renderLiveTree(false);

              const findScanRowWithRecovery = async (target) => {
                const matchRow = () => getArticleRows().find((tr) => {
                  const m = parseArticleRowMetadata(tr);
                  return (target.articleId && m.articleId === target.articleId) || (target.title && m.title === target.title);
                });
                let row = await waitFor(matchRow, 2200, 80);
                if (row) return row;
                // Scroll sweep for folders with 6+ / virtualized rows
                const listWrap = document.querySelector('div.article_list_css');
                if (listWrap) {
                  for (const pos of [0, Math.floor(listWrap.scrollHeight / 2), listWrap.scrollHeight, 0]) {
                    listWrap.scrollTop = pos;
                    await sleep(160);
                    row = matchRow();
                    if (row) return row;
                  }
                }
                // Force re-select the folder in case eGain drifted the article list
                try {
                  await selectFolderAndWait(folder, true);
                  if (pageNum > 1) {
                    const pInfo = getPaginationInfo();
                    if (pInfo.current !== pageNum && pInfo.nextBtn) {
                      for (let p = pInfo.current; p < pageNum; p++) {
                        const np = getPaginationInfo();
                        if (!np.nextBtn) break;
                        np.nextBtn.click();
                        await waitFor(() => getPaginationInfo().current === p + 1, 6000, 80);
                        await sleep(300);
                      }
                    }
                  }
                } catch (_) {}
                row = await waitFor(matchRow, 2500, 80);
                if (row) return row;
                if (listWrap) {
                  for (const pos of [0, Math.floor(listWrap.scrollHeight / 2), listWrap.scrollHeight, 0]) {
                    listWrap.scrollTop = pos;
                    await sleep(160);
                    row = matchRow();
                    if (row) return row;
                  }
                }
                return null;
              };

              for (let rIdx = 0; rIdx < pageTargets.length; rIdx++) {
                if (state.stopRequested) break;
                await waitWhilePaused();
                if (state.stopRequested) break;

                const target = pageTargets[rIdx];
                // Re-query the live row with scroll-sweep & folder re-select recovery (never silently skip!)
                const liveTr = await findScanRowWithRecovery(target);
                if (!liveTr) {
                  setTreeArticleStatus(folder, target.articleId || target.title, target.title || target.articleId, 'error');
                  state.errors.push({
                    folderPath: folder.path,
                    articleTitle: target.title || '',
                    articleId: target.articleId || '',
                    error: 'Article row not found in list after scroll & folder re-select recovery',
                  });
                  renderLiveTree(false);
                  continue;
                }

                const rowMeta = parseArticleRowMetadata(liveTr);
                if (!rowMeta.title && !rowMeta.articleId) continue;
                folder.articleCount++;
                folder.currentArticle = rowMeta.title;
                setTreeArticleStatus(folder, rowMeta.articleId || rowMeta.title, rowMeta.title, 'active');
                renderLiveTree(true);
                setStatus(
                  `Folder ${fIdx + 1}/${folders.length} (${folder.name}) · Article ${rIdx + 1}/${pageTargets.length}: ${rowMeta.title}`
                );

                let detail = {
                  url: window.location.href,
                  numericId: '',
                  stage: rowMeta.isCheckedOut ? 'Draft/Checked Out' : rowMeta.isAvailable ? 'Published' : '',
                  availabilityBadge: rowMeta.isAvailable ? 'Available' : '',
                  editorMode: 'metadata-only',
                  lastModifiedBy: rowMeta.listModifiedBy,
                  lastModifiedOn: rowMeta.listModifiedDate,
                  language: '',
                  availabilityDate: '',
                  articleType: '',
                  aiInstantAnswer: '',
                  customAttributes: '',
                  wordCount: '',
                  isEmpty: '',
                  imageCount: '',
                  linkCount: '',
                  tableCount: '',
                  bodyText: '',
                  bodyHtml: '',
                };

                if (optIncludeBody) {
                  try {
                    detail = await openAndExtractArticle(rowMeta);
                    // Guard against consecutive stale-body bleed: if identical non-empty body as previous distinct article, wait & re-read once
                    const prevArt = state.articles.length ? state.articles[state.articles.length - 1] : null;
                    if (
                      prevArt &&
                      prevArt.recordType === 'Article' &&
                      prevArt.articleId &&
                      rowMeta.articleId &&
                      prevArt.articleId !== rowMeta.articleId &&
                      detail.bodyHtml &&
                      detail.bodyHtml.length > 50 &&
                      detail.bodyHtml === prevArt.bodyHtml
                    ) {
                      await sleep(1200);
                      detail = await openAndExtractArticle(rowMeta);
                    }
                    setTreeArticleStatus(folder, rowMeta.articleId || rowMeta.title, rowMeta.title, 'done');
                  } catch (err) {
                    setTreeArticleStatus(folder, rowMeta.articleId || rowMeta.title, rowMeta.title, 'error');
                    state.errors.push({
                      folderPath: folder.path,
                      articleTitle: rowMeta.title,
                      articleId: rowMeta.articleId,
                      error: String(err && err.message ? err.message : err),
                    });
                  }
                }

                // Cross-check true owning folder from the opened article's URL so an article is NEVER misfiled under the wrong folder
                const urlOwnerFolderId = detail.url ? (detail.url.match(/\/folder\/(\d+)/) || [])[1] || '' : '';
                let resolvedFolder = folder;
                if (urlOwnerFolderId && folder.folderId && urlOwnerFolderId !== folder.folderId) {
                  const matchedFolder = state.folders.find((f) => f.folderId === urlOwnerFolderId);
                  if (matchedFolder) {
                    resolvedFolder = matchedFolder;
                    // Move Live Tree article row from stale folder to its true owning folder
                    const artK = rowMeta.articleId || rowMeta.title;
                    if (folder.treeArticles) {
                      const stIdx = folder.treeArticles.findIndex((x) => x.key === artK);
                      if (stIdx >= 0) {
                        folder.treeArticles.splice(stIdx, 1);
                        folder.articleCount = Math.max(0, (folder.articleCount || 1) - 1);
                        folder.articleTotal = Math.max(folder.articleCount, (folder.articleTotal || 1) - 1);
                      }
                    }
                    setTreeArticleStatus(matchedFolder, artK, rowMeta.title, 'done');
                    matchedFolder.articleCount = (matchedFolder.articleCount || 0) + 1;
                    matchedFolder.articleTotal = Math.max(matchedFolder.articleTotal || 0, matchedFolder.articleCount);
                    // Remove any false "Empty Folder" placeholder previously recorded for that true folder
                    for (let k = state.articles.length - 1; k >= 0; k--) {
                      if (
                        state.articles[k].recordType === 'Empty Folder' &&
                        state.articles[k].folderId === resolvedFolder.folderId
                      ) {
                        state.articles.splice(k, 1);
                      }
                    }
                  }
                }

                // Deduplicate using authoritative row alternateId first so a slow URL transition can never falsely drop an article
                const dedupeKey = rowMeta.articleId || detail.numericId || `${resolvedFolder.folderId}::${rowMeta.title}`;
                if (seenArticleKeys.has(dedupeKey)) {
                  continue;
                }
                seenArticleKeys.add(dedupeKey);

                const record = {
                  recordType: 'Article',
                  folderPath: resolvedFolder.path,
                  folderName: resolvedFolder.name,
                  folderId: resolvedFolder.folderId || urlOwnerFolderId,
                  title: rowMeta.title,
                  articleId: rowMeta.articleId,
                  numericId: detail.numericId,
                  stage: detail.stage,
                  availabilityBadge: detail.availabilityBadge,
                  isAvailable: rowMeta.isAvailable ? 'Yes' : 'No',
                  isCheckedOut: rowMeta.isCheckedOut ? 'Yes' : 'No',
                  checkedOutBy: rowMeta.checkedOutBy,
                  lastModifiedBy: detail.lastModifiedBy,
                  lastModifiedOn: detail.lastModifiedOn,
                  language: detail.language,
                  availabilityDate: detail.availabilityDate,
                  articleType: detail.articleType,
                  aiInstantAnswer: detail.aiInstantAnswer,
                  customAttributes: detail.customAttributes,
                  articleUrl: detail.url,
                  isEmpty: detail.isEmpty === '' ? '' : detail.isEmpty ? 'TRUE' : 'FALSE',
                  wordCount: detail.wordCount,
                  imageCount: detail.imageCount,
                  linkCount: detail.linkCount,
                  tableCount: detail.tableCount,
                  bodyText: detail.bodyText,
                  bodyHtml: detail.bodyHtml,
                };

                state.articles.push(record);
                state.stats.articlesDone++;
                if (record.isEmpty === 'TRUE') state.stats.emptyArticles++;
                if (rowMeta.isCheckedOut) state.stats.checkedOutArticles++;
                try {
                  const optTestMedia = ui.revTestMedia ? !!ui.revTestMedia.checked : true;
                  const rev = await reviewArticleForPeerCsv({
                    articleId: record.articleId || record.numericId || '',
                    title: record.title || 'Untitled',
                    folderPath: record.folderPath || folder.path,
                    bodyHtml: record.bodyHtml || '',
                    bodyText: record.bodyText || '',
                    testMedia: optTestMedia,
                  });
                  reviewState.results.push({
                    articleId: record.articleId || record.numericId || '',
                    articleTitle: record.title || 'Untitled',
                    folderPath: record.folderPath || folder.path,
                    reviewScope: rev.reviewScope,
                    findings: rev.findings,
                  });
                  const linkCount = rev.findings.filter((f) => f.isLinkIssue).length;
                  reviewState.counts.reviewed++;
                  if (rev.findings.length === 0) {
                    reviewState.counts.clean++;
                    addReviewLog('✅', `${record.articleId || ''} ${record.title} — 0 issues`, '#047857');
                  } else {
                    reviewState.counts.comments += rev.findings.length;
                    reviewState.counts.linkIssues += linkCount;
                    const tag = linkCount > 0 ? `${rev.findings.length} comment(s), ${linkCount} link issue(s)` : `${rev.findings.length} comment(s)`;
                    addReviewLog(linkCount > 0 ? '🔗' : '💬', `${record.articleId || ''} ${record.title} — ${tag}`, linkCount > 0 ? '#be123c' : '#1e40af');
                  }
                } catch (_) {}
                const frac = (fIdx + (rIdx + 1) / Math.max(1, pageTargets.length)) / Math.max(1, folders.length);
                setTabProgress('overview', Math.min(99, Math.round(frac * 100)));
                updateStatsUI();
              }

              // Move to next page if needed
              if (pageNum < totalPages && !state.stopRequested) {
                const nextPag = getPaginationInfo();
                if (nextPag.nextBtn) {
                  const targetPage = pageNum + 1;
                  nextPag.nextBtn.click();
                  await waitFor(() => getPaginationInfo().current === targetPage, 8000);
                  await sleep(500);
                } else {
                  break;
                }
              }
            } while (pageNum < totalPages && !state.stopRequested);
          }
          if (state.stopRequested) {
            folder.status = 'pending';
            folder.currentArticle = '';
            state.resumeIndex = fIdx;
            renderLiveTree(false);
            break;
          }
          folder.status = 'done';
          folder.currentArticle = '';
        } catch (err) {
          folder.status = 'error';
          folder.currentArticle = '';
          state.errors.push({
            folderPath: folder.path,
            articleTitle: '',
            articleId: '',
            error: String(err && err.message ? err.message : err),
          });
        }

        state.stats.foldersDone = fIdx + 1;
        state.resumeIndex = fIdx + 1;
        updateStatsUI();
        renderLiveTree(false);
      }

      const elapsed = formatDuration(getRunElapsedMs('overview'));
      const acc = computeScanAccuracy();
      const missedPending = state.folders.reduce((sum, f) => sum + (f.treeArticles ? f.treeArticles.filter((a) => a.status === 'pending').length : 0), 0);
      if (state.stopRequested && state.resumeIndex < state.folders.length) {
        state.stoppedMidScan = true;
        setStatus(`Stopped at folder ${state.resumeIndex}/${state.stats.foldersTotal} (${state.stats.articlesDone} articles · ${acc.pct}% accuracy). Click Resume Scan to continue or export partial results below.`);
        updateAccuracyUI({ elapsed, viaApi: false, stopped: true, missedPending });
      } else {
        state.stoppedMidScan = false;
        setStatus('');
        updateAccuracyUI({ elapsed, viaApi: false, stopped: false, missedPending });
      }
    } catch (err) {
      setStatus(`Error: ${err.message || err}`, true);
    } finally {
      pauseRunTimer('overview');
      state.running = false;
      state.paused = false;
      activeRunTab = '';
      renderTabRunIndicators();
      updateHeaderProgress();
      updateButtons();
    }
  }

  // ---------- Exporters (Excel .xlsx, JSON, HTML, Markdown) ----------
  function xmlEsc(val, maxLen = 32000) {
    let s = val === null || val === undefined ? '' : String(val);
    if (maxLen && s.length > maxLen) {
      s = s.slice(0, maxLen) + ' ... [TRUNCATED FOR EXCEL 32K LIMIT — SEE JSON/HTML EXPORT]';
    }
    return s
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function colLetter(idx) {
    let s = '';
    let n = idx + 1;
    while (n > 0) {
      const r = (n - 1) % 26;
      s = String.fromCharCode(65 + r) + s;
      n = Math.floor((n - 1) / 26);
    }
    return s;
  }

  function buildWorksheetXml(rows, colWidths, options = {}) {
    const freezeHeader = options.freezeHeader !== false;
    const autoFilter = Boolean(options.autoFilter && rows.length > 0 && rows[0].length > 0);
    const maxCols = rows.reduce((m, r) => Math.max(m, r.length), 0);
    const lastCol = colLetter(Math.max(0, maxCols - 1));

    const colsXml = colWidths && colWidths.length
      ? '<cols>' + colWidths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('') + '</cols>'
      : '';

    const viewsXml = freezeHeader
      ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
      : '<sheetViews><sheetView workbookViewId="0"/></sheetViews>';

    const rowXmls = [];
    for (let rIdx = 0; rIdx < rows.length; rIdx++) {
      const r = rows[rIdx];
      const rNum = rIdx + 1;
      const isHeader = rIdx === 0 && options.headerRow !== false;
      const cells = [];
      for (let cIdx = 0; cIdx < r.length; cIdx++) {
        const ref = colLetter(cIdx) + rNum;
        const cell = r[cIdx];
        const styleId = isHeader ? 1 : (cell && typeof cell === 'object' && cell.s !== undefined ? cell.s : 0);

        if (cell && typeof cell === 'object' && cell.link) {
          const urlSafe = xmlEsc(cell.link, 2000).replace(/"/g, '""');
          const labelSafe = xmlEsc(cell.text || cell.link, 2000);
          cells.push(`<c r="${ref}" t="str" s="${styleId || 2}"><f>HYPERLINK("${urlSafe}","${labelSafe.replace(/"/g, '""')}")</f><v>${labelSafe}</v></c>`);
        } else {
          const val = cell && typeof cell === 'object' && 'v' in cell ? cell.v : cell;
          if (val === '' || val === null || val === undefined) {
            if (styleId) cells.push(`<c r="${ref}" s="${styleId}"/>`);
          } else if (typeof val === 'number' && Number.isFinite(val)) {
            cells.push(`<c r="${ref}" t="n" s="${styleId}"><v>${val}</v></c>`);
          } else {
            cells.push(`<c r="${ref}" t="inlineStr" s="${styleId}"><is><t xml:space="preserve">${xmlEsc(val)}</t></is></c>`);
          }
        }
      }
      rowXmls.push(`<row r="${rNum}"${isHeader ? ' ht="22" customHeight="1"' : ''}>${cells.join('')}</row>`);
    }

    const filterXml = autoFilter ? `<autoFilter ref="A1:${lastCol}${rows.length}"/>` : '';
    return (
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      viewsXml +
      colsXml +
      '<sheetData>' + rowXmls.join('') + '</sheetData>' +
      filterXml +
      '</worksheet>'
    );
  }

  function makeZipUint8(entries) {
    const enc = new TextEncoder();
    const crcTable = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      crcTable[i] = c >>> 0;
    }
    const crc32 = (bytes) => {
      let c = 0xFFFFFFFF;
      for (let i = 0; i < bytes.length; i++) c = crcTable[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
      return (c ^ 0xFFFFFFFF) >>> 0;
    };

    const localParts = [];
    const centralParts = [];
    let offset = 0;

    for (const entry of entries) {
      const nameBytes = enc.encode(entry.name);
      const dataBytes = enc.encode(entry.content);
      const crc = crc32(dataBytes);
      const size = dataBytes.length;

      const lh = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(lh.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0x0800, true);
      lv.setUint16(8, 0, true);
      lv.setUint16(10, 0, true);
      lv.setUint16(12, 0x5421, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, size, true);
      lv.setUint32(22, size, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);
      lh.set(nameBytes, 30);
      localParts.push(lh, dataBytes);

      const ch = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(ch.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, 0, true);
      cv.setUint16(14, 0x5421, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, size, true);
      cv.setUint32(24, size, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      ch.set(nameBytes, 46);
      centralParts.push(ch);

      offset += lh.length + size;
    }

    const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, entries.length, true);
    ev.setUint16(10, entries.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);

    const out = new Uint8Array(offset + centralSize + 22);
    let pos = 0;
    for (const p of localParts) { out.set(p, pos); pos += p.length; }
    for (const p of centralParts) { out.set(p, pos); pos += p.length; }
    out.set(eocd, pos);
    return out;
  }

  function exportExcel() {
    const includeHtml = true;
    const onlyArticles = state.articles.filter((r) => r.recordType === 'Article');
    const foldersWithArticles = state.folders.filter((f) => f.articleCount > 0).length;
    const emptyFolderCount = state.folders.length - foldersWithArticles;

    // Sheet 1: Summary
    const acc = computeScanAccuracy();
    const summaryRows = [
      ['Metric', 'Value'],
      ['Product / Root Folder', state.rootName],
      ['Full Path', state.rootPath],
      ['Exported At', new Date().toLocaleString()],
      ['Scanner Version', 'ePilot v' + VERSION],
      ['Scan Accuracy (%)', acc.pct + '% (' + acc.checksPassed + '/' + acc.totalChecks + ' checks passed)'],
      ['Total Folders Scanned', state.folders.length],
      ['Folders With Articles', foldersWithArticles],
      ['Empty Structural Folders', emptyFolderCount],
      ['Total Articles', onlyArticles.length],
      ['Checked Out (Locked)', state.stats.checkedOutArticles],
      ['Empty Body Articles', state.stats.emptyArticles],
      ['Errors', state.errors.length],
      ['', ''],
      [{ v: 'Folder Path', s: 1 }, { v: 'Article Count', s: 1 }],
      ...state.folders.map((f) => [f.path, f.articleCount]),
    ];
    const sheetSummary = buildWorksheetXml(summaryRows, [65, 28], { freezeHeader: true });

    // Sheet 2: Articles
    const headers = [
      'Record Type', 'Folder Path', 'Folder Name', 'Folder ID',
      'Article Title', 'Article ID', 'Numeric ID', 'Workflow Stage',
      'Availability Badge', 'Available', 'Checked Out', 'Checked Out By',
      'Last Modified By', 'Last Modified On', 'Language', 'Availability Date',
      'Article Type', 'AI Instant Answer', 'Custom Attributes', 'Article URL',
      'Is Empty', 'Word Count', 'Images', 'Links', 'Tables', 'Body Text',
    ];
    const widths = [
      14, 52, 28, 18,
      36, 15, 18, 15,
      16, 10, 12, 18,
      18, 20, 14, 20,
      14, 18, 36, 46,
      10, 12, 9, 9, 9, 70,
    ];
    if (includeHtml) {
      headers.push('Body HTML');
      widths.push(70);
    }

    const articleRows = [headers];
    for (const r of state.articles) {
      const toNum = (v) => (v === '' || v === null || v === undefined ? '' : Number(v));
      const row = [
        r.recordType,
        r.folderPath,
        r.folderName,
        String(r.folderId || ''),
        r.title,
        r.articleId,
        String(r.numericId || ''),
        r.stage,
        r.availabilityBadge,
        r.isAvailable,
        r.isCheckedOut,
        r.checkedOutBy,
        r.lastModifiedBy,
        r.lastModifiedOn,
        r.language,
        r.availabilityDate,
        r.articleType,
        r.aiInstantAnswer,
        r.customAttributes,
        r.articleUrl ? { link: r.articleUrl, text: r.articleUrl, s: 2 } : '',
        r.isEmpty,
        toNum(r.wordCount),
        toNum(r.imageCount),
        toNum(r.linkCount),
        toNum(r.tableCount),
        { v: r.bodyText || '', s: 3 },
      ];
      if (includeHtml) row.push({ v: r.bodyHtml || '', s: 3 });
      articleRows.push(row);
    }
    const sheetArticles = buildWorksheetXml(articleRows, widths, { freezeHeader: true, autoFilter: true });

    // Sheet 3: Folders
    const folderRows = [
      ['Folder Path', 'Folder Name', 'Folder ID', 'Depth', 'Leaf Folder', 'Article Count', 'Status'],
      ...state.folders.map((f) => [
        f.path,
        f.name,
        String(f.folderId || ''),
        f.relativeDepth,
        f.isLeaf ? 'Yes' : 'No',
        f.articleCount,
        f.articleCount > 0 ? 'Has Articles' : 'Empty',
      ]),
    ];
    const sheetFolders = buildWorksheetXml(folderRows, [62, 32, 18, 10, 12, 14, 15], { freezeHeader: true, autoFilter: true });

    const stylesXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      '<fonts count="3">' +
        '<font><sz val="11"/><name val="Calibri"/></font>' +
        '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>' +
        '<font><u/><sz val="11"/><color rgb="FF0563C1"/><name val="Calibri"/></font>' +
      '</fonts>' +
      '<fills count="3">' +
        '<fill><patternFill patternType="none"/></fill>' +
        '<fill><patternFill patternType="gray125"/></fill>' +
        '<fill><patternFill patternType="solid"><fgColor rgb="FF1E3A8A"/><bgColor indexed="64"/></patternFill></fill>' +
      '</fills>' +
      '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '<cellXfs count="4">' +
        '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
        '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center"/></xf>' +
        '<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
        '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf>' +
      '</cellXfs>' +
      '</styleSheet>';

    const contentTypesXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
      '<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
      '<Override PartName="/xl/worksheets/sheet3.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
      '</Types>';

    const rootRelsXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
      '</Relationships>';

    const workbookXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      '<sheets>' +
        '<sheet name="Summary" sheetId="1" r:id="rId1"/>' +
        '<sheet name="Articles" sheetId="2" r:id="rId2"/>' +
        '<sheet name="Folders" sheetId="3" r:id="rId3"/>' +
      '</sheets>' +
      '</workbook>';

    const workbookRelsXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>' +
      '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet3.xml"/>' +
      '<Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
      '</Relationships>';

    const xlsxBytes = makeZipUint8([
      { name: '[Content_Types].xml', content: contentTypesXml },
      { name: '_rels/.rels', content: rootRelsXml },
      { name: 'xl/workbook.xml', content: workbookXml },
      { name: 'xl/_rels/workbook.xml.rels', content: workbookRelsXml },
      { name: 'xl/styles.xml', content: stylesXml },
      { name: 'xl/worksheets/sheet1.xml', content: sheetSummary },
      { name: 'xl/worksheets/sheet2.xml', content: sheetArticles },
      { name: 'xl/worksheets/sheet3.xml', content: sheetFolders },
    ]);

    const filename = `${sanitizeFilename(state.rootName)}_v${VERSION}_${timestampSlug()}.xlsx`;
    triggerDownload(
      xlsxBytes,
      filename,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
  }

  function exportJSON() {
    const payload = {
      scannerVersion: VERSION,
      exportedAt: new Date().toISOString(),
      sourceHost: window.location.origin,
      rootFolder: state.rootName,
      rootPath: state.rootPath,
      summary: {
        totalFolders: state.folders.length,
        totalArticles: state.stats.articlesDone,
        emptyArticles: state.stats.emptyArticles,
        checkedOutArticles: state.stats.checkedOutArticles,
        errors: state.errors.length,
      },
      folders: state.folders.map((f) => ({
        path: f.path,
        name: f.name,
        folderId: f.folderId,
        level: f.level,
        relativeDepth: f.relativeDepth,
        isLeaf: f.isLeaf,
        articleCount: f.articleCount,
      })),
      articles: state.articles,
      errors: state.errors,
    };
    const filename = `${sanitizeFilename(state.rootName)}_${timestampSlug()}.json`;
    triggerDownload(JSON.stringify(payload, null, 2), filename, 'application/json;charset=utf-8;');
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function buildHTMLReportDocument(reportObj) {
    const dataJson = JSON.stringify(reportObj).replace(/</g, '\\u003c');
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>ePilot Report — ${escapeHtml(reportObj.rootName || 'Folder')}</title>
<style>
  :root {
    --bg: #f1f5f9; --surface: #ffffff; --elev: #f8fafc; --inset: #f1f5f9;
    --border: #cbd5e1; --text: #0f172a; --muted: #475569; --dim: #64748b;
    --accent: #2563eb; --accent-soft: #eff6ff; --accent-text: #1d4ed8;
    --ok-bg: #dcfce7; --ok-tx: #166534;
    --warn-bg: #fef3c7; --warn-tx: #92400e;
    --err-bg: #fee2e2; --err-tx: #991b1b;
    --paper: #ffffff; --paper-tx: #111827;
  }
  * { box-sizing: border-box; }
  html, body { height: 100%; margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto, sans-serif; background: var(--bg); color: var(--text); overflow: hidden; }
  .topbar { height: 36px; background: var(--surface); border-bottom: 1px solid var(--border); padding: 0 14px; display: flex; align-items: center; justify-content: space-between; gap: 12px; }
  .brand { display: flex; align-items: center; gap: 8px; min-width: 0; }
  .brand h1 { margin: 0; font-size: 13.5px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .top-right { display: flex; align-items: center; gap: 8px; flex-shrink: 0; font-size: 11px; color: var(--dim); white-space: nowrap; }
  .btn { background: var(--elev); color: var(--text); border: 1px solid var(--border); border-radius: 6px; padding: 3.5px 9px; font-size: 11px; font-weight: 600; cursor: pointer; display: inline-flex; align-items: center; gap: 5px; text-decoration: none; }
  .btn:hover { filter: brightness(0.97); }
  .btn.primary { background: var(--accent); color: #fff; border-color: transparent; }
  body[data-hide-fix="1"] .rep-rv-fixall, body[data-hide-fix="1"] .rep-rv-fix-btn, body[data-hide-fix="1"] #bulk-fix-bar { display: none !important; }
  .bulk-fix-bar { display: inline-flex; align-items: center; gap: 6px; flex-shrink: 0; }
  .btn-af-all { background: linear-gradient(180deg, #059669 0%, #047857 100%); color: #ffffff; border: 1px solid #047857; border-radius: 6px; padding: 4px 10px; font-size: 11px; font-weight: 700; cursor: pointer; display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
  .btn-af-all:hover:not(:disabled) { filter: brightness(1.06); }
  .btn-af-all:disabled { opacity: 0.72; cursor: wait; }
  .btn-apply-all { background: linear-gradient(180deg, #0284c7 0%, #0369a1 100%); color: #ffffff; border: 1px solid #0369a1; border-radius: 6px; padding: 4px 10px; font-size: 11px; font-weight: 700; cursor: pointer; display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
  .btn-apply-all:hover:not(:disabled) { filter: brightness(1.06); }
  .btn-apply-all:disabled { opacity: 0.72; cursor: wait; }
  .btn-reset-all { background: #fffbeb; color: #92400e; border: 1px solid #fcd34d; border-radius: 6px; padding: 4px 8px; font-size: 11px; font-weight: 700; cursor: pointer; white-space: nowrap; }
  .btn-reset-all:hover:not(:disabled) { background: #fef3c7; }
  .af-done-pill { display: inline-flex; align-items: center; gap: 4px; background: #ecfdf5; color: #047857; border: 1px solid #a7f3d0; border-radius: 999px; padding: 2.5px 9px; font-size: 11px; font-weight: 700; white-space: nowrap; }
  .dl-menu-wrap { position: relative; display: inline-flex; }
  .dl-menu { display: none; position: absolute; top: calc(100% + 5px); right: 0; min-width: 196px; background: #ffffff; border: 1px solid #cbd5e1; border-radius: 9px; box-shadow: 0 10px 26px rgba(15,23,42,0.16); padding: 4px; z-index: 9999; flex-direction: column; gap: 2px; }
  .dl-menu.open { display: flex; }
  .dl-menu-item { display: flex; flex-direction: column; align-items: flex-start; gap: 1px; width: 100%; text-align: left; background: transparent; border: none; border-radius: 6px; padding: 6px 8px; cursor: pointer; color: #0f172a; font-family: inherit; }
  .dl-menu-item:hover { background: #f1f5f9; }
  .dl-menu-item strong { font-size: 11.5px; font-weight: 700; color: #0f172a; }
  .dl-menu-item span { font-size: 10px; color: #64748b; }
  .workspace { --tree-w: 270px; display: grid; grid-template-columns: var(--tree-w) 5px minmax(0, 1fr); height: calc(100vh - 36px); }
  .pane { display: flex; flex-direction: column; min-height: 0; min-width: 0; overflow: hidden; background: var(--surface); }
  .pane:last-child { background: var(--bg); }
  .splitter { width: 5px; cursor: col-resize; background: linear-gradient(to right, var(--surface) 0, var(--surface) 2px, var(--border) 2px, var(--border) 3px, var(--bg) 3px); transition: background 0.12s; user-select: none; touch-action: none; }
  .splitter:hover, .splitter.dragging { background: linear-gradient(to right, transparent 1px, #3b82f6 1px, #3b82f6 4px, transparent 4px); }
  .pane-head { padding: 9px 12px; border-bottom: 1px solid var(--border); display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-shrink: 0; background: var(--surface); }
  .pane-title { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: var(--muted); }
  .pane-scroll { flex: 1; overflow-y: auto; min-height: 0; padding: 6px; }
  .tr-f-row { display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 4.5px 6px; border-radius: 6px; cursor: pointer; font-size: 12px; font-weight: 600; color: var(--text); user-select: none; transition: background 0.12s; }
  .tr-f-row:hover { background: #f1f5f9; }
  .tr-f-row.empty-f { color: var(--dim); }
  .tr-f-l { display: flex; align-items: center; gap: 5px; min-width: 0; flex: 1; }
  .tr-name { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .tr-cnt { font-size: 10px; padding: 1px 6px; border-radius: 999px; background: var(--inset); color: var(--muted); font-weight: 700; flex-shrink: 0; font-variant-numeric: tabular-nums; }
  .tr-a-row { position: relative; display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 4px 7px; border-radius: 6px; cursor: pointer; font-size: 12px; color: #334155; user-select: none; transition: background 0.12s, color 0.12s; }
  .tr-a-row:hover { background: #f1f5f9; color: #0f172a; }
  .tr-a-row.active { background: #dbeafe; color: #1d4ed8; font-weight: 600; }
  .tr-a-l { display: flex; align-items: center; gap: 6px; min-width: 0; flex: 1; }
  .tr-dot { width: 7px; height: 7px; border-radius: 999px; flex-shrink: 0; }
  .tr-dot-warn { background: #d97706; }
  .tr-dot-err { background: #dc2626; }
  .search-box { padding: 8px 10px; border-bottom: 1px solid var(--border); display: flex; flex-direction: column; gap: 6px; background: var(--surface); flex-shrink: 0; }
  .search-wrap { position: relative; display: flex; align-items: center; }
  .search-box input { width: 100%; background: var(--inset); color: var(--text); border: 1px solid var(--border); border-radius: 7px; padding: 6px 26px 6px 10px; font-size: 12px; outline: none; }
  .search-box input:focus { border-color: var(--accent); background: #ffffff; }
  .search-clear { position: absolute; right: 6px; border: none; background: transparent; color: var(--muted); cursor: pointer; font-size: 14px; line-height: 1; padding: 2px 5px; border-radius: 4px; display: none; }
  .search-clear:hover { color: var(--text); background: var(--elev); }
  .chips { display: flex; gap: 4px; flex-wrap: wrap; align-items: center; }
  .chip { background: var(--inset); color: var(--muted); border: 1px solid var(--border); border-radius: 999px; padding: 2.5px 8px; font-size: 10.5px; font-weight: 600; cursor: pointer; }
  .chip.active { background: var(--accent); color: #fff; border-color: transparent; }
  .badge { font-size: 10px; padding: 1.5px 6px; border-radius: 999px; font-weight: 600; }
  .b-id { background: var(--accent-soft); color: var(--accent-text); }
  .b-ok { background: var(--ok-bg); color: var(--ok-tx); }
  .b-warn { background: var(--warn-bg); color: var(--warn-tx); }
  .b-err { background: var(--err-bg); color: var(--err-tx); }
  .reader-head { padding: 5px 16px 6px; background: var(--surface); border-bottom: 1px solid #e2e8f0; flex-shrink: 0; display: flex; flex-direction: column; gap: 2px; min-width: 0; }
  .reader-bc { font-size: 10.5px; color: var(--dim); line-height: 1.3; word-break: break-word; cursor: pointer; transition: color 0.12s; }
  .reader-bc:hover { color: #1d4ed8; }
  .reader-title-wrap { display: flex; align-items: center; gap: 7px; min-width: 0; }
  .reader-title-wrap h2 { margin: 0; font-size: 14.5px; line-height: 1.22; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
  .reader-actions { display: flex; gap: 5px; flex-wrap: wrap; align-items: center; }
  .reader-actions .btn { padding: 3.5px 8px; font-size: 11px; }
  .btn.is-on { background: #eff6ff; color: #1d4ed8; border-color: #93c5fd; }
  .rep-apply-group { display: none; align-items: center; border-radius: 6px; overflow: hidden; border: 1px solid #059669; }
  .rep-apply-sel { background: #ecfdf5; color: #065f46; border: none; border-right: 1px solid #a7f3d0; padding: 3.5px 4px 3.5px 7px; font-size: 11px; font-weight: 600; cursor: pointer; outline: none; width: auto; }
  .rep-apply { background: #059669; color: #ffffff; border: none; padding: 3.5px 9px; font-size: 11px; font-weight: 700; cursor: pointer; white-space: nowrap; }
  .rep-apply:hover { background: #047857; }
  .rep-apply:disabled { opacity: 0.6; cursor: wait; }
  .rep-msg { display: none; padding: 5px 16px; font-size: 11.5px; font-weight: 600; border-bottom: 1px solid #cbd5e1; flex-shrink: 0; }
  .rep-msg.is-ok { display: block; background: #ecfdf5; color: #065f46; border-color: #a7f3d0; }
  .rep-msg.is-warn { display: block; background: #fffbeb; color: #92400e; border-color: #fde68a; }
  .rep-msg.is-err { display: block; background: #fef2f2; color: #991b1b; border-color: #fecaca; }
  .reader-bar { padding: 4px 16px; background: var(--surface); border-bottom: 1px solid var(--border); display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; flex-shrink: 0; }
  .vtabs { display: flex; gap: 2px; background: var(--inset); padding: 2px; border-radius: 6px; }
  .vtab { border: none; background: transparent; color: var(--muted); padding: 3px 9px; border-radius: 4px; font-size: 11px; font-weight: 600; cursor: pointer; }
  .vtab.active { background: var(--surface); color: var(--text); box-shadow: 0 1px 2px rgba(0,0,0,0.14); }
  .props-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 8px; padding: 10px 16px; background: var(--elev); border-bottom: 1px solid var(--border); font-size: 11.5px; flex-shrink: 0; }
  .props-grid b { color: var(--muted); font-weight: 600; display: block; font-size: 10px; text-transform: uppercase; letter-spacing: 0.03em; margin-bottom: 2px; }
  .reader-body { flex: 1; min-height: 0; min-width: 0; overflow: hidden; background: #eef0f4; display: flex; flex-direction: column; }
  .reader-body.is-preview-only { overflow-y: auto; padding: 16px 22px 40px; display: block; }
  .reader-split { --rep-split-l: 46%; flex: 1; min-height: 0; display: grid; grid-template-columns: var(--rep-split-l) 6px minmax(0, 1fr); overflow: hidden; }
  .reader-body.is-preview-only .reader-split { display: block; overflow: visible; }
  .reader-body.is-preview-only .rep-code-pane, .reader-body.is-preview-only .rep-split-bar { display: none !important; }
  .rep-code-pane { display: flex; flex-direction: column; min-width: 0; min-height: 0; background: #1e1e1e; overflow: hidden; }
  .rep-code-top { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; row-gap: 4px; column-gap: 8px; background: #252526; border-bottom: 1px solid #333333; padding: 5px 12px; font-size: 11px; color: #94a3b8; font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; flex-shrink: 0; }
  .rep-code-l { display: inline-flex; align-items: center; gap: 6px; flex-shrink: 0; }
  .rep-code-r { display: inline-flex; align-items: center; gap: 6px; flex-shrink: 0; white-space: nowrap; }
  .rep-ro-pill { font-size: 10px; font-weight: 700; padding: 1.5px 7px; border-radius: 999px; background: #334155; color: #cbd5e1; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; white-space: nowrap; flex-shrink: 0; }
  .rep-ro-pill.is-edit { background: rgba(37,99,235,0.34); color: #93c5fd; }
  .rep-code-btn { background: transparent; color: #cbd5e1; border: 1px solid #3f3f46; border-radius: 4px; padding: 1.5px 7px; font-size: 10px; font-weight: 600; cursor: pointer; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; white-space: nowrap; display: inline-flex; align-items: center; justify-content: center; }
  .rep-code-btn:hover { background: #334155; color: #ffffff; border-color: #64748b; }
  .rep-copy-icon { width: 22px; height: 20px; padding: 0; }
  .rep-fmt-btn { display: none; }
  .rep-code-pane.is-editing .rep-fmt-btn { display: inline-block; }
  .rep-code-pane:not(.is-editing) .rep-editor { caret-color: transparent; }
  .rep-code-stage { position: relative; flex: 1; min-width: 0; min-height: 0; overflow: hidden; background: #1e1e1e; }
  .rep-code-hl, .rep-editor { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; padding: 12px 14px; border: none; font-size: 12px; line-height: 1.6; tab-size: 2; font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; white-space: pre-wrap; overflow-wrap: anywhere; word-break: break-word; overflow-y: auto; overflow-x: hidden; letter-spacing: 0; scrollbar-width: thin; scrollbar-color: #424242 #1e1e1e; }
  .rep-code-hl::-webkit-scrollbar, .rep-editor::-webkit-scrollbar { width: 10px; height: 10px; }
  .rep-code-hl::-webkit-scrollbar-track, .rep-editor::-webkit-scrollbar-track { background: #1e1e1e; }
  .rep-code-hl::-webkit-scrollbar-thumb, .rep-editor::-webkit-scrollbar-thumb { background: #424242; border: 2px solid #1e1e1e; border-radius: 6px; }
  .rep-code-hl::-webkit-scrollbar-thumb:hover, .rep-editor::-webkit-scrollbar-thumb:hover { background: #5a5a5a; }
  .rep-code-hl { pointer-events: none; color: #d4d4d4; background: #1e1e1e; z-index: 1; }
  .rep-editor { background: transparent; color: transparent; caret-color: #ffffff; resize: none; outline: none; z-index: 2; }
  .rep-editor::selection { background: rgba(38,79,120,0.72); color: transparent; }
  .hl-tag { color: #569cd6; } .hl-br { color: #808080; } .hl-attr { color: #9cdcfe; } .hl-val { color: #ce9178; } .hl-com { color: #6a9955; font-style: italic; }
  .rep-split-bar { width: 6px; cursor: col-resize; background: linear-gradient(to right, #252526 0, #252526 2px, #475569 2px, #475569 4px, #eef0f4 4px); user-select: none; touch-action: none; }
  .rep-split-bar:hover, .rep-split-bar.dragging { background: linear-gradient(to right, transparent 1px, #3b82f6 1px, #3b82f6 5px, transparent 5px); }
  .rep-rend-pane { position: relative; overflow-y: auto; padding: 14px 18px 40px; min-width: 0; min-height: 0; background: #eef0f4; }
  .rep-top-btn { display: none; position: fixed; right: 26px; bottom: 22px; width: 34px; height: 34px; border-radius: 999px; border: none; background: #2563eb; color: #ffffff; cursor: pointer; align-items: center; justify-content: center; box-shadow: 0 4px 14px rgba(37,99,235,0.42); z-index: 40; transition: transform 0.14s, background 0.14s; }
  .rep-top-btn:hover { background: #1d4ed8; transform: translateY(-1px); }
  .rep-top-btn.is-show { display: inline-flex; }
  .reader-body.is-preview-only .rep-rend-pane { padding: 0; overflow: visible; }
  .rep-card { max-width: 960px; margin: 0 auto; background: #ffffff; color: #000000; border: 1px solid #e2e8f0; border-radius: 10px; box-shadow: 0 8px 28px rgba(15,23,42,0.09); padding: 24px 36px; font-family: "Calibre", sans-serif; font-size: 18px; line-height: 22px; overflow: hidden; }
  .reader-body.is-preview-only .rep-card { padding: 30px 40px; }
  .rep-card.is-editing { outline: none; border-color: #93c5fd; box-shadow: 0 0 0 2px rgba(37,99,235,0.14), 0 8px 28px rgba(15,23,42,0.09); }
  .rep-card:not(.is-editing) img { cursor: zoom-in; }
  .rep-card #custom-article-div { max-width: 100%; }
  .rep-card div { margin-top: 16px; margin-bottom: 16px; }
  .rep-card .intro { margin-top: 30px; }
  .rep-card .intro::first-letter { font-size: 25px; font-weight: 700; color: #333333; background-color: transparent; }
  .rep-card h1 { font-size: 20px; font-weight: 700; text-transform: uppercase; color: #333333; margin: 0 0 14px; }
  .rep-card h2 { background-color: transparent; border-top: 2px dotted #333333; color: #333333; font-size: 20px; font-weight: 700; padding-top: 10px; text-transform: uppercase; margin-top: 40px; margin-bottom: 16px; }
  .rep-card h3 { background-color: transparent; color: #333333; font-size: 17px; font-weight: 700; margin-top: 30px; margin-bottom: 12px; text-transform: uppercase; }
  .rep-card h4 { background-color: transparent; color: #333333; font-size: 17px; font-weight: 700; margin-top: 16px; margin-bottom: 8px; }
  .rep-card p { margin: 12px 0; }
  .rep-card ol, .rep-card ul { margin: 12px 0; padding-left: 32px; }
  .rep-card ol ol, .rep-card ul ol { list-style: lower-alpha; }
  .rep-card ol ol ol { list-style: lower-roman; }
  .rep-card li { margin-bottom: 6px; margin-top: 6px; }
  .rep-card em, .rep-card i { font-style: italic; }
  .rep-card img { max-width: 100%; height: auto; }
  .rep-card a:link, .rep-card a:visited { background-color: transparent; color: #333333; text-decoration: underline; }
  .rep-card a:hover { color: #c8a040; background-color: transparent; }
  .rep-card a[class~="pdf"] { padding-left: 20px; padding-top: 10px; background: transparent url("data:image/gif;base64,R0lGODdhEAAQAPcAAAAAAIAAAACAAICAAAAAgIAAgACAgICAgAAAAISEBISEhMTExP///wQE/Pz8BNzc3AwMDPw0BLS0tMzMzAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAMDAwP8AAAD/AP//AAAA//8A/wD//////ywAAAAAEAAQAEAIcwAZCERAsKBBBAITQnjA8IEEBRIaPiAYoaJFiwgkIhzoEKLEhgdDZkRQcSODhQ3xRdSosOGEiA8lyDQJQYGCjyw54nwAIQJCkhcvZoSAAAJRkQUfMGBIU+KEmzlPSlTwNCrKBRBV4rOpwCSCh1Bx0kRqMCAAOw==") no-repeat center left; }
  .rep-card a[class~="dwg"] { padding-left: 20px; padding-top: 10px; background: transparent url("data:image/gif;base64,R0lGODlhEAAQAPcAAAAAAIAAAACAAICAAAAAgIAAgACAgICAgAQEBMQEBAQExMTExEQE/PwEBAQE/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAMDAwP8AAAD/AP//AAAA//8A/wD//////ywAAAAAEAAQAEAIXwAXCBxI0MECgwQJKnDAkCGDgwIRClwoUWCDBQoSUmSYEGJHiAYRXhy4UWJFkg0dktTI8WODhi9THnQwcuTEkx4rbiy4oIHPnylb2lQYFMHPhTGDtpzIcunABCw/LggIADs=") no-repeat center left; }
  .rep-card a[class~="doc"] { padding-left: 20px; padding-top: 10px; background: transparent url("data:image/gif;base64,R0lGODdhEAAQAPcAAAAAAIAAAACAAICAAAAAgIAAgACAgICAgAAAAISEBISEhMTExP///wQE/Pz8BNzc3AwMDPw0BLS0tMzMzAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAMDAwP8AAAD/AP//AAAA//8A/wD//////ywAAAAAEAAQAEAIdAAZCFRAsKBBgQwaJESwAEGDBQwYToA4waHFBhclUkSAUAFCgRMnMqiIsWTGgRETqsQYsSHElw4/ftTIoGHHBThz6rSJUuZAjil9qoyIoKjFiApLgqxZFOnFhBSZcozJcqjAhhlNKkTIk4FHoVeBejVKtmxAADs=") no-repeat center left; }
  .rep-card a[class~="xls"], .rep-card a[class~="xlsx"] { padding-left: 20px; padding-top: 10px; background: transparent url("data:image/gif;base64,R0lGODdhEAAQAPcAAAAAAIAAAACAAICAAAAAgIAAgACAgICAgAQEBISEhMTExASEBPz8/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAMDAwP8AAAD/AP//AAAA//8A/wD//////ywAAAAAEAAQAEAIbwAZCExAsKBBgQwWJFC4IOHCBAoiMlCAoCHDhwojKpiIAGGCiRpBbqR40aPCgQw6CrT4UKNEkhgXOmw4UiUDiC5zUvSIsOdNlTFvMhSIoGhHlhc3TuQ4c6bMpRRjIu25E+XKh1BtfvRJVavRr2ADAgA7") no-repeat center left; }
  .rep-card .tko-tbl-wrap { width: 100%; max-width: 100%; overflow-x: auto; margin: 14px 0; }
  .rep-card table { border-collapse: separate; border-spacing: 2px; max-width: 100%; margin: 0; font-size: 18px; }
  .rep-card td { color: #000000; background-color: #eeeeee; border: none; font-size: 18px; padding: 2px 10px; vertical-align: middle; overflow-wrap: break-word; }
  .rep-card th { text-align: center; vertical-align: middle; color: #ffffff; background-color: #3c3c3c; border: none; font-size: 18px; font-weight: 700; padding: 2px 5px; }
  .rep-card th.head { padding: 5px 10px; }
  .rep-card td[align="center"], .rep-card th[align="center"], .rep-card .cm { text-align: center; }
  .rep-card table.nb, .rep-card table.nb td, .rep-card table.nb th, .rep-card table.nb tr { border: none; background-color: transparent; color: #000000; padding: 0.2em 0.5em; font-size: 1em; vertical-align: text-top; }
  .rep-card .quick-box > :first-child { background-color: #eeeeee; font-weight: 700; margin: 5px 0; padding: 5px 5px 0 5px; text-transform: uppercase; }
  .rep-card .ref-target { display: none; }
  .rep-card .ref-target.is-open { display: block; margin: 10px 0 14px; }
  .rep-card .ref-modal, .rep-card .ref-modeless, .rep-card .ref-overlay { background: transparent url("data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAwAAAALCAYAAABLcGxfAAAAGXRFWHRTb2Z0d2FyZQBBZG9iZSBJbWFnZVJlYWR5ccllPAAAAyBpVFh0WE1MOmNvbS5hZG9iZS54bXAAAAAAADw/eHBhY2tldCBiZWdpbj0i77u/IiBpZD0iVzVNME1wQ2VoaUh6cmVTek5UY3prYzlkIj8+IDx4OnhtcG1ldGEgeG1sbnM6eD0iYWRvYmU6bnM6bWV0YS8iIHg6eG1wdGs9IkFkb2JlIFhNUCBDb3JlIDUuMC1jMDYwIDYxLjEzNDc3NywgMjAxMC8wMi8xMi0xNzozMjowMCAgICAgICAgIj4gPHJkZjpSREYgeG1sbnM6cmRmPSJodHRwOi8vd3d3LnczLm9yZy8xOTk5LzAyLzIyLXJkZi1zeW50YXgtbnMjIj4gPHJkZjpEZXNjcmlwdGlvbiByZGY6YWJvdXQ9IiIgeG1sbnM6eG1wPSJodHRwOi8vbnMuYWRvYmUuY29tL3hhcC8xLjAvIiB4bWxuczp4bXBNTT0iaHR0cDovL25zLmFkb2JlLmNvbS94YXAvMS4wL21tLyIgeG1sbnM6c3RSZWY9Imh0dHA6Ly9ucy5hZG9iZS5jb20veGFwLzEuMC9zVHlwZS9SZXNvdXJjZVJlZiMiIHhtcDpDcmVhdG9yVG9vbD0iQWRvYmUgUGhvdG9zaG9wIENTNSBXaW5kb3dzIiB4bXBNTTpJbnN0YW5jZUlEPSJ4bXAuaWlkOjJFMDNCOUNCMEI5QTExRTNBMEU2QjRFREM5RDI5NEQzIiB4bXBNTTpEb2N1bWVudElEPSJ4bXAuZGlkOjJFMDNCOUNDMEI5QTExRTNBMEU2QjRFREM5RDI5NEQzIj4gPHhtcE1NOkRlcml2ZWRGcm9tIHN0UmVmOmluc3RhbmNlSUQ9InhtcC5paWQ6MkUwM0I5QzkwQjlBMTFFM0EwRTZCNEVEQzlEMjk0RDMiIHN0UmVmOmRvY3VtZW50SUQ9InhtcC5kaWQ6MkUwM0I5Q0EwQjlBMTFFM0EwRTZCNEVEQzlEMjk0RDMiLz4gPC9yZGY6RGVzY3JpcHRpb24+IDwvcmRmOlJERj4gPC94OnhtcG1ldGE+IDw/eHBhY2tldCBlbmQ9InIiPz71eb3CAAAAYElEQVR42mL8//8/AwiYm5tDGHjAyZMnGVnQxBjxqAcbyIJmMi5b4AaxIAn8x2EDiiFMDCQCdD8w/DU4hcJnvmDGQJENFDvpP7oT0D3Oghwp0AjEphgjWP9jUYgVAAQYAJIAGHHmf8XkAAAAAElFTkSuQmCC") no-repeat center right; display: inline; padding-right: 15px; padding-top: 5px; color: #333333; text-decoration: none; border-bottom: 1px dotted; white-space: nowrap; cursor: pointer; }
  .rep-card .ref-dynamic { background: transparent url("data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAwAAAALCAYAAABLcGxfAAAAGXRFWHRTb2Z0d2FyZQBBZG9iZSBJbWFnZVJlYWR5ccllPAAAAyBpVFh0WE1MOmNvbS5hZG9iZS54bXAAAAAAADw/eHBhY2tldCBiZWdpbj0i77u/IiBpZD0iVzVNME1wQ2VoaUh6cmVTek5UY3prYzlkIj8+IDx4OnhtcG1ldGEgeG1sbnM6eD0iYWRvYmU6bnM6bWV0YS8iIHg6eG1wdGs9IkFkb2JlIFhNUCBDb3JlIDUuMC1jMDYwIDYxLjEzNDc3NywgMjAxMC8wMi8xMi0xNzozMjowMCAgICAgICAgIj4gPHJkZjpSREYgeG1sbnM6cmRmPSJodHRwOi8vd3d3LnczLm9yZy8xOTk5LzAyLzIyLXJkZi1zeW50YXgtbnMjIj4gPHJkZjpEZXNjcmlwdGlvbiByZGY6YWJvdXQ9IiIgeG1sbnM6eG1wPSJodHRwOi8vbnMuYWRvYmUuY29tL3hhcC8xLjAvIiB4bWxuczp4bXBNTT0iaHR0cDovL25zLmFkb2JlLmNvbS94YXAvMS4wL21tLyIgeG1sbnM6c3RSZWY9Imh0dHA6Ly9ucy5hZG9iZS5jb20veGFwLzEuMC9zVHlwZS9SZXNvdXJjZVJlZiMiIHhtcDpDcmVhdG9yVG9vbD0iQWRvYmUgUGhvdG9zaG9wIENTNSBXaW5kb3dzIiB4bXBNTTpJbnN0YW5jZUlEPSJ4bXAuaWlkOjgwRTkxNTgzMEI5QzExRTM4MzMxOEE3NjZBNjE1QzdEIiB4bXBNTTpEb2N1bWVudElEPSJ4bXAuZGlkOjgwRTkxNTg0MEI5QzExRTM4MzMxOEE3NjZBNjE1QzdEIj4gPHhtcE1NOkRlcml2ZWRGcm9tIHN0UmVmOmluc3RhbmNlSUQ9InhtcC5paWQ6ODBFOTE1ODEwQjlDMTFFMzgzMzE4QTc2NkE2MTVDN0QiIHN0UmVmOmRvY3VtZW50SUQ9InhtcC5kaWQ6ODBFOTE1ODIwQjlDMTFFMzgzMzE4QTc2NkE2MTVDN0QiLz4gPC9yZGY6RGVzY3JpcHRpb24+IDwvcmRmOlJERj4gPC94OnhtcG1ldGE+IDw/eHBhY2tldCBlbmQ9InIiPz6oXZJRAAAAfklEQVR42pRRwQ2AMAiE6kA+DH12HDfoEN2svrqQwWrgUaU1kjRpgDs4DomI4Tsw53x/Zk0MmhtCBz9DJ8Cx7GbDVMgGSLGnh733b4Bo4ZSSiYox2hqugpWrRNgARAcO7zvyQVdT9hACuGoICuvz2ROYGfQCPdOUfd0QTgEGANTfJxes3ahnAAAAAElFTkSuQmCC") no-repeat center right; display: inline; padding-right: 15px; padding-top: 5px; color: #333333; text-decoration: none; border-bottom: 1px dotted; white-space: nowrap; cursor: pointer; }
  .rep-card .ref-modal:hover, .rep-card .ref-dynamic:hover { color: #c8a040; background-color: transparent; }
  .rep-card .tko-box { border: 2px solid #3c3c3c; display: block; width: fit-content; max-width: 100%; margin: 16px 0; background: #ffffff; }
  .rep-card .tko-box-hdr { background-color: #3c3c3c; color: #ffffff; font-weight: 700; margin: 0; padding: 4px 4px 1px 4px; }
  .rep-card .tko-box-body { margin: 0; padding: 4px; width: auto; color: #000000; }
  .rep-card .tko-box.is-caution { border-color: #eea337; } .rep-card .tko-box.is-caution .tko-box-hdr { background-color: #eea337; }
  .rep-card .tko-box.is-warning, .rep-card .tko-box.is-danger { border-color: #d31145; } .rep-card .tko-box.is-warning .tko-box-hdr, .rep-card .tko-box.is-danger .tko-box-hdr { background-color: #d31145; }
  .rep-card .tko-box.is-important { border-color: #1d4ed8; } .rep-card .tko-box.is-important .tko-box-hdr { background-color: #2563eb; }
  .rep-card div.product_info2 { margin-top: 40px; } .rep-card div.lit_name { font-weight: 400; margin-top: 40px; margin-bottom: 5px; } .rep-card div.lit_info { font-weight: 400; margin: 5px 0; } .rep-card div.lit_info2 { color: #64a539; font-weight: 400; margin: 5px 0; }
  .rep-card .tc-loc, .rep-card .tc-term, .rep-card .tc-value { font-style: italic; } .rep-card .tc-part, .rep-card .tc-ui { font-weight: 700; } .rep-card .tc-topic { color: #333333; font-variant: small-caps; } .rep-card .tc-ui-sec { text-transform: uppercase; } .rep-card .critical { color: red; font-weight: 700; } .rep-card code { display: inline; background-color: #bcbcbc; padding: 0 5px; }
  .rep-rv-box { max-width: 960px; margin: 0 auto 12px; background: #fffbeb; border: 1px solid #fcd34d; border-radius: 10px; overflow: hidden; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; font-size: 12px; color: #1e293b; box-shadow: 0 2px 8px rgba(15,23,42,0.05); }
  .rep-rv-box.has-link-err { background: #fff1f2; border-color: #fda4af; }
  .rep-rv-sum { list-style: none; cursor: pointer; padding: 8px 14px; font-weight: 700; display: flex; align-items: center; justify-content: space-between; gap: 8px; user-select: none; color: #92400e; }
  .rep-rv-box.has-link-err .rep-rv-sum { color: #9f1239; }
  .rep-rv-sum::-webkit-details-marker { display: none; }
  .rep-rv-lbl-close { display: none; }
  .rep-rv-box[open] .rep-rv-lbl-open { display: none; }
  .rep-rv-box[open] .rep-rv-lbl-close { display: inline; }
  .hl-hit { background: rgba(250,204,21,0.34); color: #fef08a; border-radius: 3px; box-shadow: 0 0 0 1px #f59e0b; }
  .rep-rv-list { border-top: 1px solid rgba(15,23,42,0.08); background: #ffffff; padding: 8px 14px; display: flex; flex-direction: column; gap: 8px; max-height: 220px; overflow-y: auto; }
  .rep-rv-item { display: flex; flex-direction: column; gap: 2px; padding: 6px 8px; border-radius: 7px; border-bottom: 1px solid #f1f5f9; cursor: pointer; transition: background 0.12s, box-shadow 0.12s; }
  .rep-rv-item:hover { background: #fef9c3; }
  .rep-rv-item.is-active { background: #fef3c7; box-shadow: inset 3px 0 0 #d97706; }
  .rep-rv-item.is-resolved { opacity: 0.65; }
  .rep-rv-item:last-child { border-bottom: none; }
  .rep-rv-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .rep-rv-hit { font-size: 10px; font-weight: 700; color: #b45309; background: #fef3c7; border: 1px solid #fcd34d; border-radius: 999px; padding: 1px 7px; flex-shrink: 0; }
  .rep-rv-fix-btn { font-size: 10px; font-weight: 700; color: #047857; background: #dcfce7; border: 1px solid #6ee7b7; border-radius: 999px; padding: 1px 8px; cursor: pointer; flex-shrink: 0; }
  .rep-rv-fix-btn:hover { background: #bbf7d0; }
  .rep-rv-fix-btn.is-done { background: #ecfdf5; color: #059669; border-color: #a7f3d0; cursor: default; }
  .rep-rv-fixall { font-size: 10.5px; font-weight: 700; color: #ffffff; background: #059669; border: none; border-radius: 999px; padding: 2px 10px; cursor: pointer; flex-shrink: 0; }
  .rep-rv-fixall:hover { background: #047857; }
  .rep-rv-cat { display: inline-flex; align-items: center; gap: 6px; font-weight: 700; font-size: 11px; color: #1d4ed8; }
  .rep-rv-cat.is-link { color: #be123c; }
  .rep-rv-ev { color: #334155; font-size: 11.5px; line-height: 1.4; }
  .rep-rv-rec { color: #047857; font-size: 11px; line-height: 1.4; }
  @keyframes rep-hl-pulse { 0% { box-shadow: 0 0 0 0 rgba(245,158,11,0.55); } 100% { box-shadow: 0 0 0 8px rgba(245,158,11,0); } }
  .rep-card mark.rep-hl-mark { background: #fde047 !important; color: #0f172a !important; padding: 1px 3px; border-radius: 4px; box-shadow: 0 0 0 2px #f59e0b; animation: rep-hl-pulse 0.7s ease-out; }
  .rep-card .rep-hl-box { outline: 2.5px solid #f59e0b !important; outline-offset: 2px; background-color: #fef9c3 !important; border-radius: 4px; animation: rep-hl-pulse 0.7s ease-out; }
  .tr-rv-pill { font-size: 9.5px; font-weight: 700; padding: 0 5px; border-radius: 999px; flex-shrink: 0; line-height: 16px; background: #fef3c7; color: #b45309; border: 1px solid #fcd34d; }
  .tr-rv-pill.is-link { background: #ffe4e6; color: #be123c; border-color: #fda4af; }
  .tr-rv-pill.is-fixed { background: #dcfce7; color: #047857; border-color: #6ee7b7; }
  @media print { .topbar, .pane:first-child, .splitter, .reader-head, .reader-bar, .props-grid, .rep-msg, .rep-code-pane, .rep-split-bar, .rep-lb, .rep-rv-box, .rep-top-btn { display: none !important; } .rep-card mark.rep-hl-mark { background: transparent !important; box-shadow: none !important; padding: 0 !important; } .rep-card .rep-hl-box { outline: none !important; background-color: transparent !important; } html, body, .workspace, .pane, .reader-body, .reader-split, .rep-rend-pane { display: block !important; height: auto !important; overflow: visible !important; padding: 0 !important; background: #ffffff !important; } .rep-card { border: none !important; border-radius: 0 !important; box-shadow: none !important; max-width: none !important; padding: 12px 16px !important; background: #ffffff !important; } }
  .empty-state { display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100%; color: var(--muted); text-align: center; padding: 24px; gap: 6px; }
  .rep-lb { position: fixed; inset: 0; background: rgba(15,23,42,0.68); backdrop-filter: blur(2px); display: none; align-items: center; justify-content: center; padding: 24px; z-index: 99999; }
  .rep-lb.open { display: flex; }
  .rep-lb-card { background: #ffffff; border-radius: 12px; max-width: min(92vw, 960px); max-height: 88vh; display: flex; flex-direction: column; overflow: hidden; box-shadow: 0 24px 60px rgba(15,23,42,0.35); border: 1px solid #cbd5e1; }
  .rep-lb-top { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 10px 14px; border-bottom: 1px solid #e2e8f0; background: #f8fafc; font-weight: 700; font-size: 13px; color: #0f172a; }
  .rep-lb-x { border: 1px solid #cbd5e1; background: #ffffff; color: #334155; border-radius: 7px; width: 28px; height: 28px; cursor: pointer; font-size: 16px; line-height: 1; display: inline-flex; align-items: center; justify-content: center; }
  .rep-lb-x:hover { background: #f1f5f9; color: #0f172a; }
  .rep-lb-body { padding: 16px; overflow: auto; text-align: center; background: #ffffff; }
  .rep-lb-body img { max-width: 100%; max-height: 74vh; height: auto; border-radius: 6px; box-shadow: 0 2px 10px rgba(15,23,42,0.08); }
  @media (max-width: 900px) { .workspace { --tree-w: 260px; } }
  @media (max-width: 720px) { html, body { overflow: auto; } .workspace { grid-template-columns: 1fr; height: auto; } .splitter { display: none; } .pane { border-bottom: 1px solid var(--border); max-height: 45vh; } }
</style>
</head>
<body${reportObj.hideFix ? ' data-hide-fix="1"' : ''}>
<div class="topbar">
  <div class="brand">
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" style="flex-shrink:0;"><path d="M21 3L3.5 10.6c-.7.3-.6 1.3.1 1.5l6.8 2.1 2.1 6.8c.2.7 1.2.8 1.5.1L21 3Z" fill="rgba(129,140,248,0.24)" stroke="#818cf8" stroke-width="2" stroke-linejoin="round"/><path d="M20.5 3.5L10.4 13.6" stroke="#818cf8" stroke-width="2" stroke-linecap="round"/></svg>
    <h1 id="r-title" title="">ePilot — <span id="r-name"></span></h1>
  </div>
  <div style="display:flex;align-items:center;gap:8px;flex-shrink:0;">
    <div class="top-right" id="r-top-right"></div>
    <div class="bulk-fix-bar" id="bulk-fix-bar"></div>
    <div class="dl-menu-wrap" id="dl-menu-wrap">
      <button class="btn" id="btn-dl-html" title="Download this Folder Preview (.html)" style="padding:4px 9px;font-size:11px;background:#f1f5f9;color:#1e293b;border-color:#cbd5e1;display:inline-flex;align-items:center;gap:4px;">&#8681; Save HTML</button>
      <div class="dl-menu" id="dl-html-menu" role="menu">
        <button type="button" class="dl-menu-item" id="btn-dl-html-full" role="menuitem"><strong>Preview (.html)</strong><span>Includes Auto-Fix &amp; Fix buttons</span></button>
        <button type="button" class="dl-menu-item" id="btn-dl-html-nofix" role="menuitem"><strong>No-Fix Preview (.html)</strong><span>Clean peer-review copy (no Fix)</span></button>
      </div>
    </div>
  </div>
</div>
<div class="workspace">
  <div class="pane">
    <div class="pane-head">
      <div style="display:flex;align-items:center;gap:6px;">
        <span class="pane-title">Tree</span>
        <span id="art-count" style="font-size:10.5px;color:var(--muted);font-weight:600;">0</span>
      </div>
      <button class="btn" id="btn-toggle-tree" style="padding:3px 8px;font-size:10.5px;">Collapse All</button>
    </div>
    <div class="search-box">
      <div class="search-wrap">
        <input id="q" placeholder="Search folders, articles, ID, body..." />
        <button id="q-clear" class="search-clear" title="Clear search">&times;</button>
      </div>
      <div class="chips" id="chips">
        <button class="chip active" data-f="all">All</button>
        <button class="chip" data-f="issues" id="chip-issues">Issues</button>
        <button class="chip" data-f="checkedout">Locked</button>
        <button class="chip" data-f="empty">Empty</button>
        <button class="chip" data-f="nonempty">Has Body</button>
      </div>
    </div>
    <div class="pane-scroll" id="tree"></div>
  </div>
  <div id="pane-splitter" class="splitter" title="Drag to resize · Double-click to reset"></div>
  <div class="pane" id="reader-pane">
    <div class="empty-state">Select an article from the tree to preview its content and properties.</div>
  </div>
</div>
<script>
const REPORT = ${dataJson};
const esc = (s) => String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');

let activeFilter = 'all';
let selectedArticleKey = '';
let viewMode = 'split';
let showProps = false;
const collapsedFolders = new Set();
let bulkFixRunning = false;
let bulkFixLabel = '';
let bulkAppliedSummary = null;

function isFixableLocRep(locStr) {
  const l = String(locStr || '').toLowerCase();
  return l.includes('root wrapper') || l.includes('body paragraph') || l.includes('main section id') || l.includes('lists') || l.includes('notices') || l.includes('pdf link class') || l.includes('dwg link class') || l.includes('semantic markup') || l.includes('linked text formatting') || l.includes('image triggers') || l.includes('unit notation') || l.includes('broken image') || l.includes('unlinked image') || l.includes('linked pdf') || l.includes('broken article link') || l.includes('unlinked article');
}
function isSafeHtmlLocRep(locStr) {
  const l = String(locStr || '').toLowerCase();
  return l.includes('root wrapper') || l.includes('body paragraph') || l.includes('main section id') || l.includes('lists') || l.includes('notices') || l.includes('pdf link class') || l.includes('dwg link class') || l.includes('semantic markup') || l.includes('linked text formatting') || l.includes('image triggers') || l.includes('unit notation');
}
function isMediaOrLinkLocRep(locStr) {
  const l = String(locStr || '').toLowerCase();
  return l.includes('broken image') || l.includes('unlinked image') || l.includes('linked pdf') || l.includes('broken article link') || l.includes('unlinked article');
}
function runAutoFixRep(rawHtml, onlyLoc = '') {
  const scope = String(onlyLoc || '').toLowerCase();
  const allow = (key) => !scope || scope.includes(key);
  const wrap = document.createElement('div');
  wrap.innerHTML = String(rawHtml || '');
  const applied = [];
  if (allow('root wrapper')) {
    let root = wrap.querySelector('#custom-article-div');
    if (!root) {
      const d = document.createElement('div');
      d.id = 'custom-article-div';
      d.setAttribute('title', 'fLoadTKOTheme');
      while (wrap.firstChild) d.appendChild(wrap.firstChild);
      wrap.appendChild(d);
      applied.push('wrapped in #custom-article-div');
    } else if ((root.getAttribute('title') || '').trim() !== 'fLoadTKOTheme') {
      root.setAttribute('title', 'fLoadTKOTheme');
      applied.push('fixed title="fLoadTKOTheme"');
    }
  }
  if (allow('body paragraph')) {
    const ps = Array.from(wrap.querySelectorAll('p'));
    if (ps.length) {
      ps.forEach(p => {
        const d = document.createElement('div');
        Array.from(p.attributes).forEach(at => d.setAttribute(at.name, at.value));
        while (p.firstChild) d.appendChild(p.firstChild);
        p.replaceWith(d);
      });
      applied.push(ps.length + ' <p> -> <div>');
    }
  }
  if (allow('main section id')) {
    const secs = Array.from(wrap.querySelectorAll('.section')).filter(el => !el.parentElement || !el.parentElement.closest('.section'));
    const idMap = new Map();
    let changedIds = 0;
    secs.forEach((sec, i) => {
      const exp = String.fromCharCode(97 + i);
      const cur = (sec.getAttribute('id') || '').trim();
      if (cur !== exp) {
        if (cur) idMap.set(cur, exp);
        sec.setAttribute('id', exp);
        changedIds++;
      }
    });
    if (changedIds > 0) {
      if (idMap.size > 0) {
        wrap.querySelectorAll('a[href^="#"]').forEach(lnk => {
          const h = (lnk.getAttribute('href') || '').slice(1);
          if (idMap.has(h)) lnk.setAttribute('href', '#' + idMap.get(h));
        });
      }
      applied.push('renumbered ' + changedIds + ' section ID(s)');
    }
  }
  if (allow('lists')) {
    const singles = Array.from(wrap.querySelectorAll('ul, ol')).filter(l => Array.from(l.children).filter(c => c.tagName === 'LI').length === 1);
    if (singles.length) {
      singles.forEach(l => {
        const li = Array.from(l.children).find(c => c.tagName === 'LI');
        const d = document.createElement('div');
        if (li) while (li.firstChild) d.appendChild(li.firstChild);
        l.replaceWith(d);
      });
      applied.push(singles.length + ' single-item list -> <div>');
    }
  }
  if (allow('notices')) {
    let nFixed = 0;
    wrap.querySelectorAll('.note, .caution, .warning').forEach(el => {
      const kind = el.classList.contains('warning') ? 'Warning:' : el.classList.contains('caution') ? 'Caution:' : 'Note:';
      let touched = false;
      el.querySelectorAll('.label').forEach(lb => { while (lb.firstChild) lb.parentNode.insertBefore(lb.firstChild, lb); lb.remove(); touched = true; });
      Array.from(el.children).filter(c => c.tagName === 'P').forEach(p => {
        const d = document.createElement('div');
        while (p.firstChild) d.appendChild(p.firstChild);
        p.replaceWith(d);
        touched = true;
      });
      const h = el.innerHTML.trim();
      const mPlural = h.match(/^\\s*(?:<(?:strong|b)[^>]*>)?\\s*(Notes|Cautions|Warnings)\\s*:?\\s*(?:<\\/(?:strong|b)>)?/i);
      if (mPlural) {
        el.innerHTML = kind + h.slice(mPlural[0].length);
        touched = true;
      } else if (!el.textContent.trim().toLowerCase().startsWith(kind.toLowerCase())) {
        el.innerHTML = kind + ' ' + h;
        touched = true;
      }
      if (touched) nFixed++;
    });
    if (nFixed) applied.push('normalized ' + nFixed + ' notice(s)');
  }
  if (allow('pdf link class') || allow('dwg link class')) {
    let clsFixed = 0;
    wrap.querySelectorAll('a[href]').forEach(lnk => {
      const h = (lnk.getAttribute('href') || '').trim();
      if (/\\.pdf(?:[?#]|$)/i.test(h) && !lnk.classList.contains('pdf') && !lnk.classList.contains('dwg')) {
        lnk.classList.add('pdf'); clsFixed++;
      } else if (/\\.dwg(?:[?#]|$)/i.test(h) && !lnk.classList.contains('dwg')) {
        lnk.classList.add('dwg'); clsFixed++;
      }
    });
    if (clsFixed) applied.push('added pdf/dwg class on ' + clsFixed + ' link(s)');
  }
  if (allow('semantic markup')) {
    const leg = Array.from(wrap.querySelectorAll('b, i'));
    if (leg.length) {
      leg.forEach(el => {
        const rep = document.createElement(el.tagName === 'B' ? 'strong' : 'em');
        Array.from(el.attributes).forEach(at => rep.setAttribute(at.name, at.value));
        while (el.firstChild) rep.appendChild(el.firstChild);
        el.replaceWith(rep);
      });
      applied.push(leg.length + ' <b>/<i> -> <strong>/<em>');
    }
  }
  if (allow('linked text formatting') || allow('image triggers')) {
    let unf = 0;
    wrap.querySelectorAll('a, .ref-modal, .ref-dynamic').forEach(el => {
      el.querySelectorAll('em, strong, b, i').forEach(inEl => {
        while (inEl.firstChild) inEl.parentNode.insertBefore(inEl.firstChild, inEl);
        inEl.remove();
        unf++;
      });
    });
    if (unf) applied.push('removed emphasis on ' + unf + ' link/trigger(s)');
  }
  if (allow('unit notation')) {
    const uRe = new RegExp('\\\\b(\\\\d+(?:\\\\.\\\\d+)?)(?:\\\\s+|-)((?:V|VAC|VDC|A|Hz|kHz|MHz|W|kW|kVA|VA|mm|cm|m|g|kg|Pa|kPa|dB|°C|°F))\\\\b', 'g');
    const wlk = document.createTreeWalker(wrap, NodeFilter.SHOW_TEXT, null);
    let uCnt = 0, tn;
    while ((tn = wlk.nextNode())) {
      const orig = tn.nodeValue || '';
      const next = orig.replace(uRe, (_, num, unit) => { uCnt++; return num + unit; });
      if (next !== orig) tn.nodeValue = next;
    }
    if (uCnt) applied.push('closed up ' + uCnt + ' unit(s)');
  }
  const outHtml = wrap.innerHTML.trim();
  return { html: outHtml, changed: applied.length > 0 && outHtml !== String(rawHtml || '').trim(), applied };
}

const F_PAL = [
  { f: '#dbeafe', s: '#2563eb' },
  { f: '#fef3c7', s: '#d97706' },
  { f: '#ccfbf1', s: '#0d9488' },
  { f: '#ede9fe', s: '#7c3aed' },
  { f: '#ffe4e6', s: '#e11d48' },
  { f: '#dcfce7', s: '#059669' },
  { f: '#e0f2fe', s: '#0284c7' },
];
const folderSvg = (d) => {
  const p = F_PAL[Math.max(0, d || 0) % F_PAL.length];
  return '<svg width="13" height="13" viewBox="0 0 24 24" fill="' + p.f + '" stroke="' + p.s + '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>';
};
const docSvg = '<svg width="12" height="12" viewBox="0 0 24 24" fill="#f8fafc" stroke="#64748b" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>';
const chevDown = '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;"><polyline points="6 9 12 15 18 9"/></svg>';
const chevRight = '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;"><polyline points="9 6 15 12 9 18"/></svg>';

// Build folder hierarchy metadata
const folders = (REPORT.folders && REPORT.folders.length)
  ? REPORT.folders
  : Array.from(new Set(REPORT.articles.map(a => a.folderPath))).filter(Boolean).map(p => ({ name: p.split(' > ').pop(), path: p, relativeDepth: 0, articleCount: 0 }));

const folderHasSub = folders.map((f, i) => i + 1 < folders.length && (folders[i + 1].relativeDepth || 0) > (f.relativeDepth || 0));
function artKeyOf(a) { return (a.articleId || '') + '::' + (a.folderPath || '') + '::' + (a.title || ''); }

document.getElementById('r-name').textContent = REPORT.rootName;
document.getElementById('r-title').title = REPORT.rootPath || REPORT.rootName || '';

(function initSplitter() {
  const ws = document.querySelector('.workspace');
  const sp = document.getElementById('pane-splitter');
  if (!ws || !sp) return;
  const KEY = 'epilot_report_tree_w';
  const clamp = (n) => Math.max(200, Math.min(Math.min(620, window.innerWidth - 360), Math.round(n)));
  try {
    const saved = parseInt(localStorage.getItem(KEY) || '', 10);
    if (saved >= 200 && saved <= 620) ws.style.setProperty('--tree-w', clamp(saved) + 'px');
  } catch (_) {}
  let dragging = false;
  sp.addEventListener('mousedown', (e) => {
    e.preventDefault();
    dragging = true;
    sp.classList.add('dragging');
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    const pf = document.getElementById('paper-frame');
    if (pf) pf.style.pointerEvents = 'none';
  });
  window.addEventListener('mousemove', (e) => {
    if (!dragging) return;
    ws.style.setProperty('--tree-w', clamp(e.clientX) + 'px');
  });
  window.addEventListener('mouseup', () => {
    if (!dragging) return;
    dragging = false;
    sp.classList.remove('dragging');
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
    const pf = document.getElementById('paper-frame');
    if (pf) pf.style.pointerEvents = '';
    try {
      const cur = parseInt(getComputedStyle(ws).getPropertyValue('--tree-w'), 10);
      if (cur >= 200) localStorage.setItem(KEY, String(cur));
    } catch (_) {}
  });
  sp.addEventListener('dblclick', () => {
    ws.style.setProperty('--tree-w', '320px');
    try { localStorage.setItem(KEY, '320'); } catch (_) {}
  });
})();

function getFixableArticlesRep() {
  return REPORT.articles.filter(a => Array.isArray(a.reviewFindings) && a.reviewFindings.some(f => f && !f._fixed && !f._applied && isFixableLocRep(f.location)));
}
function getPendingApplyArticlesRep() {
  return REPORT.articles.filter(a => (typeof a._origBodyHtml === 'string' && (a.bodyHtml || '') !== a._origBodyHtml) || (Array.isArray(a.reviewFindings) && a.reviewFindings.some(f => f && f._fixed && !f._applied)));
}
function refreshCurrentArticleView() {
  const cur = REPORT.articles.find(x => artKeyOf(x) === selectedArticleKey);
  if (cur) renderReader(cur);
}
async function runBulkLocalAutoFix() {
  if (bulkFixRunning) return;
  const targets = getFixableArticlesRep();
  if (!targets.length) return;
  bulkFixRunning = true;
  bulkAppliedSummary = null;
  const canMediaLink = Boolean(window.opener && !window.opener.closed && typeof window.opener.__epilotAutoFixMediaAndLinks === 'function');
  let fixedArts = 0;
  try {
    for (let i = 0; i < targets.length; i++) {
      const a = targets[i];
      bulkFixLabel = 'Auto-Fixing ' + (i + 1) + '/' + targets.length + '...';
      renderBulkFixBar();
      if (typeof a._origBodyHtml !== 'string') a._origBodyHtml = a.bodyHtml || '';
      let workHtml = a.bodyHtml || '';
      let anyChanged = false;
      let extraWarn = '';
      const res = runAutoFixRep(workHtml, '');
      if (res.changed) { workHtml = res.html; anyChanged = true; }
      const hasMediaOrLink = (a.reviewFindings || []).some(f => f && !f._fixed && !f._applied && isMediaOrLinkLocRep(f.location));
      if (hasMediaOrLink && canMediaLink) {
        try {
          const mlRes = await window.opener.__epilotAutoFixMediaAndLinks(workHtml, '');
          if (mlRes && mlRes.changed && mlRes.html) { workHtml = mlRes.html; anyChanged = true; }
          if (mlRes && mlRes.warn) extraWarn = mlRes.warn;
        } catch (err) {
          extraWarn = (err && err.message) || 'failed';
        }
      }
      if (anyChanged) {
        a.bodyHtml = workHtml.trim() ? formatHtml(workHtml) : workHtml;
        fixedArts++;
        (a.reviewFindings || []).forEach(f => {
          if (!f || f._applied) return;
          if (isSafeHtmlLocRep(f.location) || (isMediaOrLinkLocRep(f.location) && canMediaLink && !extraWarn)) {
            f._fixed = true;
          }
        });
      }
      await new Promise(r => setTimeout(r, 0));
    }
  } finally {
    bulkFixRunning = false;
    bulkFixLabel = '';
    renderTopRight();
    renderTree();
    refreshCurrentArticleView();
  }
}
function resetAllLocalFixes() {
  if (bulkFixRunning) return;
  const targets = getPendingApplyArticlesRep();
  targets.forEach(a => {
    if (typeof a._origBodyHtml === 'string') a.bodyHtml = a._origBodyHtml;
    (a.reviewFindings || []).forEach(f => { if (f && !f._applied) f._fixed = false; });
  });
  bulkAppliedSummary = null;
  renderTopRight();
  renderTree();
  refreshCurrentArticleView();
}
async function applyAllLocalFixesToEGain() {
  if (bulkFixRunning) return;
  const targets = getPendingApplyArticlesRep();
  if (!targets.length) return;
  if (!window.opener || window.opener.closed || typeof window.opener.__epilotApplyPreviewHtml !== 'function') {
    alert('The eGain tab with ePilot is no longer connected. Open Folder Preview from an active ePilot tab to apply changes.');
    return;
  }
  const ok = confirm('Apply & Check-In ' + targets.length + ' fixed article(s) to eGain?\\n\\n• Mode: Save & Check-In only (never auto-publishes).');
  if (!ok) return;
  bulkFixRunning = true;
  let okCount = 0, failCount = 0;
  try {
    for (let i = 0; i < targets.length; i++) {
      const a = targets[i];
      bulkFixLabel = 'Applying ' + (i + 1) + '/' + targets.length + '...';
      renderBulkFixBar();
      const numMatch = (a.articleUrl || '').match(/\\/article\\/(\\d+)/);
      const numericId = a.numericId || (numMatch ? numMatch[1] : '');
      try {
        const res = await window.opener.__epilotApplyPreviewHtml(numericId, a.bodyHtml || '', 'checkin', a.folderPath || '', a.articleId || '', a.title || '');
        if (res && res.ok) {
          okCount++;
          a._origBodyHtml = a.bodyHtml || '';
          (a.reviewFindings || []).forEach(f => { if (f && f._fixed) f._applied = true; });
          a.isCheckedOut = 'No';
          a.checkedOutBy = '';
          a.stage = 'Draft';
        } else {
          failCount++;
        }
      } catch (_) {
        failCount++;
      }
      renderTree();
    }
    bulkAppliedSummary = { ok: okCount, total: targets.length, fail: failCount };
  } finally {
    bulkFixRunning = false;
    bulkFixLabel = '';
    renderTopRight();
    renderTree();
    refreshCurrentArticleView();
  }
}
function renderBulkFixBar() {
  const bar = document.getElementById('bulk-fix-bar');
  if (!bar) return;
  const hideFix = Boolean(REPORT.hideFix || document.body.dataset.hideFix === '1');
  if (hideFix) { bar.innerHTML = ''; return; }
  if (bulkFixRunning) {
    bar.innerHTML = '<button type="button" class="btn-apply-all" disabled>' + esc(bulkFixLabel || 'Working...') + '</button>';
    return;
  }
  const pending = getPendingApplyArticlesRep();
  const fixable = getFixableArticlesRep();
  let html = '';
  if (pending.length > 0) {
    html += '<button type="button" class="btn-apply-all" id="btn-bulk-apply" title="Save &amp; Check-In all ' + pending.length + ' locally fixed article(s) to eGain (never auto-publishes)">Apply All to eGain (' + pending.length + ')</button>';
    html += '<button type="button" class="btn-reset-all" id="btn-bulk-reset" title="Revert all unapplied local fixes back to original HTML">Reset All</button>';
  }
  if (fixable.length > 0 && pending.length === 0) {
    html += '<button type="button" class="btn-af-all" id="btn-bulk-autofix" title="Preview all safe deterministic fixes across ' + fixable.length + ' article(s) before applying to eGain">&#10024; Auto-Fix All (' + fixable.length + ')</button>';
  } else if (fixable.length > 0 && pending.length > 0) {
    html += '<button type="button" class="btn-af-all" id="btn-bulk-autofix" title="Also auto-fix remaining ' + fixable.length + ' article(s) locally">&#10024; +' + fixable.length + '</button>';
  } else if (pending.length === 0 && bulkAppliedSummary) {
    const s = bulkAppliedSummary;
    const cls = s.fail > 0 ? ' style="background:#fffbeb;color:#92400e;border-color:#fcd34d;"' : '';
    html += '<span class="af-done-pill"' + cls + '>&#10003; Applied ' + s.ok + '/' + s.total + (s.fail > 0 ? ' (' + s.fail + ' err)' : '') + '</span>';
  }
  bar.innerHTML = html;
  const bfBtn = document.getElementById('btn-bulk-autofix');
  if (bfBtn) bfBtn.onclick = () => runBulkLocalAutoFix();
  const baBtn = document.getElementById('btn-bulk-apply');
  if (baBtn) baBtn.onclick = () => applyAllLocalFixesToEGain();
  const brBtn = document.getElementById('btn-bulk-reset');
  if (brBtn) brBtn.onclick = () => resetAllLocalFixes();
}

function renderTopRight() {
  document.getElementById('r-top-right').textContent = REPORT.exportedAt ? 'Exported ' + REPORT.exportedAt : '';
  renderBulkFixBar();
  const issChip = document.getElementById('chip-issues');
  if (issChip) {
    const issCnt = REPORT.articles.filter(a => Array.isArray(a.reviewFindings) && a.reviewFindings.some(f => f && !f._applied)).length;
    issChip.textContent = issCnt > 0 ? ('Issues (' + issCnt + ')') : 'Issues';
  }
  const dlBtn = document.getElementById('btn-dl-html');
  const dlMenu = document.getElementById('dl-html-menu');
  const dlFull = document.getElementById('btn-dl-html-full');
  const dlNoFix = document.getElementById('btn-dl-html-nofix');
  if (dlBtn && !dlBtn._bound) {
    dlBtn._bound = true;
    const saveHtmlCopy = (noFix) => {
      try {
        if (dlMenu) dlMenu.classList.remove('open');
        const wasHidden = document.body.dataset.hideFix === '1';
        if (noFix && !wasHidden) document.body.dataset.hideFix = '1';
        const htmlStr = '<!DOCTYPE html>\\n' + document.documentElement.outerHTML;
        if (noFix && !wasHidden) delete document.body.dataset.hideFix;
        const blob = new Blob([htmlStr], { type: 'text/html;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = String(REPORT.rootName || 'folder').replace(/[^a-z0-9_-]+/gi, '_').slice(0, 60) + (noFix || wasHidden ? '_preview_nofix.html' : '_preview.html');
        document.body.appendChild(a);
        a.click();
        setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 1000);
      } catch (_) {}
    };
    dlBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const alreadyNoFix = Boolean(REPORT.hideFix || document.body.dataset.hideFix === '1');
      if (alreadyNoFix || !dlMenu) { saveHtmlCopy(true); return; }
      dlMenu.classList.toggle('open');
    });
    if (dlFull) dlFull.addEventListener('click', (ev) => { ev.stopPropagation(); saveHtmlCopy(false); });
    if (dlNoFix) dlNoFix.addEventListener('click', (ev) => { ev.stopPropagation(); saveHtmlCopy(true); });
    document.addEventListener('click', () => { if (dlMenu) dlMenu.classList.remove('open'); });
    document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && dlMenu) dlMenu.classList.remove('open'); });
  }
}

function getFilteredArticles() {
  const q = document.getElementById('q').value.toLowerCase().trim();
  return REPORT.articles.filter(a => {
    if (activeFilter === 'issues' && !(Array.isArray(a.reviewFindings) && a.reviewFindings.some(f => f && !f._applied))) return false;
    if (activeFilter === 'checkedout' && a.isCheckedOut !== 'Yes') return false;
    if (activeFilter === 'empty' && a.isEmpty !== 'TRUE') return false;
    if (activeFilter === 'nonempty' && a.isEmpty === 'TRUE') return false;
    if (!q) return true;
    return [a.title, a.articleId, a.folderPath, a.lastModifiedBy, a.checkedOutBy, a.bodyText].join(' ').toLowerCase().includes(q);
  });
}

let visibleArticleOrder = [];
function renderTree(scrollActive = false) {
  const el = document.getElementById('tree');
  const q = document.getElementById('q').value.toLowerCase().trim();
  const filtered = getFilteredArticles();
  document.getElementById('art-count').textContent = filtered.length + ' article' + (filtered.length === 1 ? '' : 's');

  const artsByFolder = new Map();
  for (const a of filtered) {
    const fp = a.folderPath || '';
    if (!artsByFolder.has(fp)) artsByFolder.set(fp, []);
    artsByFolder.get(fp).push(a);
  }

  const filterActive = Boolean(q || activeFilter !== 'all');
  const folderVisible = new Array(folders.length).fill(!filterActive);
  if (filterActive) {
    for (let i = folders.length - 1; i >= 0; i--) {
      const f = folders[i];
      const selfHit = (artsByFolder.get(f.path) || []).length > 0 || (q && activeFilter === 'all' && String(f.name || '').toLowerCase().includes(q));
      if (selfHit) {
        folderVisible[i] = true;
        let curD = f.relativeDepth || 0;
        for (let p = i - 1; p >= 0; p--) {
          const pd = folders[p].relativeDepth || 0;
          if (pd < curD) { folderVisible[p] = true; curD = pd; }
        }
      }
    }
  }

  const hiddenByAnc = new Array(folders.length).fill(false);
  if (!filterActive) {
    let colDepth = null;
    for (let i = 0; i < folders.length; i++) {
      const d = folders[i].relativeDepth || 0;
      if (colDepth !== null) {
        if (d > colDepth) { hiddenByAnc[i] = true; continue; }
        colDepth = null;
      }
      if (folderHasSub[i] && collapsedFolders.has(folders[i].path)) colDepth = d;
    }
  }

  const hasSibAfter = (rowIdx, targetDepth) => {
    for (let j = rowIdx + 1; j < folders.length; j++) {
      if (hiddenByAnc[j] || !folderVisible[j]) continue;
      const nd = Math.min(folders[j].relativeDepth || 0, 6);
      if (nd < targetDepth) return false;
      if (nd === targetDepth) return true;
    }
    return false;
  };

  visibleArticleOrder = [];
  let curArt = filtered.find(a => artKeyOf(a) === selectedArticleKey) || filtered[0] || null;
  if (curArt) selectedArticleKey = artKeyOf(curArt);

  let out = '';
  for (let i = 0; i < folders.length; i++) {
    if (hiddenByAnc[i] || !folderVisible[i]) continue;
    const f = folders[i];
    const arts = artsByFolder.get(f.path) || [];
    const depth = Math.min(f.relativeDepth || 0, 6);
    const indent = depth * 16;
    const isLastF = !hasSibAfter(i, depth);
    let guides = '';
    for (let d = 0; d < depth; d++) {
      const x = 10 + d * 16;
      if (d === depth - 1) {
        guides += '<span style="position:absolute;top:0;height:' + (isLastF ? '15px' : '100%') + ';left:' + x + 'px;width:1px;background:#cbd5e1;pointer-events:none;"></span>';
        guides += '<span style="position:absolute;top:14.5px;left:' + x + 'px;width:10px;height:1px;background:#cbd5e1;pointer-events:none;"></span>';
      } else if (hasSibAfter(i, d + 1)) {
        guides += '<span style="position:absolute;top:0;bottom:0;left:' + x + 'px;width:1px;background:#e2e8f0;pointer-events:none;"></span>';
      }
    }
    const isCollapsed = !filterActive && collapsedFolders.has(f.path);
    const hasKids = arts.length > 0 || folderHasSub[i];
    const chev = hasKids ? (isCollapsed ? chevRight : chevDown) : '<span style="width:10px;flex-shrink:0;"></span>';
    const showArts = arts.length > 0 && !isCollapsed;

    let artsHtml = '';
    if (showArts) {
      artsHtml = '<div style="position:relative;padding-left:28px;display:flex;flex-direction:column;gap:1px;">' +
        arts.map((a, aIdx) => {
          visibleArticleOrder.push(a);
          const key = artKeyOf(a);
          const isAct = key === selectedArticleKey;
          const isLastA = aIdx === arts.length - 1;
          const rvList = Array.isArray(a.reviewFindings) ? a.reviewFindings : [];
          const remList = rvList.filter(f => f && !f._applied);
          const rvHasLink = remList.some(f => f && f.isLinkIssue);
          const rvPill = rvList.length > 0
            ? (remList.length === 0
              ? '<span class="tr-rv-pill is-fixed" title="All issues fixed &amp; applied to eGain">&#10003;</span>'
              : '<span class="tr-rv-pill' + (rvHasLink ? ' is-link' : '') + '" title="' + remList.length + ' open review comment(s)">' + remList.length + '</span>')
            : '';
          const dot = a.isEmpty === 'TRUE'
            ? '<span class="tr-dot tr-dot-err" title="Empty body"></span>'
            : a.isCheckedOut === 'Yes'
            ? '<span class="tr-dot tr-dot-warn" title="Locked: ' + esc(a.checkedOutBy || 'Yes') + '"></span>'
            : '';
          const tip = [a.title, a.articleId, a.stage || 'Published', (a.wordCount || 0) + 'w', rvList.length ? (rvList.length + ' comment(s)') : ''].filter(Boolean).join(' · ');
          return '<div class="tr-a-row' + (isAct ? ' active' : '') + '" data-art-key="' + esc(key) + '" title="' + esc(tip) + '">' +
            '<span style="position:absolute;top:0;height:' + (isLastA ? '13px' : '100%') + ';left:-10px;width:1px;background:#cbd5e1;pointer-events:none;"></span>' +
            '<span style="position:absolute;top:12.5px;left:-10px;width:10px;height:1px;background:#cbd5e1;pointer-events:none;"></span>' +
            '<span class="tr-a-l">' + docSvg + '<span class="tr-name">' + esc(a.title || '(Untitled)') + '</span></span>' +
            rvPill + dot +
          '</div>';
        }).join('') + '</div>';
    } else if (arts.length > 0) {
      for (const a of arts) visibleArticleOrder.push(a);
    }

    out += '<div style="position:relative;padding-left:' + indent + 'px;">' + guides +
      '<div class="tr-f-row' + (arts.length === 0 && !folderHasSub[i] ? ' empty-f' : '') + '" data-folder-path="' + esc(f.path) + '" data-has-kids="' + (hasKids ? '1' : '0') + '" title="' + esc(f.path) + '">' +
        '<span class="tr-f-l">' + chev + folderSvg(depth) + '<span class="tr-name">' + esc(f.name) + '</span></span>' +
        (arts.length > 0 ? '<span class="tr-cnt">' + arts.length + '</span>' : '') +
      '</div>' + artsHtml + '</div>';
  }

  if (!out) {
    el.innerHTML = '<div class="empty-state" style="height:auto;padding:28px 12px;">No matching folders or articles.</div>';
    renderReader(null);
    return;
  }
  el.innerHTML = out;

  el.querySelectorAll('.tr-f-row[data-has-kids="1"]').forEach(row => {
    row.addEventListener('click', () => {
      const p = row.getAttribute('data-folder-path');
      if (collapsedFolders.has(p)) collapsedFolders.delete(p);
      else collapsedFolders.add(p);
      renderTree();
    });
  });
  el.querySelectorAll('.tr-a-row').forEach(row => {
    row.addEventListener('click', () => {
      selectedArticleKey = row.getAttribute('data-art-key');
      renderTree();
    });
  });
  if (scrollActive) {
    const activeRow = el.querySelector('.tr-a-row.active');
    if (activeRow) activeRow.scrollIntoView({ block: 'nearest' });
  }
  renderReader(curArt);
}

function copyText(str, btn) {
  const flash = () => {
    if (!btn) return;
    const origHtml = btn.dataset.origHtml || btn.innerHTML;
    btn.dataset.origHtml = origHtml;
    const isIcon = btn.classList.contains('rep-copy-icon');
    btn.innerHTML = isIcon
      ? '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>'
      : '\u2713 Copied!';
    btn.style.background = isIcon ? 'rgba(16,185,129,0.22)' : '#ecfdf5';
    btn.style.color = isIcon ? '#6ee7b7' : '#047857';
    btn.style.borderColor = isIcon ? '#10b981' : '#6ee7b7';
    clearTimeout(btn._copyTimer);
    btn._copyTimer = setTimeout(() => {
      btn.innerHTML = origHtml;
      btn.style.background = '';
      btn.style.color = '';
      btn.style.borderColor = '';
    }, 1400);
  };
  const fallback = () => {
    const ta = document.createElement('textarea');
    ta.value = str || '';
    ta.style.cssText = 'position:fixed;opacity:0;left:-9999px;top:0;';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    try { if (document.execCommand('copy')) flash(); } catch (_) {}
    ta.remove();
  };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(str || '').then(flash, fallback);
  } else {
    fallback();
  }
}

function formatHtml(raw) {
  const s = String(raw || '').trim();
  if (!s) return '(empty)';
  const voidTags = new Set(['area','base','br','col','embed','hr','img','input','link','meta','param','source','track','wbr']);
  const inlineTags = new Set(['a','abbr','b','bdi','bdo','cite','code','em','i','kbd','mark','q','s','small','span','strong','sub','sup','time','u','var']);
  const tokens = s.replace(/>\\s+</g, '><').match(/<\\!--[\\s\\S]*?-->|<\\/?[a-zA-Z][^>]*>|[^<]+/g) || [];
  let indent = 0;
  const out = [];
  const pad = (n) => '  '.repeat(Math.max(0, n));
  for (let i = 0; i < tokens.length; i++) {
    const tk = tokens[i];
    if (tk.startsWith('<' + '!--')) {
      out.push(pad(indent) + tk);
    } else if (tk.startsWith('</')) {
      const m = tk.match(/^<\\/([a-zA-Z0-9-]+)/);
      const tag = m ? m[1].toLowerCase() : '';
      if (inlineTags.has(tag) && out.length) {
        out[out.length - 1] += tk;
      } else {
        indent = Math.max(0, indent - 1);
        out.push(pad(indent) + tk);
      }
    } else if (tk.startsWith('<')) {
      const m = tk.match(/^<([a-zA-Z0-9-]+)/);
      const tag = m ? m[1].toLowerCase() : '';
      const selfClose = tk.endsWith('/>') || voidTags.has(tag);
      const next = tokens[i + 1] || '';
      const next2 = tokens[i + 2] || '';
      if (!selfClose && !next.startsWith('<') && next2.toLowerCase() === '</' + tag + '>' && next.trim().length <= 90) {
        if (inlineTags.has(tag) && out.length) {
          out[out.length - 1] += tk + next.trim() + next2;
        } else {
          out.push(pad(indent) + tk + next.trim() + next2);
        }
        i += 2;
        continue;
      }
      if (inlineTags.has(tag) && out.length) {
        out[out.length - 1] += tk;
      } else {
        out.push(pad(indent) + tk);
        if (!selfClose) indent++;
      }
    } else {
      const txt = tk.replace(/\\s+/g, ' ').trim();
      if (!txt) continue;
      if (out.length && /<(a|b|em|i|span|strong|sub|sup|u|code|small)\\b[^>]*>$/i.test(out[out.length - 1])) {
        out[out.length - 1] += txt;
      } else {
        out.push(pad(indent) + txt);
      }
    }
  }
  return out.join('\\n');
}

function buildArticleSrcdoc(bodyHtml) {
  const baseTag = REPORT.sourceOrigin ? '<base href="' + esc(REPORT.sourceOrigin) + '/" target="_blank" />' : '';
  const tkoCss = [
    '*,*::before,*::after{box-sizing:border-box;}',
    'body{margin:0;padding:28px 40px;font-family:"Calibre",sans-serif;font-size:18px;line-height:22px;color:#000000;background:#ffffff;}',
    '#custom-article-div{max-width:100%;}',
    'div{margin-top:16px;margin-bottom:16px;}',
    '.intro{margin-top:30px;}',
    '.intro::first-letter{font-size:25px;font-weight:700;color:#333333;background-color:transparent;}',
    'h1{font-size:20px;font-weight:700;text-transform:uppercase;color:#333333;margin:0 0 14px;}',
    'h2{background-color:transparent;border-top:2px dotted #333333;color:#333333;font-size:20px;font-weight:700;padding-top:10px;text-transform:uppercase;margin-top:40px;margin-bottom:16px;}',
    'h3{background-color:transparent;color:#333333;font-size:17px;font-weight:700;margin-top:30px;margin-bottom:12px;text-transform:uppercase;}',
    'h4{background-color:transparent;color:#333333;font-size:17px;font-weight:700;margin-top:16px;margin-bottom:8px;}',
    'p{margin:12px 0;}',
    'ol,ul{margin:12px 0;padding-left:32px;}',
    'ol ol,ul ol{list-style:lower-alpha;}ol ol ol{list-style:lower-roman;}',
    'li{margin-bottom:6px;margin-top:6px;}',
    'em,i{font-style:italic;}',
    'img{max-width:100%;height:auto;}',
    'a:link,a:visited{background-color:transparent;color:#333333;text-decoration:underline;}',
    'a:hover{color:#c8a040;background-color:transparent;}',
    'a[class~="pdf"]{padding-left:20px;padding-top:10px;background:transparent url("data:image/gif;base64,R0lGODdhEAAQAPcAAAAAAIAAAACAAICAAAAAgIAAgACAgICAgAAAAISEBISEhMTExP///wQE/Pz8BNzc3AwMDPw0BLS0tMzMzAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAMDAwP8AAAD/AP//AAAA//8A/wD//////ywAAAAAEAAQAEAIcwAZCERAsKBBBAITQnjA8IEEBRIaPiAYoaJFiwgkIhzoEKLEhgdDZkRQcSODhQ3xRdSosOGEiA8lyDQJQYGCjyw54nwAIQJCkhcvZoSAAAJRkQUfMGBIU+KEmzlPSlTwNCrKBRBV4rOpwCSCh1Bx0kRqMCAAOw==") no-repeat center left;}',
    'a[class~="dwg"]{padding-left:20px;padding-top:10px;background:transparent url("data:image/gif;base64,R0lGODlhEAAQAPcAAAAAAIAAAACAAICAAAAAgIAAgACAgICAgAQEBMQEBAQExMTExEQE/PwEBAQE/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAMDAwP8AAAD/AP//AAAA//8A/wD//////ywAAAAAEAAQAEAIXwAXCBxI0MECgwQJKnDAkCGDgwIRClwoUWCDBQoSUmSYEGJHiAYRXhy4UWJFkg0dktTI8WODhi9THnQwcuTEkx4rbiy4oIHPnylb2lQYFMHPhTGDtpzIcunABCw/LggIADs=") no-repeat center left;}',
    'a[class~="doc"]{padding-left:20px;padding-top:10px;background:transparent url("data:image/gif;base64,R0lGODdhEAAQAPcAAAAAAIAAAACAAICAAAAAgIAAgACAgICAgAAAAISEBISEhMTExP///wQE/Pz8BNzc3AwMDPw0BLS0tMzMzAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAMDAwP8AAAD/AP//AAAA//8A/wD//////ywAAAAAEAAQAEAIdAAZCFRAsKBBgQwaJESwAEGDBQwYToA4waHFBhclUkSAUAFCgRMnMqiIsWTGgRETqsQYsSHElw4/ftTIoGHHBThz6rSJUuZAjil9qoyIoKjFiApLgqxZFOnFhBSZcozJcqjAhhlNKkTIk4FHoVeBejVKtmxAADs=") no-repeat center left;}',
    'a[class~="xls"],a[class~="xlsx"]{padding-left:20px;padding-top:10px;background:transparent url("data:image/gif;base64,R0lGODdhEAAQAPcAAAAAAIAAAACAAICAAAAAgIAAgACAgICAgAQEBISEhMTExASEBPz8/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAMDAwP8AAAD/AP//AAAA//8A/wD//////ywAAAAAEAAQAEAIbwAZCExAsKBBgQwWJFC4IOHCBAoiMlCAoCHDhwojKpiIAGGCiRpBbqR40aPCgQw6CrT4UKNEkhgXOmw4UiUDiC5zUvSIsOdNlTFvMhSIoGhHlhc3TuQ4c6bMpRRjIu25E+XKh1BtfvRJVavRr2ADAgA7") no-repeat center left;}',
    '.tko-tbl-wrap{width:100%;max-width:100%;overflow-x:auto;margin:14px 0;}',
    'table{border-collapse:separate;border-spacing:2px;max-width:100%;margin:0;font-size:18px;}',
    'td{color:#000000;background-color:#eeeeee;border:none;font-size:18px;padding:2px 10px;vertical-align:middle;overflow-wrap:break-word;}',
    'th{text-align:center;vertical-align:middle;color:#ffffff;background-color:#3c3c3c;border:none;font-size:18px;font-weight:700;padding:2px 5px;}',
    'th.head{padding:5px 10px;}',
    'td[align="center"],th[align="center"],.cm{text-align:center;}',
    '.quick-box>:first-child{background-color:#eeeeee;font-weight:700;margin:5px 0;padding:5px 5px 0 5px;text-transform:uppercase;}',
    '.ref-target{display:none;}',
    '.ref-target.is-open{display:block;margin:10px 0 14px;}',
    '.ref-modal,.ref-modeless,.ref-overlay{background:transparent url("data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAwAAAALCAYAAABLcGxfAAAAGXRFWHRTb2Z0d2FyZQBBZG9iZSBJbWFnZVJlYWR5ccllPAAAAyBpVFh0WE1MOmNvbS5hZG9iZS54bXAAAAAAADw/eHBhY2tldCBiZWdpbj0i77u/IiBpZD0iVzVNME1wQ2VoaUh6cmVTek5UY3prYzlkIj8+IDx4OnhtcG1ldGEgeG1sbnM6eD0iYWRvYmU6bnM6bWV0YS8iIHg6eG1wdGs9IkFkb2JlIFhNUCBDb3JlIDUuMC1jMDYwIDYxLjEzNDc3NywgMjAxMC8wMi8xMi0xNzozMjowMCAgICAgICAgIj4gPHJkZjpSREYgeG1sbnM6cmRmPSJodHRwOi8vd3d3LnczLm9yZy8xOTk5LzAyLzIyLXJkZi1zeW50YXgtbnMjIj4gPHJkZjpEZXNjcmlwdGlvbiByZGY6YWJvdXQ9IiIgeG1sbnM6eG1wPSJodHRwOi8vbnMuYWRvYmUuY29tL3hhcC8xLjAvIiB4bWxuczp4bXBNTT0iaHR0cDovL25zLmFkb2JlLmNvbS94YXAvMS4wL21tLyIgeG1sbnM6c3RSZWY9Imh0dHA6Ly9ucy5hZG9iZS5jb20veGFwLzEuMC9zVHlwZS9SZXNvdXJjZVJlZiMiIHhtcDpDcmVhdG9yVG9vbD0iQWRvYmUgUGhvdG9zaG9wIENTNSBXaW5kb3dzIiB4bXBNTTpJbnN0YW5jZUlEPSJ4bXAuaWlkOjJFMDNCOUNCMEI5QTExRTNBMEU2QjRFREM5RDI5NEQzIiB4bXBNTTpEb2N1bWVudElEPSJ4bXAuZGlkOjJFMDNCOUNDMEI5QTExRTNBMEU2QjRFREM5RDI5NEQzIj4gPHhtcE1NOkRlcml2ZWRGcm9tIHN0UmVmOmluc3RhbmNlSUQ9InhtcC5paWQ6MkUwM0I5QzkwQjlBMTFFM0EwRTZCNEVEQzlEMjk0RDMiIHN0UmVmOmRvY3VtZW50SUQ9InhtcC5kaWQ6MkUwM0I5Q0EwQjlBMTFFM0EwRTZCNEVEQzlEMjk0RDMiLz4gPC9yZGY6RGVzY3JpcHRpb24+IDwvcmRmOlJERj4gPC94OnhtcG1ldGE+IDw/eHBhY2tldCBlbmQ9InIiPz71eb3CAAAAYElEQVR42mL8//8/AwiYm5tDGHjAyZMnGVnQxBjxqAcbyIJmMi5b4AaxIAn8x2EDiiFMDCQCdD8w/DU4hcJnvmDGQJENFDvpP7oT0D3Oghwp0AjEphgjWP9jUYgVAAQYAJIAGHHmf8XkAAAAAElFTkSuQmCC") no-repeat center right;display:inline;padding-right:15px;padding-top:5px;color:#333333;text-decoration:none;border-bottom:1px dotted;white-space:nowrap;cursor:pointer;}',
    '.ref-dynamic{background:transparent url("data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAwAAAALCAYAAABLcGxfAAAAGXRFWHRTb2Z0d2FyZQBBZG9iZSBJbWFnZVJlYWR5ccllPAAAAyBpVFh0WE1MOmNvbS5hZG9iZS54bXAAAAAAADw/eHBhY2tldCBiZWdpbj0i77u/IiBpZD0iVzVNME1wQ2VoaUh6cmVTek5UY3prYzlkIj8+IDx4OnhtcG1ldGEgeG1sbnM6eD0iYWRvYmU6bnM6bWV0YS8iIHg6eG1wdGs9IkFkb2JlIFhNUCBDb3JlIDUuMC1jMDYwIDYxLjEzNDc3NywgMjAxMC8wMi8xMi0xNzozMjowMCAgICAgICAgIj4gPHJkZjpSREYgeG1sbnM6cmRmPSJodHRwOi8vd3d3LnczLm9yZy8xOTk5LzAyLzIyLXJkZi1zeW50YXgtbnMjIj4gPHJkZjpEZXNjcmlwdGlvbiByZGY6YWJvdXQ9IiIgeG1sbnM6eG1wPSJodHRwOi8vbnMuYWRvYmUuY29tL3hhcC8xLjAvIiB4bWxuczp4bXBNTT0iaHR0cDovL25zLmFkb2JlLmNvbS94YXAvMS4wL21tLyIgeG1sbnM6c3RSZWY9Imh0dHA6Ly9ucy5hZG9iZS5jb20veGFwLzEuMC9zVHlwZS9SZXNvdXJjZVJlZiMiIHhtcDpDcmVhdG9yVG9vbD0iQWRvYmUgUGhvdG9zaG9wIENTNSBXaW5kb3dzIiB4bXBNTTpJbnN0YW5jZUlEPSJ4bXAuaWlkOjgwRTkxNTgzMEI5QzExRTM4MzMxOEE3NjZBNjE1QzdEIiB4bXBNTTpEb2N1bWVudElEPSJ4bXAuZGlkOjgwRTkxNTg0MEI5QzExRTM4MzMxOEE3NjZBNjE1QzdEIj4gPHhtcE1NOkRlcml2ZWRGcm9tIHN0UmVmOmluc3RhbmNlSUQ9InhtcC5paWQ6ODBFOTE1ODEwQjlDMTFFMzgzMzE4QTc2NkE2MTVDN0QiIHN0UmVmOmRvY3VtZW50SUQ9InhtcC5kaWQ6ODBFOTE1ODIwQjlDMTFFMzgzMzE4QTc2NkE2MTVDN0QiLz4gPC9yZGY6RGVzY3JpcHRpb24+IDwvcmRmOlJERj4gPC94OnhtcG1ldGE+IDw/eHBhY2tldCBlbmQ9InIiPz6oXZJRAAAAfklEQVR42pRRwQ2AMAiE6kA+DH12HDfoEN2svrqQwWrgUaU1kjRpgDs4DomI4Tsw53x/Zk0MmhtCBz9DJ8Cx7GbDVMgGSLGnh733b4Bo4ZSSiYox2hqugpWrRNgARAcO7zvyQVdT9hACuGoICuvz2ROYGfQCPdOUfd0QTgEGANTfJxes3ahnAAAAAElFTkSuQmCC") no-repeat center right;display:inline;padding-right:15px;padding-top:5px;color:#333333;text-decoration:none;border-bottom:1px dotted;white-space:nowrap;cursor:pointer;}',
    '.ref-modal:hover,.ref-dynamic:hover{color:#c8a040;background-color:transparent;}',
    '.tko-box{border:2px solid #3c3c3c;display:block;width:fit-content;max-width:100%;margin:16px 0;background:#ffffff;}',
    '.tko-box-hdr{background-color:#3c3c3c;color:#ffffff;font-weight:700;margin:0;padding:4px 4px 1px 4px;}',
    '.tko-box-body{margin:0;padding:4px;width:auto;color:#000000;}',
    '.tko-box.is-caution{border-color:#eea337;}.tko-box.is-caution .tko-box-hdr{background-color:#eea337;}',
    '.tko-box.is-warning,.tko-box.is-danger{border-color:#d31145;}.tko-box.is-warning .tko-box-hdr,.tko-box.is-danger .tko-box-hdr{background-color:#d31145;}',
    '.tko-box.is-important{border-color:#1d4ed8;}.tko-box.is-important .tko-box-hdr{background-color:#2563eb;}',
    'div.product_info2{margin-top:40px;}div.lit_name{font-weight:400;margin-top:40px;margin-bottom:5px;}div.lit_info{font-weight:400;margin:5px 0;}div.lit_info2{color:#64a539;font-weight:400;margin:5px 0;}',
    '.tc-loc,.tc-term,.tc-value{font-style:italic;}.tc-part,.tc-ui{font-weight:700;}.tc-topic{color:#333333;font-variant:small-caps;}.tc-ui-sec{text-transform:uppercase;}.critical{color:red;font-weight:700;}code{display:inline;background-color:#bcbcbc;padding:0 5px;}',
    '.tko-lb{position:fixed;inset:0;background:rgba(15,23,42,0.72);display:none;align-items:center;justify-content:center;padding:20px;z-index:9999;}',
    '.tko-lb.open{display:flex;}',
    '.tko-lb-card{background:#ffffff;border-radius:10px;max-width:92%;max-height:90%;overflow:auto;padding:14px 16px;box-shadow:0 20px 50px rgba(0,0,0,0.35);position:relative;}',
    '.tko-lb-top{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:10px;font-weight:700;font-size:13px;color:#0f172a;}',
    '.tko-lb-x{border:1px solid #cbd5e1;background:#f8fafc;color:#334155;border-radius:6px;width:26px;height:26px;cursor:pointer;font-size:15px;line-height:1;}',
    '@media print{body{padding:12px 16px;}.ref-target{display:block;margin:10px 0;}.tko-lb{display:none !important;}}'
  ].join('');
  const tkoJs = [
    '(function(){',
    '  var boxSel=".note,.caution,.warning,.danger,.important";',
    '  document.querySelectorAll(boxSel).forEach(function(el){',
    '    if(el.classList.contains("tko-box"))return;',
    '    var cls=el.classList.contains("warning")?"warning":el.classList.contains("danger")?"danger":el.classList.contains("caution")?"caution":el.classList.contains("important")?"important":"note";',
    '    var defTitle=cls.charAt(0).toUpperCase()+cls.slice(1)+":";',
    '    var html=el.innerHTML.trim();',
    '    var m=html.match(/^\\\\s*(?:<(?:strong|b)[^>]*>)?\\\\s*(Note|Caution|Warning|Danger|Important)\\\\s*:?\\\\s*(?:<\\\\/(?:strong|b)>)?\\\\s*:?\\\\s*/i);',
    '    var title=m?(m[1].charAt(0).toUpperCase()+m[1].slice(1).toLowerCase()+":"):defTitle;',
    '    var rest=m?html.slice(m[0].length):html;',
    '    el.classList.add("tko-box","is-"+cls);',
    '    el.innerHTML="<div class=tko-box-hdr>"+title+"</div><div class=tko-box-body>"+rest+"</div>";',
    '  });',
    '  var lb=document.createElement("div");',
    '  lb.className="tko-lb";',
    '  lb.innerHTML="<div class=tko-lb-card><div class=tko-lb-top><span id=tko-lb-t></span><button type=button class=tko-lb-x aria-label=Close>&times;</button></div><div id=tko-lb-b></div></div>";',
    '  document.body.appendChild(lb);',
    '  var closeLb=function(){lb.classList.remove("open");};',
    '  lb.addEventListener("click",function(e){if(e.target===lb||e.target.classList.contains("tko-lb-x"))closeLb();});',
    '  document.addEventListener("keydown",function(e){if(e.key==="Escape")closeLb();});',
    '  document.querySelectorAll("table").forEach(function(tb){if(tb.parentElement&&tb.parentElement.classList.contains("tko-tbl-wrap"))return;var w=document.createElement("div");w.className="tko-tbl-wrap";tb.parentNode.insertBefore(w,tb);w.appendChild(tb);});',
    '  var targets=Array.from(document.querySelectorAll(".ref-target"));',
    '  var findTarget=function(el,idx){',
    '    var sib=el.nextElementSibling;while(sib){if(sib.classList&&sib.classList.contains("ref-target"))return sib;if(sib.classList&&(sib.classList.contains("ref-modal")||sib.classList.contains("ref-dynamic")))break;sib=sib.nextElementSibling;}',
    '    var cur=el.parentElement;',
    '    if(cur){var ps=cur.nextElementSibling;while(ps){if(ps.classList&&ps.classList.contains("ref-target"))return ps;if(ps.querySelector&&ps.querySelector(".ref-modal,.ref-dynamic"))break;ps=ps.nextElementSibling;}}',
    '    return targets[idx]||targets[0]||null;',
    '  };',
    '  var openLb=function(title,html){',
    '    if(window.parent&&window.parent!==window){window.parent.postMessage({type:"epilot-tko-lb",title:title||"Figure",html:html||""},"*");return;}',
    '    document.getElementById("tko-lb-t").textContent=title||"Figure";',
    '    document.getElementById("tko-lb-b").innerHTML=html||"";',
    '    lb.classList.add("open");',
    '  };',
    '  Array.from(document.querySelectorAll(".ref-modal,.ref-dynamic")).forEach(function(m,idx){',
    '    if(m.classList.contains("ref-dynamic")){',
    '      m.title="Click to expand/collapse figure";',
    '      m.addEventListener("click",function(){',
    '        var t=findTarget(m,idx);if(!t)return;',
    '        var open=t.classList.toggle("is-open");',
    '        m.classList.toggle("is-open",open);',
    '        if(window.parent&&window.parent!==window)window.parent.postMessage({type:"epilot-tko-resize",h:document.documentElement.scrollHeight},"*");',
    '      });',
    '    }else{',
    '      m.title="Click to view figure";',
    '      m.addEventListener("click",function(){var t=findTarget(m,idx);if(t)openLb(m.textContent.trim()||"Figure",t.innerHTML);});',
    '    }',
    '  });',
    '  document.querySelectorAll("img").forEach(function(im){',
    '    if(im.closest(".ref-target"))return;',
    '    im.style.cursor="zoom-in";',
    '    im.title=im.alt||"Click to enlarge";',
    '    im.addEventListener("click",function(){openLb(im.alt||"Figure",im.outerHTML);});',
    '  });',
    '})();'
  ].join('');
  return '<!DOCTYPE html><html><head><meta charset="UTF-8">' + baseTag + '<style>' + tkoCss + '</style></head><body class="cke_editable cke_contents_ltr">' + (bodyHtml || '<em style="color:#64748b;">(Empty article body)</em>') + '<' + 'script>' + tkoJs + '<' + '/script></body></html>';
}

function highlightHtmlRep(src) {
  let out = '', i = 0, n = src.length;
  while (i < n) {
    if (src.indexOf('<' + '!--', i) === i) {
      const ce = src.indexOf('--' + '>', i + 4);
      const end = ce >= 0 ? ce + 3 : n;
      out += '<span class="hl-com">' + esc(src.slice(i, end)) + '</span>';
      i = end; continue;
    }
    if (src.charAt(i) === '<') {
      const gt = src.indexOf('>', i + 1);
      if (gt < 0) { out += esc(src.slice(i)); break; }
      const tagStr = src.slice(i, gt + 1);
      const m = tagStr.match(/^(<\\/?)([a-zA-Z0-9:-]+)([\\s\\S]*?)(\\/?>)$/);
      if (m) {
        const attrs = m[3].replace(/([a-zA-Z0-9:-]+)(\\s*=\\s*)("[^"]*"|'[^']*'|[^\\s"'>]+)/g, (_, k, eq, v) =>
          '<span class="hl-attr">' + esc(k) + '</span>' + esc(eq) + '<span class="hl-val">' + esc(v) + '</span>'
        );
        out += '<span class="hl-br">' + esc(m[1]) + '</span><span class="hl-tag">' + esc(m[2]) + '</span>' + attrs + '<span class="hl-br">' + esc(m[4]) + '</span>';
      } else {
        out += esc(tagStr);
      }
      i = gt + 1; continue;
    }
    const nx = src.indexOf('<', i);
    if (nx < 0) { out += esc(src.slice(i)); break; }
    out += esc(src.slice(i, nx));
    i = nx;
  }
  return out + '\\n';
}

function renderReader(a) {
  const pane = document.getElementById('reader-pane');
  if (!a) {
    pane.innerHTML = '<div class="empty-state">Select a folder or article to preview.</div>';
    return;
  }
  if (typeof a._origBodyHtml !== 'string') a._origBodyHtml = a.bodyHtml || '';
  const origHtml = a._origBodyHtml;
  let currentHtml = a.bodyHtml || '';
  let isEditMode = false;
  let isDirty = (currentHtml !== origHtml);
  const inZzzArchive = /\\bZzz Archive\\b/i.test(a.folderPath || '');
  const numericIdMatch = (a.articleUrl || '').match(/\\/article\\/(\\d+)/);
  const numericId = a.numericId || (numericIdMatch ? numericIdMatch[1] : '');
  const statusBadge = a.isCheckedOut === 'Yes'
    ? '<span class="badge b-warn">Checked Out: ' + esc(a.checkedOutBy || 'Yes') + '</span>'
    : '<span class="badge b-ok">' + esc(a.stage || 'Published') + '</span>';
  const propsHtml = showProps ? (
    '<div class="props-grid">' +
      '<div><b>Article ID</b>' + esc(a.articleId || '-') + '</div>' +
      '<div><b>Modified By</b>' + esc(a.lastModifiedBy || '-') + '</div>' +
      '<div><b>Modified On</b>' + esc(a.lastModifiedOn || '-') + '</div>' +
      '<div><b>Language</b>' + esc(a.language || '-') + '</div>' +
      '<div><b>Article Type</b>' + esc(a.articleType || '-') + '</div>' +
      '<div><b>Availability Date</b>' + esc(a.availabilityDate || '-') + '</div>' +
      '<div><b>AI Instant Answer</b>' + esc(a.aiInstantAnswer || '-') + '</div>' +
      '<div><b>Media</b>' + esc(a.imageCount) + ' imgs · ' + esc(a.linkCount) + ' links · ' + esc(a.tableCount) + ' tables</div>' +
      (a.customAttributes ? '<div style="grid-column:1/-1;"><b>Custom Attributes</b>' + esc(a.customAttributes) + '</div>' : '') +
    '</div>'
  ) : '';

  const isSplit = viewMode === 'split';
  const fullArticlePath = [a.folderPath, a.title].filter(Boolean).join(' > ');
  pane.innerHTML =
    '<div class="reader-head">' +
      (fullArticlePath ? '<div class="reader-bc" id="rep-bc" title="Click to copy article path">' + esc(fullArticlePath.replace(/\\s*>\\s*/g, ' › ')) + '</div>' : '') +
      '<div class="reader-title-wrap">' +
        '<h2 title="' + esc(a.title || '(Untitled)') + '">' + esc(a.title || '(Untitled)') + '</h2>' +
        '<span class="badge b-id" style="flex-shrink:0;">' + esc(a.articleId || 'No ID') + '</span>' + statusBadge +
      '</div>' +
    '</div>' +
    propsHtml +
    '<div class="reader-bar">' +
      '<div class="vtabs">' +
        '<button class="vtab ' + (isSplit ? 'active' : '') + '" id="btn-mode" title="Click to toggle code pane">' + (isSplit ? 'Live Editor' : 'Preview Only') + '</button>' +
      '</div>' +
      '<div class="reader-actions">' +
        '<button class="btn" id="btn-edit" title="Unlock HTML &amp; Rendered panes for editing">Edit</button>' +
        '<button class="btn" id="btn-reset" style="display:' + (isDirty ? 'inline-flex' : 'none') + ';" title="Revert unsaved HTML edits">Reset</button>' +
        '<span class="rep-apply-group" id="rep-apply-group" style="display:' + (isDirty ? 'inline-flex' : 'none') + ';">' +
          '<select class="rep-apply-sel" id="rep-apply-mode" title="Action after applying HTML to eGain">' +
            '<option value="checkin">Check-In</option>' +
            (inZzzArchive ? '<option value="publish" disabled>Publish</option>' : '<option value="publish">Publish</option>') +
          '</select>' +
          '<button class="rep-apply" id="btn-apply" title="Apply changes to eGain (Ctrl+S)">Apply to eGain</button>' +
        '</span>' +
        '<button class="btn" id="btn-props">' + (showProps ? 'Hide Props' : 'Properties') + '</button>' +
        '<button class="btn" id="btn-print-pdf" style="background:#b91c1c;color:#ffffff;border-color:#b91c1c;">Download PDF</button>' +
        (a.articleUrl ? '<a class="btn primary" href="' + esc(a.articleUrl) + '" target="_blank" rel="noopener">Open in eGain &#8599;</a>' : '') +
      '</div>' +
    '</div>' +
    '<div class="rep-msg" id="rep-msg"></div>' +
    '<div class="reader-body' + (isSplit ? '' : ' is-preview-only') + '" id="rep-body">' +
      '<div class="reader-split" id="rep-split">' +
        '<div class="rep-code-pane" id="rep-code-pane">' +
          '<div class="rep-code-top">' +
            '<div class="rep-code-l"><span class="rep-ro-pill" id="rep-ro-pill">Read-Only</span></div>' +
            '<div class="rep-code-r"><button type="button" class="rep-code-btn rep-fmt-btn" id="rep-btn-fmt" title="Auto-indent &amp; format HTML">Format</button><button type="button" class="rep-code-btn rep-copy-icon" id="btn-copy-html" title="Copy HTML" aria-label="Copy HTML"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg></button><span id="rep-code-meta">HTML · UTF-8</span></div>' +
          '</div>' +
          '<div class="rep-code-stage">' +
            '<pre class="rep-code-hl" id="rep-code-hl" aria-hidden="true"></pre>' +
            '<textarea class="rep-editor" id="rep-editor" readonly spellcheck="false" autocomplete="off" autocorrect="off" autocapitalize="off" aria-label="Raw HTML"></textarea>' +
          '</div>' +
        '</div>' +
        '<div class="rep-split-bar" id="rep-split-bar" title="Drag to resize · Double-click to reset"></div>' +
        '<div class="rep-rend-pane" id="rep-rend-pane">' +
          (Array.isArray(a.reviewFindings) && a.reviewFindings.length > 0
            ? (function() {
                const isFixableLoc = isFixableLocRep;
                const hideFix = Boolean(REPORT.hideFix || document.body.dataset.hideFix === '1');
                const remFindings = a.reviewFindings.filter(f => f && !f._applied);
                const lCnt = remFindings.filter(f => f && f.isLinkIssue).length;
                const fixCnt = hideFix ? 0 : a.reviewFindings.filter(f => f && !f._fixed && !f._applied && isFixableLoc(f.location)).length;
                const hdrTxt = remFindings.length === 0
                  ? 'Peer Review Comments (All Fixed \u2713)'
                  : ('Peer Review Comments (' + remFindings.length + (lCnt > 0 ? ' · ' + lCnt + ' link issue' + (lCnt === 1 ? '' : 's') : '') + ')');
                return '<details class="rep-rv-box' + (lCnt > 0 ? ' has-link-err' : '') + '"' + (remFindings.length === 0 ? ' style="background:#ecfdf5;border-color:#6ee7b7;"' : '') + '>' +
                  '<summary class="rep-rv-sum"' + (remFindings.length === 0 ? ' style="color:#047857;"' : '') + '><span>' + esc(hdrTxt) + '</span><span style="display:inline-flex;align-items:center;gap:8px;">' + (!hideFix && fixCnt > 0 ? '<button type="button" class="rep-rv-fixall" id="rep-btn-fixall" title="Auto-fix all safe deterministic HTML &amp; Style Guide issues in live preview (then click Apply to eGain or Reset)">&#10024; Auto-Fix (' + fixCnt + ')</button>' : '') + '<span style="font-size:10.5px;font-weight:600;opacity:0.8;"><span class="rep-rv-lbl-open">Click to expand</span><span class="rep-rv-lbl-close">Click to collapse</span></span></span></summary>' +
                  '<div class="rep-rv-list">' +
                    a.reviewFindings.map((f, fIdx) => {
                      const isDone = Boolean(f && (f._applied || f._fixed));
                      const btnLbl = f && f._applied ? '&#10003; Applied' : (f && f._fixed ? '&#10003; Fixed' : 'Fix');
                      return '<div class="rep-rv-item' + (isDone ? ' is-resolved' : '') + '" data-rv-idx="' + fIdx + '" title="Click to highlight and jump to this item in HTML &amp; Preview (click again for next match)">' +
                        '<div class="rep-rv-top">' +
                          '<div class="rep-rv-cat' + (f.isLinkIssue ? ' is-link' : '') + '">' + esc(f.category || 'Review') + (f.location ? ' · ' + esc(f.location) : '') + '</div>' +
                          '<span style="display:inline-flex;align-items:center;gap:5px;">' + (!hideFix && isFixableLoc(f.location) ? '<button type="button" class="rep-rv-fix-btn' + (isDone ? ' is-done' : '') + '" data-rv-fix="' + fIdx + '"' + (isDone ? ' disabled' : '') + ' title="Auto-fix this issue in live preview">' + btnLbl + '</button>' : '') + '<span class="rep-rv-hit" data-rv-hit="' + fIdx + '">Locate</span></span>' +
                        '</div>' +
                        (f.evidence ? '<div class="rep-rv-ev">' + esc(f.evidence) + '</div>' : '') +
                        (f.recommendation ? '<div class="rep-rv-rec">&#10140; ' + esc(f.recommendation) + '</div>' : '') +
                      '</div>';
                    }).join('') +
                  '</div>' +
                '</details>';
              })()
            : '') +
          '<div class="rep-card" id="rep-card" contenteditable="false" spellcheck="true"></div>' +
          '<button type="button" class="rep-top-btn" id="rep-top-btn" title="Back to top (Peer Review Comments)" aria-label="Back to top"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/></svg></button>' +
        '</div>' +
      '</div>' +
    '</div>';

  const repBody = pane.querySelector('#rep-body');
  const repSplit = pane.querySelector('#rep-split');
  const repCodePane = pane.querySelector('#rep-code-pane');
  const repCodeHl = pane.querySelector('#rep-code-hl');
  const repEditor = pane.querySelector('#rep-editor');
  const repCodeMeta = pane.querySelector('#rep-code-meta');
  const repSplitBar = pane.querySelector('#rep-split-bar');
  const repCard = pane.querySelector('#rep-card');
  const repRendPane = pane.querySelector('#rep-rend-pane');
  const repTopBtn = pane.querySelector('#rep-top-btn');
  if (repTopBtn) {
    const getScrollHost = () => (repBody && repBody.classList.contains('is-preview-only')) ? repBody : repRendPane;
    const syncTopBtn = () => {
      const host = getScrollHost();
      repTopBtn.classList.toggle('is-show', Boolean(host && host.scrollTop > 120));
    };
    if (repRendPane) repRendPane.addEventListener('scroll', syncTopBtn, { passive: true });
    if (repBody) repBody.addEventListener('scroll', syncTopBtn, { passive: true });
    repTopBtn.addEventListener('click', () => {
      const host = getScrollHost();
      if (host) host.scrollTo({ top: 0, behavior: 'smooth' });
    });
  }
  const editBtn = pane.querySelector('#btn-edit');
  const resetBtn = pane.querySelector('#btn-reset');
  const applyGroup = pane.querySelector('#rep-apply-group');
  const applyModeEl = pane.querySelector('#rep-apply-mode');
  const applyBtn = pane.querySelector('#btn-apply');
  const roPill = pane.querySelector('#rep-ro-pill');
  const fmtBtn = pane.querySelector('#rep-btn-fmt');
  const msgEl = pane.querySelector('#rep-msg');
  const bcEl = pane.querySelector('#rep-bc');
  let msgTimer = null;
  let liveTimer = null;

  const showMsg = (msg, kind) => {
    if (!msgEl) return;
    msgEl.className = 'rep-msg ' + (kind === 'ok' ? 'is-ok' : kind === 'err' ? 'is-err' : 'is-warn');
    msgEl.textContent = msg;
    clearTimeout(msgTimer);
    if (kind === 'ok') msgTimer = setTimeout(() => { msgEl.className = 'rep-msg'; msgEl.textContent = ''; }, 3500);
  };

  if (bcEl) {
    bcEl.addEventListener('click', () => {
      const origBc = bcEl.textContent;
      const ok = () => { bcEl.textContent = '\u2713 Copied path: ' + fullArticlePath; setTimeout(() => { bcEl.textContent = origBc; }, 1400); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(fullArticlePath).then(ok, () => {});
    });
  }

  if (applyModeEl) {
    try {
      const sm = localStorage.getItem('epilot_pv_apply_mode');
      if (sm && ['checkin', 'publish'].includes(sm) && !(inZzzArchive && sm === 'publish')) applyModeEl.value = sm;
    } catch (_) {}
    applyModeEl.addEventListener('change', () => {
      if (inZzzArchive && applyModeEl.value === 'publish') { applyModeEl.value = 'checkin'; return; }
      try { localStorage.setItem('epilot_pv_apply_mode', applyModeEl.value); } catch (_) {}
    });
  }

  const syncCode = () => {
    if (!repEditor) return;
    const val = repEditor.value || '';
    if (repCodeHl) repCodeHl.innerHTML = highlightHtmlRep(val);
    const lines = val.split('\\n').length;
    if (repCodeMeta) repCodeMeta.textContent = lines + ' lines';
  };

  const syncDirty = () => {
    if (resetBtn) resetBtn.style.display = isDirty ? 'inline-flex' : 'none';
    if (applyGroup) applyGroup.style.display = isDirty ? 'inline-flex' : 'none';
  };

  const setEditMode = (on) => {
    isEditMode = Boolean(on);
    if (repEditor) repEditor.readOnly = !isEditMode;
    if (repCodePane) repCodePane.classList.toggle('is-editing', isEditMode);
    if (repCard) {
      repCard.contentEditable = isEditMode ? 'true' : 'false';
      repCard.classList.toggle('is-editing', isEditMode);
    }
    if (editBtn) {
      editBtn.classList.toggle('is-on', isEditMode);
      editBtn.textContent = isEditMode ? 'Editing \u2713' : 'Edit';
    }
    if (roPill) {
      roPill.textContent = isEditMode ? 'Editing' : 'Read-Only';
      roPill.classList.toggle('is-edit', isEditMode);
    }
  };

  const openRepLb = (title, html) => {
    window.postMessage({ type: 'epilot-tko-lb', title: title || 'Figure', html: html || '' }, '*');
  };

  const hydrateCard = () => {
    if (!repCard) return;
    repCard.querySelectorAll('.note,.caution,.warning,.danger,.important').forEach(el => {
      if (el.classList.contains('tko-box')) return;
      const cls = el.classList.contains('warning') ? 'warning' : el.classList.contains('danger') ? 'danger' : el.classList.contains('caution') ? 'caution' : el.classList.contains('important') ? 'important' : 'note';
      const defTitle = cls.charAt(0).toUpperCase() + cls.slice(1) + ':';
      const html = el.innerHTML.trim();
      const m = html.match(/^\\s*(?:<(?:strong|b)[^>]*>)?\\s*(Note|Caution|Warning|Danger|Important)\\s*:?\\s*(?:<\\/(?:strong|b)>)?\\s*:?\\s*/i);
      const title = m ? (m[1].charAt(0).toUpperCase() + m[1].slice(1).toLowerCase() + ':') : defTitle;
      const rest = m ? html.slice(m[0].length) : html;
      el.classList.add('tko-box', 'is-' + cls);
      el.innerHTML = '<div class="tko-box-hdr">' + title + '</div><div class="tko-box-body">' + rest + '</div>';
    });
    repCard.querySelectorAll('table').forEach(tb => {
      if (tb.parentElement && tb.parentElement.classList.contains('tko-tbl-wrap')) return;
      const w = document.createElement('div');
      w.className = 'tko-tbl-wrap';
      tb.parentNode.insertBefore(w, tb);
      w.appendChild(tb);
    });
    const targets = Array.from(repCard.querySelectorAll('.ref-target'));
    const findTarget = (el, idx) => {
      let sib = el.nextElementSibling;
      while (sib) {
        if (sib.classList && sib.classList.contains('ref-target')) return sib;
        if (sib.classList && (sib.classList.contains('ref-modal') || sib.classList.contains('ref-dynamic'))) break;
        sib = sib.nextElementSibling;
      }
      const cur = el.parentElement;
      if (cur) {
        let ps = cur.nextElementSibling;
        while (ps) {
          if (ps.classList && ps.classList.contains('ref-target')) return ps;
          if (ps.querySelector && ps.querySelector('.ref-modal,.ref-dynamic')) break;
          ps = ps.nextElementSibling;
        }
      }
      return targets[idx] || targets[0] || null;
    };
    Array.from(repCard.querySelectorAll('.ref-modal,.ref-dynamic')).forEach((m, idx) => {
      m.setAttribute('data-pv-orig-title', m.getAttribute('title') || '');
      if (m.classList.contains('ref-dynamic')) {
        m.title = 'Click to expand/collapse figure';
        m.addEventListener('click', () => {
          if (isEditMode) return;
          const t = findTarget(m, idx);
          if (!t) return;
          const open = t.classList.toggle('is-open');
          m.classList.toggle('is-open', open);
        });
      } else {
        m.title = 'Click to view figure';
        m.addEventListener('click', () => {
          if (isEditMode) return;
          const t = findTarget(m, idx);
          if (t) openRepLb(m.textContent.trim() || 'Figure', t.innerHTML);
        });
      }
    });
    repCard.querySelectorAll('img').forEach(im => {
      if (im.closest('.ref-target')) return;
      im.addEventListener('click', () => { if (!isEditMode) openRepLb(im.alt || 'Figure', im.outerHTML); });
    });
    repCard.querySelectorAll('a[href]').forEach(lnk => {
      const href = lnk.getAttribute('href') || '';
      if (!href || href.startsWith('#') || href.startsWith('javascript:')) return;
      if (!lnk.hasAttribute('data-pv-orig-target')) lnk.setAttribute('data-pv-orig-target', lnk.getAttribute('target') || '');
      lnk.setAttribute('target', '_blank');
      lnk.setAttribute('rel', 'noopener');
      lnk.addEventListener('click', (e) => { if (isEditMode) e.preventDefault(); });
    });
  };

  const extractCleanCard = () => {
    if (!repCard) return currentHtml;
    const cl = repCard.cloneNode(true);
    cl.querySelectorAll('mark.rep-hl-mark').forEach(m => { m.replaceWith(document.createTextNode(m.textContent || '')); });
    cl.querySelectorAll('.rep-hl-box').forEach(el => el.classList.remove('rep-hl-box'));
    cl.querySelectorAll('.tko-tbl-wrap').forEach(w => { while (w.firstChild) w.parentNode.insertBefore(w.firstChild, w); w.remove(); });
    cl.querySelectorAll('.tko-box').forEach(box => {
      const hdr = box.querySelector('.tko-box-hdr');
      const body = box.querySelector('.tko-box-body');
      const titleTxt = hdr ? hdr.textContent.trim() : '';
      const bodyInner = body ? body.innerHTML.trim() : box.innerHTML.trim();
      box.classList.remove('tko-box', 'is-note', 'is-caution', 'is-warning', 'is-danger', 'is-important');
      box.innerHTML = titleTxt ? (titleTxt + ' ' + bodyInner) : bodyInner;
    });
    cl.querySelectorAll('.ref-target.is-open,.ref-dynamic.is-open').forEach(el => el.classList.remove('is-open'));
    cl.querySelectorAll('[data-pv-orig-title]').forEach(el => {
      const ot = el.getAttribute('data-pv-orig-title');
      if (ot) el.setAttribute('title', ot); else el.removeAttribute('title');
      el.removeAttribute('data-pv-orig-title');
    });
    cl.querySelectorAll('[data-pv-orig-target]').forEach(lnk => {
      const ot = lnk.getAttribute('data-pv-orig-target');
      if (ot) lnk.setAttribute('target', ot); else lnk.removeAttribute('target');
      if (!ot) lnk.removeAttribute('rel');
      lnk.removeAttribute('data-pv-orig-target');
    });
    return cl.innerHTML.trim();
  };

  const rerenderCard = () => {
    if (!repCard) return;
    repCard.innerHTML = currentHtml || '<em style="color:#64748b;">(Empty article body)</em>';
    hydrateCard();
  };

  // Click-to-locate review comments in BOTH Rendered Preview and HTML Source
  const clearReviewHighlights = () => {
    if (!repCard) return;
    repCard.querySelectorAll('mark.rep-hl-mark').forEach(m => {
      const p = m.parentNode;
      if (p) { p.replaceChild(document.createTextNode(m.textContent || ''), m); p.normalize(); }
    });
    repCard.querySelectorAll('.rep-hl-box').forEach(el => el.classList.remove('rep-hl-box'));
  };

  const extractFindingSearchPlan = (f) => {
    const rawLoc = String((f && f.location) || '').trim();
    const loc = rawLoc.toLowerCase();
    const ev = String((f && f.evidence) || '').trim();
    const evLow = ev.toLowerCase();
    const terms = [];
    let selector = '';
    let preferSelector = false;
    let stepNums = [];
    let preferLast = loc.includes('final') || loc.includes('last');
    let preferFirst = loc.includes('first') || loc.includes('opening');
    const pushTerm = (t) => {
      const s = String(t || '').trim();
      if (!s || s.length < 2) return;
      if (s.includes('...')) {
        const parts = s.split('...').map(x => x.trim()).filter(x => x.length >= 4).sort((a, b) => b.length - a.length);
        parts.forEach(p => { if (!terms.includes(p)) terms.push(p); });
        return;
      }
      if (!terms.includes(s)) terms.push(s);
    };
    // 0. Explicit locate/match hint if ever provided
    if (f && (f.locate || f.match)) pushTerm(f.locate || f.match);
    // 1. Double-quoted AND single-quoted verbatim phrases in evidence
    const dqMatches = ev.match(new RegExp('"([^"]{2,160})"', 'g')) || [];
    dqMatches.forEach(qm => pushTerm(qm.slice(1, -1)));
    const sqMatches = ev.match(new RegExp("'([^']{2,160})'", 'g')) || [];
    sqMatches.forEach(qm => pushTerm(qm.slice(1, -1)));
    // 2. HTML tags mentioned in evidence (e.g. <table>, <div class="note">)
    const tagMatches = ev.match(new RegExp('<[a-z][a-z0-9-]*(?:\\s+[^<>]{1,40})?>', 'gi')) || [];
    tagMatches.forEach(tm => pushTerm(tm));
    // 3. Example: ...
    const exIdx = ev.indexOf('Example:');
    if (exIdx >= 0) pushTerm(ev.slice(exIdx + 8).trim().slice(0, 80));
    // 4. Heading locations like "h2 Air Duct Installation" or "Transportation, Handling Procedures, Unpacking, and Cabinet Placement"
    const hMatch = rawLoc.match(/^h([1-4])\s+(.+)$/i);
    if (hMatch) {
      selector = 'h' + hMatch[1];
      pushTerm(hMatch[2].trim());
    } else if (loc.includes(',') || (f && String(f.category || '').toLowerCase().includes('heading'))) {
      rawLoc.split(/,|\\band\\b/i).map(x => x.trim()).filter(x => x.length >= 3).forEach(x => pushTerm(x));
    }
    // 5. Step numbers like "step 3", "steps 1, 3, and 7", "steps 4 and 5"
    if (/\\bsteps?\\b/i.test(loc)) {
      const nums = (rawLoc.match(/\\b\\d+\\b/g) || []).map(n => parseInt(n, 10)).filter(n => n >= 1);
      if (nums.length) stepNums = nums;
      selector = selector || 'ol > li';
    }
    // 6. Category / keyword selectors
    if (loc.includes('main section id') || loc.includes('duplicate id')) {
      preferSelector = true;
      selector = loc.includes('main section id') ? '.section' : '[id]';
      const idTerms = terms.map(t => 'id="' + t + '"');
      terms.length = 0;
      idTerms.forEach(t => terms.push(t));
    } else if (loc.includes('broken image') || loc.includes('unlinked image') || loc.includes('image naming')) {
      preferSelector = true;
      selector = 'img';
      const urlOrFile = ev.match(new RegExp('https?:\\/\\/[^\\s;,")]+|[^\\s;,")/]+\\.(?:png|jpe?g|gif|svg|webp)', 'gi')) || [];
      urlOrFile.forEach(u => pushTerm(u));
    } else if (loc.includes('linked pdf') || loc.includes('broken article link') || loc.includes('unlinked article') || loc.includes('broken anchor') || loc.includes('missing pdf') || loc.includes('missing dwg') || loc.includes('media link')) {
      preferSelector = true;
      selector = 'a';
      const hrefOrUrl = ev.match(new RegExp('DO_NOT_MODIFY:[^\\s;,")]+|https?:\\/\\/[^\\s;,")]+|[^\\s;,")]+\\.(?:pdf|dwg|docx?|xlsx?|htm|html)', 'gi')) || [];
      hrefOrUrl.forEach(u => pushTerm(u));
    } else if (loc.includes('unit notation') || loc.includes('ui action wording')) {
      const col = ev.indexOf(':');
      if (col >= 0) ev.slice(col + 1).split(',').forEach(p => pushTerm(p));
    } else if (evLow.includes('tab indentation') || loc.includes('indentation')) {
      pushTerm('\\t');
      selector = selector || '#custom-article-div';
    } else if (evLow.includes('ref-dynamic') || loc.includes('illustration')) {
      selector = '.ref-dynamic, .quick-box';
      pushTerm('ref-dynamic');
    } else if (loc.includes('body paragraph')) {
      selector = 'p';
      pushTerm('<p');
    } else if (loc.includes('semantic markup')) {
      selector = 'b, i';
      pushTerm('<b');
      pushTerm('<i');
    } else if (loc.includes('notice') || loc.includes('note') || loc.includes('caution') || loc.includes('warning')) {
      if (loc.includes('warning')) selector = '.warning, .tko-box.is-warning';
      else if (loc.includes('caution')) selector = '.caution, .tko-box.is-caution';
      else if (loc.includes('note') && !loc.includes('notices')) selector = '.note, .tko-box.is-note';
      else selector = '.note, .caution, .warning, .tko-box';
    } else if (loc.includes('table') || evLow.includes('<table')) {
      selector = 'table';
      pushTerm('<table');
    } else if (loc.includes('lists')) {
      selector = 'ul, ol';
    } else if (loc.includes('image') || loc.includes('alt')) {
      selector = 'img';
    } else if (loc.includes('link') || loc.includes('pdf') || loc.includes('dwg') || loc.includes('anchor')) {
      selector = 'a';
    }
    // 7. Unquoted direct evidence (e.g. "Front (FrontDoor side)" or "Refer to the left-side...")
    if (!terms.length && ev.length >= 3 && ev.length <= 140) {
      pushTerm(ev);
      const col = ev.indexOf(':');
      if (col >= 0) pushTerm(ev.slice(col + 1).split(/[;|,]/)[0]);
    }
    return { selector, preferSelector, terms, stepNums, preferFirst, preferLast, rawLoc, ev };
  };

  const locateInHtmlEditor = (terms, cycleIdx, preferredTerm = '') => {
    if (!repEditor) return 0;
    const val = repEditor.value || '';
    const low = val.toLowerCase();
    const hits = [];
    const seenStarts = new Set();
    const collectTerm = (rawT) => {
      const t = String(rawT || '').toLowerCase();
      if (!t) return;
      let pos = 0;
      while (pos < low.length) {
        const at = low.indexOf(t, pos);
        if (at < 0) break;
        if (!seenStarts.has(at)) {
          seenStarts.add(at);
          hits.push({ start: at, end: at + t.length });
        }
        pos = at + Math.max(1, t.length);
      }
    };
    const searchList = preferredTerm ? [preferredTerm] : terms;
    searchList.forEach(collectTerm);
    if (!hits.length && preferredTerm) terms.forEach(collectTerm);
    hits.sort((a, b) => a.start - b.start);
    if (!hits.length) return 0;
    const pick = hits[cycleIdx % hits.length];
    let targetTop = 0;
    if (repCodeHl) {
      const preHl = highlightHtmlRep(val.slice(0, pick.start)).replace(/\\n$/, '');
      repCodeHl.innerHTML = preHl + '<mark class="hl-hit">' + esc(val.slice(pick.start, pick.end)) + '</mark>' + highlightHtmlRep(val.slice(pick.end));
      const hitMark = repCodeHl.querySelector('mark.hl-hit');
      if (hitMark) {
        targetTop = Math.max(0, Math.round(hitMark.offsetTop - repCodeHl.clientHeight * 0.42));
      } else {
        const lineNum = val.slice(0, pick.start).split('\\n').length - 1;
        const lh = parseFloat(getComputedStyle(repEditor).lineHeight) || 19;
        targetTop = Math.max(0, Math.round(lineNum * lh - repEditor.clientHeight * 0.4));
      }
    }
    try {
      repEditor.focus({ preventScroll: true });
      repEditor.setSelectionRange(pick.start, pick.end);
    } catch (_) {}
    repEditor.scrollTop = targetTop;
    if (repCodeHl) repCodeHl.scrollTop = targetTop;
    requestAnimationFrame(() => {
      repEditor.scrollTop = targetTop;
      if (repCodeHl) repCodeHl.scrollTop = targetTop;
    });
    return hits.length;
  };

  const locateInRenderedCard = (plan, cycleIdx) => {
    if (!repCard) return { count: 0, fallbackTerm: '' };
    clearReviewHighlights();
    const { selector, preferSelector, terms, stepNums, preferFirst, preferLast, rawLoc, ev } = plan;
    // 1. Try text-node highlighting first when we have specific text terms (unless preferSelector targets structural elements like .section IDs)
    const textTerms = preferSelector ? [] : terms.filter(t => !t.startsWith('<') && t !== '\\t');
    if (textTerms.length) {
      const walker = document.createTreeWalker(repCard, NodeFilter.SHOW_TEXT, null);
      const matches = [];
      let node;
      while ((node = walker.nextNode())) {
        const txt = node.nodeValue || '';
        if (!txt.trim()) continue;
        const low = txt.toLowerCase();
        for (const rawT of textTerms) {
          const t = rawT.toLowerCase();
          let pos = 0;
          while (pos < low.length) {
            const at = low.indexOf(t, pos);
            if (at < 0) break;
            matches.push({ node, start: at, len: rawT.length, text: rawT });
            pos = at + Math.max(1, t.length);
          }
        }
      }
      if (matches.length) {
        const chosen = matches[cycleIdx % matches.length];
        try {
          const range = document.createRange();
          range.setStart(chosen.node, chosen.start);
          range.setEnd(chosen.node, chosen.start + chosen.len);
          const mark = document.createElement('mark');
          mark.className = 'rep-hl-mark';
          range.surroundContents(mark);
          mark.scrollIntoView({ behavior: 'smooth', block: 'center' });
          return { count: matches.length, fallbackTerm: chosen.text };
        } catch (_) {}
      }
    }
    // 2. Step-numbered list items (e.g. "Steps 1, 3, and 7" or "Unpacking steps 4 and 5")
    if (stepNums && stepNums.length) {
      const allOls = Array.from(repCard.querySelectorAll('ol'));
      const matchedLis = [];
      allOls.forEach(ol => {
        const lis = Array.from(ol.children).filter(c => c.tagName === 'LI');
        stepNums.forEach(n => { if (lis[n - 1]) matchedLis.push(lis[n - 1]); });
      });
      if (matchedLis.length) {
        const targetEl = matchedLis[cycleIdx % matchedLis.length];
        targetEl.classList.add('rep-hl-box');
        targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return { count: matchedLis.length, fallbackTerm: (targetEl.textContent || '').trim().slice(0, 48) };
      }
    }
    // 3. Matching DOM element by selector (filtered to exact flagged items + first/last preference)
    if (selector) {
      let els = Array.from(repCard.querySelectorAll(selector));
      if (selector === 'ul, ol') els = els.filter(l => Array.from(l.children).filter(c => c.tagName === 'LI').length === 1);
      if (preferSelector && terms.length) {
        const lowTerms = terms.map(t => t.toLowerCase());
        let narrowed = [];
        if (selector === '.section' || selector === '[id]') {
          narrowed = els.filter(el => {
            const idv = (el.getAttribute('id') || '').toLowerCase();
            return idv && lowTerms.some(t => t === ('id="' + idv + '"') || t === idv);
          });
        } else if (selector === 'img') {
          narrowed = els.filter(el => {
            const src = (el.getAttribute('src') || '').toLowerCase();
            return src && lowTerms.some(t => src.includes(t) || t.includes(src));
          });
        } else if (selector === 'a') {
          const urlTerms = lowTerms.filter(t => t.includes('.') || t.includes(':') || t.includes('/'));
          const checkTerms = urlTerms.length ? urlTerms : lowTerms;
          narrowed = els.filter(el => {
            const href = (el.getAttribute('href') || '').toLowerCase();
            const durl = (el.getAttribute('data-url') || '').toLowerCase();
            const txt = (el.textContent || '').trim().toLowerCase();
            return checkTerms.some(t => (href && href.includes(t)) || (durl && durl.includes(t)) || (!urlTerms.length && txt && txt.includes(t)));
          });
        }
        if (narrowed.length) els = narrowed;
      }
      if (els.length) {
        let targetEl = els[cycleIdx % els.length];
        if (cycleIdx === 0 && preferLast) targetEl = els[els.length - 1];
        else if (cycleIdx === 0 && preferFirst) targetEl = els[0];
        // If target image is inside a collapsed .ref-target, highlight its visible trigger or open it
        let hlEl = targetEl;
        if (selector === 'img' && targetEl.closest('.ref-target')) {
          const rt = targetEl.closest('.ref-target');
          rt.classList.add('is-open');
          hlEl = targetEl;
        }
        hlEl.classList.add('rep-hl-box');
        hlEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        let fbTerm = '';
        if (preferSelector && (selector === '.section' || selector === '[id]') && targetEl.getAttribute('id')) {
          fbTerm = 'id="' + targetEl.getAttribute('id') + '"';
        } else if (selector === 'img' && targetEl.getAttribute('src')) {
          fbTerm = targetEl.getAttribute('src');
        } else if (selector === 'a') {
          fbTerm = targetEl.getAttribute('data-url') || targetEl.getAttribute('href') || (targetEl.textContent || '').trim();
        } else {
          fbTerm = (targetEl.textContent || '').trim().slice(0, 48);
        }
        return { count: els.length, fallbackTerm: fbTerm };
      }
    }
    // 4. 100% Keyword-scoring fallback across all content blocks in the article
    const stop = new Set(['that','this','with','from','have','does','into','when','only','each','using','article','section','body','step','steps','should','must','found','appears','separate','rather','than','first','natural','phrase']);
    const words = (rawLoc + ' ' + ev).toLowerCase().replace(/[^a-z0-9\\s-]/g, ' ').split(/\\s+/).filter(w => w.length >= 4 && !stop.has(w));
    if (words.length) {
      const blocks = Array.from(repCard.querySelectorAll('h2, h3, h4, li, td, .tko-box, .quick-box, div')).filter(el => {
        const t = (el.textContent || '').trim();
        return t.length >= 4 && t.length <= 600 && el.id !== 'custom-article-div' && !el.classList.contains('section');
      });
      let bestEl = null, bestScore = 0;
      for (const el of blocks) {
        const low = (el.textContent || '').toLowerCase();
        let sc = 0;
        for (const w of words) { if (low.includes(w)) sc++; }
        if (sc > bestScore) { bestScore = sc; bestEl = el; }
      }
      if (bestEl && bestScore > 0) {
        bestEl.classList.add('rep-hl-box');
        bestEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return { count: 1, fallbackTerm: (bestEl.textContent || '').trim().slice(0, 48) };
      }
    }
    return { count: 0, fallbackTerm: '' };
  };

  const rvCycleMap = new Map();

  const applyRepFix = async (onlyLoc = '', singleBtn = null, singleIdx = -1) => {
    clearReviewHighlights();
    const locLow = String(onlyLoc || '').toLowerCase();
    const isMediaOrLinkLoc = isMediaOrLinkLocRep;
    const hasOpenMediaOrLink = (a.reviewFindings || []).some(f => f && !f._fixed && !f._applied && isMediaOrLinkLoc(String(f.location || '').toLowerCase()));
    const wantsMediaOrLink = locLow ? isMediaOrLinkLoc(locLow) : hasOpenMediaOrLink;
    let workHtml = currentHtml;
    const allApplied = [];
    let anyChanged = false;
    let extraWarn = '';

    const res = runAutoFixRep(workHtml, onlyLoc);
    if (res.changed) {
      workHtml = res.html;
      anyChanged = true;
      allApplied.push(...res.applied);
    }

    if (wantsMediaOrLink) {
      if (window.opener && !window.opener.closed && typeof window.opener.__epilotAutoFixMediaAndLinks === 'function') {
        if (singleBtn) singleBtn.textContent = 'Fixing...';
        try {
          const mlRes = await window.opener.__epilotAutoFixMediaAndLinks(workHtml, onlyLoc);
          if (mlRes && mlRes.changed && mlRes.html) {
            workHtml = mlRes.html;
            anyChanged = true;
            if (Array.isArray(mlRes.applied)) allApplied.push(...mlRes.applied);
          }
          if (mlRes && mlRes.warn) extraWarn = mlRes.warn;
        } catch (err) {
          extraWarn = 'Media/link auto-fix failed: ' + ((err && err.message) || err);
        }
      } else if (locLow) {
        showMsg('Open Folder Preview from an active ePilot tab to auto-fix Media Server & Article links.', 'warn');
        return;
      }
    }

    if (!anyChanged) {
      if (singleBtn) singleBtn.textContent = 'Fix';
      showMsg(extraWarn || 'No safe auto-fixes left to apply on this article.', 'warn');
      return;
    }
    currentHtml = workHtml.trim() ? formatHtml(workHtml) : workHtml;
    a.bodyHtml = currentHtml;
    if (repEditor) repEditor.value = currentHtml;
    syncCode();
    rerenderCard();
    isDirty = (currentHtml !== origHtml);
    syncDirty();
    const findingsArr = a.reviewFindings || [];
    if (singleBtn && singleIdx >= 0 && findingsArr[singleIdx]) {
      findingsArr[singleIdx]._fixed = true;
      singleBtn.textContent = '\u2713 Fixed';
      singleBtn.classList.add('is-done');
      singleBtn.disabled = true;
      const rowEl = singleBtn.closest('.rep-rv-item');
      if (rowEl) rowEl.classList.add('is-resolved');
    } else {
      findingsArr.forEach((f, i) => {
        if (!f || f._applied) return;
        const l = String(f.location || '').toLowerCase();
        const isSafeHtml = l.includes('root wrapper') || l.includes('body paragraph') || l.includes('main section id') || l.includes('lists') || l.includes('notices') || l.includes('pdf link class') || l.includes('dwg link class') || l.includes('semantic markup') || l.includes('linked text formatting') || l.includes('image triggers') || l.includes('unit notation');
        if (isSafeHtml || (isMediaOrLinkLoc(l) && !extraWarn)) {
          f._fixed = true;
          const b = pane.querySelector('.rep-rv-fix-btn[data-rv-fix="' + i + '"]');
          if (b) { b.textContent = '\u2713 Fixed'; b.classList.add('is-done'); b.disabled = true; }
          const rEl = pane.querySelector('.rep-rv-item[data-rv-idx="' + i + '"]');
          if (rEl) rEl.classList.add('is-resolved');
        }
      });
    }
    const fixAllEl = pane.querySelector('#rep-btn-fixall');
    if (fixAllEl) {
      const remFix = pane.querySelectorAll('.rep-rv-fix-btn:not(:disabled)').length;
      if (remFix === 0) fixAllEl.style.display = 'none';
      else fixAllEl.textContent = '\u2728 Auto-Fix (' + remFix + ')';
    }
    renderBulkFixBar();
    showMsg('\u2728 Auto-fixed: ' + allApplied.join(', ') + (extraWarn ? ' (' + extraWarn + ')' : '') + ' — review and click Apply to eGain (or Reset to undo).', 'ok');
  };

  const fixAllBtn = pane.querySelector('#rep-btn-fixall');
  if (fixAllBtn) {
    fixAllBtn.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      applyRepFix('', null, -1);
    });
  }
  pane.querySelectorAll('.rep-rv-fix-btn[data-rv-fix]').forEach(btn => {
    btn.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      const idx = parseInt(btn.getAttribute('data-rv-fix') || '0', 10);
      const finding = (a.reviewFindings || [])[idx];
      if (!finding) return;
      applyRepFix(finding.location || '', btn, idx);
    });
  });

  pane.querySelectorAll('.rep-rv-item[data-rv-idx]').forEach(itemEl => {
    itemEl.addEventListener('click', () => {
      const idx = parseInt(itemEl.getAttribute('data-rv-idx') || '0', 10);
      const finding = (a.reviewFindings || [])[idx];
      if (!finding) return;
      pane.querySelectorAll('.rep-rv-item.is-active').forEach(el => el.classList.remove('is-active'));
      itemEl.classList.add('is-active');
      const cycle = rvCycleMap.get(idx) || 0;
      const plan = extractFindingSearchPlan(finding);
      const rendRes = locateInRenderedCard(plan, cycle);
      const htmlTerms = plan.terms.slice();
      if (rendRes.fallbackTerm && !htmlTerms.includes(rendRes.fallbackTerm)) htmlTerms.push(rendRes.fallbackTerm);
      const htmlTotal = locateInHtmlEditor(htmlTerms, cycle, rendRes.fallbackTerm || '');
      const total = Math.max(rendRes.count, htmlTotal);
      const hitBadge = itemEl.querySelector('[data-rv-hit]');
      if (hitBadge) {
        hitBadge.textContent = total > 0 ? (((cycle % total) + 1) + '/' + total) : 'Locate';
      }
      if (total > 0) rvCycleMap.set(idx, (cycle + 1) % total);
    });
  });

  const origFormatted = formatHtml(origHtml);
  if (repEditor) {
    repEditor.value = isDirty ? (currentHtml.trim() ? formatHtml(currentHtml) : currentHtml) : origFormatted;
    syncCode();
    repEditor.addEventListener('scroll', () => {
      if (repCodeHl) { repCodeHl.scrollTop = repEditor.scrollTop; repCodeHl.scrollLeft = repEditor.scrollLeft; }
    });
    repEditor.addEventListener('input', () => {
      currentHtml = repEditor.value;
      a.bodyHtml = currentHtml;
      isDirty = (currentHtml !== origFormatted && currentHtml !== origHtml);
      syncCode();
      syncDirty();
      clearTimeout(liveTimer);
      liveTimer = setTimeout(rerenderCard, 120);
    });
    repEditor.addEventListener('keydown', (e) => {
      if (e.key === 'Tab' && isEditMode) {
        e.preventDefault();
        const s = repEditor.selectionStart, en = repEditor.selectionEnd;
        repEditor.value = repEditor.value.slice(0, s) + '  ' + repEditor.value.slice(en);
        repEditor.selectionStart = repEditor.selectionEnd = s + 2;
        repEditor.dispatchEvent(new Event('input'));
      }
    });
  }

  rerenderCard();
  if (repCard) {
    repCard.addEventListener('input', () => {
      if (!isEditMode) return;
      currentHtml = extractCleanCard();
      a.bodyHtml = currentHtml;
      if (repEditor) repEditor.value = formatHtml(currentHtml);
      syncCode();
      isDirty = (currentHtml !== origHtml);
      syncDirty();
    });
  }

  // Draggable middle splitter between HTML and Rendered
  if (repSplitBar && repSplit) {
    const RSP_KEY = 'epilot_rep_inner_split';
    const setPct = (p) => {
      const c = Math.max(25, Math.min(72, Math.round(p * 10) / 10));
      repSplit.style.setProperty('--rep-split-l', c + '%');
    };
    try { const sv = parseFloat(localStorage.getItem(RSP_KEY) || ''); if (sv >= 25 && sv <= 72) setPct(sv); } catch (_) {}
    let dragging = false;
    repSplitBar.addEventListener('mousedown', (e) => {
      e.preventDefault(); dragging = true; repSplitBar.classList.add('dragging');
      document.body.style.cursor = 'col-resize'; document.body.style.userSelect = 'none';
    });
    const onMove = (e) => {
      if (!dragging) return;
      const r = repSplit.getBoundingClientRect();
      setPct(((e.clientX - r.left) / Math.max(1, r.width)) * 100);
    };
    const onUp = () => {
      if (!dragging) return;
      dragging = false; repSplitBar.classList.remove('dragging');
      document.body.style.cursor = ''; document.body.style.userSelect = '';
      try { const cur = parseFloat(getComputedStyle(repSplit).getPropertyValue('--rep-split-l')); if (cur >= 25 && cur <= 72) localStorage.setItem(RSP_KEY, String(cur)); } catch (_) {}
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    repSplitBar.addEventListener('dblclick', () => { setPct(46); try { localStorage.setItem(RSP_KEY, '46'); } catch (_) {} });
  }

  if (editBtn) editBtn.onclick = () => setEditMode(!isEditMode);
  if (fmtBtn) fmtBtn.onclick = () => {
    if (!repEditor || !isEditMode) return;
    repEditor.value = formatHtml(repEditor.value);
    currentHtml = repEditor.value;
    a.bodyHtml = currentHtml;
    syncCode();
    rerenderCard();
    isDirty = (currentHtml !== origFormatted && currentHtml !== origHtml);
    syncDirty();
  };
  if (resetBtn) resetBtn.onclick = () => {
    currentHtml = origHtml;
    a.bodyHtml = origHtml;
    isDirty = false;
    (a.reviewFindings || []).forEach(f => { if (f && !f._applied) f._fixed = false; });
    if (repEditor) repEditor.value = origFormatted;
    syncCode();
    rerenderCard();
    syncDirty();
    pane.querySelectorAll('.rep-rv-fix-btn').forEach(b => {
      const idx = parseInt(b.getAttribute('data-rv-fix') || '-1', 10);
      const f = (a.reviewFindings || [])[idx];
      if (f && f._applied) return;
      b.textContent = 'Fix';
      b.classList.remove('is-done');
      b.disabled = false;
      const rEl = b.closest('.rep-rv-item');
      if (rEl) rEl.classList.remove('is-resolved');
    });
    const fixAllEl = pane.querySelector('#rep-btn-fixall');
    if (fixAllEl) {
      const remFix = pane.querySelectorAll('.rep-rv-fix-btn:not(:disabled)').length;
      if (remFix > 0) { fixAllEl.style.display = 'inline-flex'; fixAllEl.textContent = '\u2728 Auto-Fix (' + remFix + ')'; }
    }
    renderBulkFixBar();
    showMsg('Reverted to original HTML.', 'ok');
  };
  if (applyBtn) applyBtn.onclick = async () => {
    if (!window.opener || window.opener.closed || typeof window.opener.__epilotApplyPreviewHtml !== 'function') {
      showMsg('eGain tab with ePilot is no longer connected. Use Copy HTML and paste into eGain instead.', 'err');
      return;
    }
    const mode = applyModeEl ? applyModeEl.value : 'checkin';
    if (inZzzArchive && mode === 'publish') {
      showMsg('SAFETY STOP: Publishing inside Zzz Archive is permanently blocked. Switch to Check-In.', 'err');
      return;
    }
    applyBtn.disabled = true;
    const origLbl = applyBtn.textContent;
    applyBtn.textContent = 'Applying\u2026';
    try {
      const res = await window.opener.__epilotApplyPreviewHtml(numericId, currentHtml, mode, a.folderPath || '', a.articleId || '', a.title || '');
      if (res && res.ok) {
        setEditMode(false);
        a._origBodyHtml = currentHtml;
        isDirty = false;
        (a.reviewFindings || []).forEach(f => { if (f && f._fixed) f._applied = true; });
        if (mode === 'checkin' || mode === 'publish') {
          a.isCheckedOut = 'No';
          a.checkedOutBy = '';
          a.stage = mode === 'publish' ? 'Published' : 'Draft';
        }
        renderTopRight();
        renderTree();
        showMsg(res.msg || '\u2713 Applied to eGain!', 'ok');
      } else {
        showMsg((res && res.reason) || 'Open this article in eGain first, then click Apply to eGain.', 'warn');
      }
    } catch (err) {
      showMsg('Could not apply HTML: ' + ((err && err.message) || 'unknown error'), 'err');
    } finally {
      applyBtn.disabled = false;
      applyBtn.textContent = origLbl;
    }
  };

  pane.querySelector('#btn-props').onclick = () => { showProps = !showProps; renderReader(a); };
  pane.querySelector('#btn-copy-html').onclick = (e) => copyText(repEditor ? repEditor.value : formatHtml(currentHtml), e.currentTarget);
  pane.querySelector('#btn-print-pdf').onclick = () => window.print();
  const modeBtn = pane.querySelector('#btn-mode');
  if (modeBtn) {
    modeBtn.onclick = () => {
      viewMode = viewMode === 'split' ? 'rendered' : 'split';
      const nextSplit = viewMode === 'split';
      modeBtn.classList.toggle('active', nextSplit);
      modeBtn.textContent = nextSplit ? 'Live Editor' : 'Preview Only';
      if (repBody) repBody.classList.toggle('is-preview-only', !nextSplit);
      if (nextSplit) syncCode();
    };
  }
}

const qInput = document.getElementById('q');
const qClear = document.getElementById('q-clear');
qInput.addEventListener('input', () => {
  qClear.style.display = qInput.value ? 'inline-block' : 'none';
  renderTree();
});
qClear.addEventListener('click', () => {
  qInput.value = '';
  qClear.style.display = 'none';
  qInput.focus();
  renderTree();
});
document.getElementById('chips').querySelectorAll('.chip').forEach(c => {
  c.addEventListener('click', () => {
    document.getElementById('chips').querySelectorAll('.chip').forEach(x => x.classList.remove('active'));
    c.classList.add('active');
    activeFilter = c.getAttribute('data-f');
    renderTree();
  });
});
document.getElementById('btn-toggle-tree').addEventListener('click', (e) => {
  if (collapsedFolders.size === 0) {
    folders.forEach((f, i) => {
      if (i > 0 || !folderHasSub[0]) collapsedFolders.add(f.path);
    });
    e.target.textContent = 'Expand All';
  } else {
    collapsedFolders.clear();
    e.target.textContent = 'Collapse All';
  }
  renderTree();
});
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S')) {
    e.preventDefault();
    const ab = document.getElementById('btn-apply');
    const ag = document.getElementById('rep-apply-group');
    if (ab && !ab.disabled && ag && ag.style.display !== 'none') ab.click();
    return;
  }
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.isContentEditable) return;
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  const items = visibleArticleOrder;
  const idx = items.findIndex(a => artKeyOf(a) === selectedArticleKey);
  if (idx === -1) return;
  const next = e.key === 'ArrowDown' ? Math.min(items.length - 1, idx + 1) : Math.max(0, idx - 1);
  if (next !== idx) { e.preventDefault(); selectedArticleKey = artKeyOf(items[next]); renderTree(true); }
});

renderTopRight();
renderTree();

const repLb = document.createElement('div');
repLb.className = 'rep-lb';
repLb.innerHTML = '<div class="rep-lb-card"><div class="rep-lb-top"><span id="rep-lb-title"></span><button type="button" class="rep-lb-x" aria-label="Close">&times;</button></div><div class="rep-lb-body" id="rep-lb-body"></div></div>';
document.body.appendChild(repLb);
const closeRepLb = () => repLb.classList.remove('open');
repLb.addEventListener('click', (e) => { if (e.target === repLb || e.target.classList.contains('rep-lb-x')) closeRepLb(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeRepLb(); });
window.addEventListener('message', (e) => {
  if (!e.data) return;
  if (e.data.type === 'epilot-tko-resize') {
    const pf = document.getElementById('paper-frame');
    if (pf && e.data.h) pf.style.height = Math.max(420, Number(e.data.h) + 24) + 'px';
    return;
  }
  if (e.data.type !== 'epilot-tko-lb') return;
  document.getElementById('rep-lb-title').textContent = e.data.title || 'Figure';
  document.getElementById('rep-lb-body').innerHTML = e.data.html || '';
  repLb.classList.add('open');
});
</script>
</body>
</html>`;
  }

  function exportHTMLReport(downloadOnly = false, opts = {}) {
    const hideFix = Boolean(opts && opts.hideFix);
    const curFrame = document.querySelector('iframe.cke_wysiwyg_frame');
    if (curFrame && curFrame.contentDocument) captureEditorStyles(curFrame.contentDocument);
    const acc = computeScanAccuracy();
    const html = buildHTMLReportDocument({
      version: VERSION,
      sourceOrigin: window.location.origin,
      hideFix,
      rootName: state.rootName,
      rootPath: state.rootPath,
      exportedAt: new Date().toLocaleString(),
      stats: state.stats,
      accuracy: acc,
      editorCss: state.editorCss || '',
      editorLinks: state.editorLinks || [],
      folders: state.folders.map((f) => ({
        name: f.name,
        path: f.path,
        folderId: f.folderId || '',
        relativeDepth: f.relativeDepth || 0,
        articleCount: f.articleCount || 0,
      })),
      articles: (() => {
        const revByKey = new Map();
        const revById = new Map();
        for (const r of (reviewState.results || [])) {
          if (!r) continue;
          const k = `${r.articleId || ''}::${r.folderPath || ''}::${r.articleTitle || ''}`;
          revByKey.set(k, r.findings || []);
          if (r.articleId) revById.set(String(r.articleId), r.findings || []);
        }
        return state.articles.filter((a) => a.recordType === 'Article').map((a) => {
          const k = `${a.articleId || ''}::${a.folderPath || ''}::${a.title || ''}`;
          const findings = revByKey.get(k) || (a.articleId ? revById.get(String(a.articleId)) : null) || [];
          return findings.length ? Object.assign({}, a, { reviewFindings: findings }) : a;
        });
      })(),
    });

    const filename = `${sanitizeFilename(state.rootName)}_${timestampSlug()}_${hideFix ? 'preview_nofix' : 'preview'}.html`;
    if (downloadOnly) {
      triggerDownload(html, filename, 'text/html;charset=utf-8;');
      return;
    }
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const blobUrl = URL.createObjectURL(blob);
    const win = window.open(blobUrl, '_blank');
    if (!win) {
      triggerDownload(html, filename, 'text/html;charset=utf-8;');
    }
    setTimeout(() => { try { URL.revokeObjectURL(blobUrl); } catch (_) {} }, 120000);
  }

  async function copyMarkdownSummary() {
    const lines = [
      `# ePilot Scan: ${state.rootName}`,
      `- **Path:** ${state.rootPath}`,
      `- **Folders:** ${state.stats.foldersDone} | **Articles:** ${state.stats.articlesDone} | **Checked Out:** ${state.stats.checkedOutArticles} | **Empty:** ${state.stats.emptyArticles}`,
      '',
      '| Folder Path | Article Title | Article ID | Status | Checked Out By | Modified By | Modified On | Words | Empty |',
      '| :--- | :--- | :--- | :--- | :--- | :--- | :--- | ---: | :--- |',
    ];
    for (const a of state.articles.filter((r) => r.recordType === 'Article')) {
      const escPipe = (v) => String(v || '').replace(/\|/g, '\\|');
      lines.push(
        `| ${escPipe(a.folderPath)} | ${escPipe(a.title)} | \`${escPipe(a.articleId)}\` | ${escPipe(a.stage)} | ${escPipe(a.checkedOutBy)} | ${escPipe(a.lastModifiedBy)} | ${escPipe(a.lastModifiedOn)} | ${a.wordCount} | ${a.isEmpty} |`
      );
    }
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setStatus('Copied Markdown summary to clipboard!');
    } catch (_) {
      triggerDownload(lines.join('\n'), `${sanitizeFilename(state.rootName)}_${timestampSlug()}.md`, 'text/markdown;charset=utf-8;');
      setStatus('Clipboard blocked — downloaded Markdown summary instead.');
    }
  }

  // ---------- Floating UI (High-Contrast Daylight Modern Theme) ----------
  const SVG = {
    compass: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" style="flex-shrink:0;"><path d="M21 3L3.5 10.6c-.7.3-.6 1.3.1 1.5l6.8 2.1 2.1 6.8c.2.7 1.2.8 1.5.1L21 3Z" fill="rgba(255,255,255,0.22)" stroke="#ffffff" stroke-width="2" stroke-linejoin="round"/><path d="M20.5 3.5L10.4 13.6" stroke="#ffffff" stroke-width="2" stroke-linecap="round"/></svg>',
    refresh: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><polyline points="21 3 21 9 15 9"/></svg>',
    min: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"><line x1="5" y1="12" x2="19" y2="12"/></svg>',
    close: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
    play: '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg>',
    file: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="12" y1="18" x2="12" y2="12"/><polyline points="9 15 12 12 15 15"/></svg>',
    download: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>',
    checkin: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>',
    publish: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5"/><polyline points="5 12 12 5 19 12"/></svg>',
    apply: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>',
    eye: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>',
    spinWhite: '<svg class="egs-tr-spin" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M21 12a9 9 0 1 1-6.22-8.56"/></svg>',
    search: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>',
    okCircle: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" style="flex-shrink:0;"><circle cx="12" cy="12" r="10" fill="#dcfce7"/><path d="M8 12.5l2.5 2.5L16 9.5" stroke="#059669" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    warnTri: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" style="flex-shrink:0;"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" fill="#fef3c7" stroke="#d97706" stroke-width="2" stroke-linejoin="round"/><line x1="12" y1="9" x2="12" y2="13" stroke="#d97706" stroke-width="2.2" stroke-linecap="round"/><circle cx="12" cy="17" r="1" fill="#d97706"/></svg>',
    errCircle: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" style="flex-shrink:0;"><circle cx="12" cy="12" r="10" fill="#ffe4e6"/><path d="M15 9l-6 6M9 9l6 6" stroke="#dc2626" stroke-width="2.3" stroke-linecap="round"/></svg>',
    skipCircle: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" style="flex-shrink:0;"><circle cx="12" cy="12" r="10" fill="#f1f5f9"/><path d="M9 8.5l4.5 3.5L9 15.5V8.5zM15.5 8.5v7" stroke="#64748b" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    comment: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" style="flex-shrink:0;"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" fill="#dbeafe" stroke="#2563eb" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    linkIcon: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" style="flex-shrink:0;"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" stroke="#be123c" stroke-width="2.2" stroke-linecap="round"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" stroke="#be123c" stroke-width="2.2" stroke-linecap="round"/></svg>',
    cloud: '<svg width="13" height="13" viewBox="0 0 24 24" fill="#e0f2fe" stroke="#0284c7" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;"><path d="M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z"/></svg>',
    folderSm: '<svg width="13" height="13" viewBox="0 0 24 24" fill="#fef3c7" stroke="#d97706" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>',
    infoCircle: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" style="flex-shrink:0;"><circle cx="12" cy="12" r="10" fill="#e0f2fe"/><line x1="12" y1="16" x2="12" y2="12" stroke="#0284c7" stroke-width="2.2" stroke-linecap="round"/><circle cx="12" cy="8" r="1" fill="#0284c7"/></svg>',
  };

  function logIconHtml(icon) {
    const raw = String(icon || '').trim();
    if (raw === '✅' || raw === '✓') return SVG.okCircle;
    if (raw === '⚠️' || raw === '⚠') return SVG.warnTri;
    if (raw === '❌' || raw === '🛑') return SVG.errCircle;
    if (raw === '⏭️' || raw === '⏭') return SVG.skipCircle;
    if (raw === '💬') return SVG.comment;
    if (raw === '🔗') return SVG.linkIcon;
    if (raw === '☁️' || raw === '☁') return SVG.cloud;
    if (raw === '📁') return SVG.folderSm;
    if (raw === 'ℹ️' || raw === 'ℹ') return SVG.infoCircle;
    return `<span>${escapeHtml(raw)}</span>`;
  }

  const panel = document.createElement('div');
  panel.id = PANEL_ID;
  panel.style.cssText = [
    'position:fixed',
    'top:16px',
    'right:16px',
    'width:400px',
    'max-width:calc(100vw - 32px)',
    'background:#ffffff',
    'color:#0f172a',
    'color-scheme:light',
    'border:1px solid rgba(203,213,225,0.88)',
    'border-radius:14px',
    'box-shadow:0 22px 54px -10px rgba(15,23,42,0.20),0 6px 16px -4px rgba(15,23,42,0.08),0 0 0 1px rgba(15,23,42,0.05)',
    'z-index:2147483647',
    'font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Inter,Roboto,sans-serif',
    'font-size:12.5px',
    'display:flex',
    'flex-direction:column',
    'max-height:calc(100vh - 28px)',
    'overflow:hidden',
    '-webkit-font-smoothing:antialiased',
  ].join(';');

  panel.innerHTML = `
    <style>
      #${PANEL_ID} *{box-sizing:border-box;}
      #${PANEL_ID} button{transition:background 0.15s,border-color 0.15s,opacity 0.15s,transform 0.08s,box-shadow 0.15s;font-family:inherit;}
      #${PANEL_ID} button:not(:disabled):hover{filter:brightness(0.97);}
      #${PANEL_ID} button:not(:disabled):active{transform:translateY(0.5px);}
      #${PANEL_ID} .egs-icon-btn{width:28px;height:28px;border-radius:8px;background:rgba(255,255,255,0.1);border:1px solid rgba(255,255,255,0.16);color:#ffffff;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;}
      #${PANEL_ID} .egs-icon-btn:hover{background:rgba(255,255,255,0.22);border-color:rgba(255,255,255,0.32);color:#ffffff;filter:none;}
      #${PANEL_ID} .egs-card{background:#f8fafc;border:1px solid #cbd5e1;border-radius:10px;padding:7px 10px;transition:border-color 0.15s,background 0.15s,box-shadow 0.15s;}
      #${PANEL_ID} .egs-card > div:first-child{font-variant-numeric:tabular-nums;}
      #${PANEL_ID} .egs-filter-card{cursor:pointer;user-select:none;}
      #${PANEL_ID} .egs-filter-card:hover{border-color:#93c5fd;background:#f8faff;}
      #${PANEL_ID} .egs-filter-card.is-on{border-color:#2563eb;background:#eff6ff;box-shadow:0 0 0 2px rgba(37,99,235,0.14);}
      #${PANEL_ID} .egs-mini-pill{display:inline-flex;align-items:center;gap:4px;padding:2px 8px;border-radius:999px;background:#f8fafc;border:1px solid #e2e8f0;font-variant-numeric:tabular-nums;transition:border-color 0.15s,background 0.15s;}
      #${PANEL_ID} .egs-mini-pill.is-clickable{cursor:pointer;user-select:none;}
      #${PANEL_ID} .egs-mini-pill.is-clickable:hover{border-color:#93c5fd;background:#eff6ff;}
      #${PANEL_ID} .egs-mini-pill.is-on{border-color:#059669;background:#ecfdf5;box-shadow:0 0 0 2px rgba(5,150,105,0.14);}
      #${PANEL_ID} .egs-log-jump{cursor:pointer;border-radius:5px;padding:1px 4px;margin:-1px -4px;transition:background 0.12s;}
      #${PANEL_ID} .egs-log-jump:hover{background:#e0f2fe;text-decoration:underline;}
      #${PANEL_ID} .egs-jump-toggle{width:22px;height:22px;border-radius:6px;border:1px solid #cbd5e1;background:#ffffff;color:#475569;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;padding:0;}
      #${PANEL_ID} .egs-jump-toggle:hover,#${PANEL_ID} .egs-jump-toggle.is-on{border-color:#2563eb;color:#2563eb;background:#eff6ff;}
      @keyframes egs-shimmer{0%{background-position:200% 0;}100%{background-position:-200% 0;}}
      #${PANEL_ID} #egs-bar{transition:width 0.28s ease,background 0.3s ease;}
      #${PANEL_ID} #egs-bar.egs-bar-run{background:linear-gradient(90deg,#2563eb 0%,#38bdf8 40%,#60a5fa 50%,#2563eb 100%) !important;background-size:200% 100% !important;animation:egs-shimmer 1.8s linear infinite;}
      #${PANEL_ID} #egs-bar.egs-bar-done{background:linear-gradient(90deg,#10b981,#059669) !important;animation:none !important;}
      #${PANEL_ID} .egs-tr-search-box{display:none;align-items:center;gap:6px;height:28px;padding:0 8px;border:1px solid #cbd5e1;border-radius:8px;background:#f8fafc;transition:border-color 0.15s,box-shadow 0.15s,background 0.15s;}
      #${PANEL_ID} .egs-tr-search-box:focus-within{border-color:#2563eb;background:#ffffff;box-shadow:0 0 0 2.5px rgba(37,99,235,0.14);}
      #${PANEL_ID} .egs-tr-search-in{flex:1;min-width:0;height:100%;padding:0 !important;margin:0 !important;border:none !important;background:transparent !important;box-shadow:none !important;font-size:11.5px !important;color:#0f172a !important;outline:none !important;}
      #${PANEL_ID} .egs-tab-tree-btn{height:35px;padding:0 13px;border-radius:9px;font-size:12px;font-weight:700;cursor:pointer;border:1.5px solid #cbd5e1;background:#f8fafc;color:#334155;white-space:nowrap;display:inline-flex;align-items:center;gap:5px;flex-shrink:0;}
      #${PANEL_ID} .egs-tab-tree-btn:hover{background:#eff6ff;border-color:#93c5fd;color:#1d4ed8;filter:none;}
      #${PANEL_ID} .egs-tab-trigger{width:100%;height:35px;padding:0 11px;font-size:12.5px;font-weight:700;color:#0f172a;background:#eff6ff;border:1.5px solid #2563eb;border-radius:9px;cursor:pointer;display:flex;align-items:center;justify-content:space-between;gap:8px;text-align:left;}
      #${PANEL_ID} .egs-tab-trigger:hover{filter:none;box-shadow:0 0 0 3px rgba(37,99,235,0.12);}
      #${PANEL_ID} .egs-tab-trigger .egs-tab-chev{transition:transform 0.16s ease;flex-shrink:0;}
      #${PANEL_ID} .egs-tab-trigger[aria-expanded="true"] .egs-tab-chev{transform:rotate(180deg);}
      #${PANEL_ID} .egs-tab-menu{display:none;position:absolute;top:calc(100% + 5px);left:0;right:0;z-index:50;background:#ffffff;border:1.5px solid #cbd5e1;border-radius:11px;box-shadow:0 14px 32px rgba(15,23,42,0.16),0 2px 6px rgba(15,23,42,0.08);overflow:hidden;}
      #${PANEL_ID} .egs-tab-menu.open{display:block;}
      #${PANEL_ID} .egs-tab-list{padding:4px;display:flex;flex-direction:column;gap:2px;}
      #${PANEL_ID} .egs-tab-opt{width:100%;border:none;background:transparent;border-radius:7px;padding:7px 9px;font-size:12.5px;font-weight:600;color:#1e293b;cursor:pointer;display:flex;align-items:center;justify-content:space-between;gap:8px;text-align:left;}
      #${PANEL_ID} .egs-tab-opt:hover,#${PANEL_ID} .egs-tab-opt.is-hovered{background:#eff6ff;color:#1d4ed8;filter:none;}
      #${PANEL_ID} .egs-tab-opt.is-active{background:#dbeafe;color:#1d4ed8;font-weight:700;}
      #${PANEL_ID} .egs-tab-opt-chk{font-size:11px;font-weight:800;color:#2563eb;opacity:0;}
      #${PANEL_ID} .egs-tab-opt.is-active .egs-tab-opt-chk{opacity:1;}
      #${PANEL_ID} .egs-tab-preview{border-top:1px solid #e2e8f0;background:#f8fafc;padding:9px 11px 10px;}
      #${PANEL_ID} .egs-tab-preview-title{font-size:10.5px;font-weight:800;letter-spacing:0.04em;text-transform:uppercase;color:#1d4ed8;margin-bottom:4px;}
      #${PANEL_ID} .egs-tab-preview-list{margin:0;padding-left:15px;font-size:11.5px;line-height:1.45;color:#334155;}
      #${PANEL_ID} .egs-tab-preview-list li{margin:2px 0;}
      #${PANEL_ID} .egs-opt-drawer{background:#f8fafc;border:1px solid #cbd5e1;border-radius:9px;padding:6px 10px;font-size:11.5px;color:#334155;}
      #${PANEL_ID} .egs-opt-drawer summary{cursor:pointer;user-select:none;font-weight:600;color:#334155;}
      #${PANEL_ID} .egs-safety-pill{display:flex;align-items:center;gap:7px;cursor:pointer;background:#fffbeb;border:1px solid #f59e0b;border-radius:8px;padding:6px 9px;color:#92400e;font-size:11.5px;font-weight:600;margin-top:2px;}
      #${PANEL_ID} .egs-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;border-radius:8px;padding:7px 10px;font-size:12px;font-weight:600;cursor:pointer;border:1px solid transparent;line-height:1.2;letter-spacing:-0.01em;}
      #${PANEL_ID} .egs-btn-primary{background:linear-gradient(180deg,#2563eb 0%,#1d4ed8 100%);color:#ffffff;box-shadow:0 2px 6px rgba(37,99,235,0.28);}
      #${PANEL_ID} .egs-btn-primary:not(:disabled):hover{filter:brightness(1.06);}
      #${PANEL_ID} .egs-btn-sky{background:linear-gradient(180deg,#0284c7 0%,#0369a1 100%);color:#ffffff;box-shadow:0 2px 6px rgba(2,132,199,0.24);}
      #${PANEL_ID} .egs-btn-sky:not(:disabled):hover{filter:brightness(1.06);}
      #${PANEL_ID} .egs-btn-emerald{background:linear-gradient(180deg,#059669 0%,#047857 100%);color:#ffffff;box-shadow:0 2px 6px rgba(5,150,105,0.24);}
      #${PANEL_ID} .egs-btn-emerald:not(:disabled):hover{filter:brightness(1.06);}
      #${PANEL_ID} .egs-btn-soft{background:#ffffff;color:#0f172a;border-color:#334155;box-shadow:0 1px 2px rgba(15,23,42,0.05);}
      #${PANEL_ID} .egs-btn-soft:not(:disabled):hover{border-color:#475569;background:#f1f5f9;filter:none;}
      #${PANEL_ID} .egs-btn-warn{background:#fef3c7;color:#92400e;border-color:#f59e0b;}
      #${PANEL_ID} .egs-btn-danger{background:#ffe4e6;color:#be123c;border-color:#fb7185;}
      #${PANEL_ID} input[type="checkbox"]{accent-color:#2563eb;width:14px;height:14px;cursor:pointer;margin:0;flex-shrink:0;}
      #${PANEL_ID} select{background:#ffffff;color:#0f172a;border:1.5px solid #cbd5e1;border-radius:8px;padding:4px 8px;font-size:12px;font-weight:600;outline:none;color-scheme:light;}
      #${PANEL_ID} select:focus{border-color:#2563eb;box-shadow:0 0 0 3px rgba(37,99,235,0.16);}
      #${PANEL_ID} ::-webkit-scrollbar{width:6px;height:6px;}
      #${PANEL_ID} ::-webkit-scrollbar-track{background:#f1f5f9;border-radius:999px;}
      #${PANEL_ID} ::-webkit-scrollbar-thumb{background:#94a3b8;border-radius:999px;}
      #${PANEL_ID} ::-webkit-scrollbar-thumb:hover{background:#64748b;}
      #${PANEL_ID} .egs-resize-w{position:absolute;top:0;bottom:0;left:0;width:6px;cursor:ew-resize;z-index:50;transition:background 0.15s;}
      #${PANEL_ID} .egs-resize-w:hover,#${PANEL_ID} .egs-resize-w.is-resizing{background:rgba(37,99,235,0.28);}
      #${PANEL_ID} .egs-err-copy{cursor:pointer;border-radius:4px;padding:1px 3px;margin:-1px -3px;}
      #${PANEL_ID} .egs-err-copy:hover{background:#ffe4e6;text-decoration:underline;}
      #${PANEL_ID} .egs-chip-btn{border:1px solid rgba(15,23,42,0.16);background:rgba(255,255,255,0.75);color:inherit;border-radius:6px;padding:2px 7px;font-size:10px;font-weight:700;cursor:pointer;flex-shrink:0;}
      #${PANEL_ID} .egs-chip-btn:hover{background:#ffffff;filter:none;}
      @keyframes egs-pulse{0%,100%{opacity:1;transform:scale(1);}50%{opacity:0.45;transform:scale(0.85);}}
      @keyframes egs-spin{to{transform:rotate(360deg);}}
      #${PANEL_ID} .egs-tr-spin{animation:egs-spin 0.85s linear infinite;flex-shrink:0;}
      #${PANEL_ID} .egs-tr-head{transition:background 0.12s ease;border-radius:6px;}
      #${PANEL_ID} .egs-tr-head:hover{background:#f1f5f9 !important;}
      #${PANEL_ID} .egs-tr-head.is-active:hover{background:#dbeafe !important;}
      #${PANEL_ID} .egs-tr-art{transition:background 0.12s ease;border-radius:5px;}
      #${PANEL_ID} .egs-tr-art:hover{background:#f1f5f9 !important;}
      #${PANEL_ID} .egs-tr-art.is-active:hover{background:#dbeafe !important;}
      #${PANEL_ID} .egs-tr-pill{border:1px solid #cbd5e1;background:#ffffff;color:#475569;border-radius:999px;padding:2px 9px;font-size:10.5px;font-weight:600;cursor:pointer;line-height:1.4;}
      #${PANEL_ID} .egs-tr-pill.is-on{background:#2563eb;border-color:#2563eb;color:#ffffff;}
      #${PANEL_ID} .egs-tr-pill:hover:not(.is-on){background:#f1f5f9;color:#0f172a;filter:none;}
      #${PANEL_ID} #egs-live-dot{display:none;width:8px;height:8px;border-radius:999px;background:#4ade80;box-shadow:0 0 8px #4ade80;animation:egs-pulse 1.3s ease-in-out infinite;}
      #${PANEL_ID} .egs-ver-btn{display:inline-flex;align-items:center;font-size:10.5px;font-weight:700;background:rgba(255,255,255,0.16);color:#ffffff;border:1px solid rgba(255,255,255,0.34);padding:2px 9px;border-radius:999px;cursor:pointer;line-height:1.35;transition:background 0.15s ease,border-color 0.15s ease,transform 0.12s ease,box-shadow 0.15s ease;font-variant-numeric:tabular-nums;white-space:nowrap;}
      #${PANEL_ID} .egs-ver-btn:hover:not(:disabled){background:rgba(255,255,255,0.28);border-color:rgba(255,255,255,0.62);box-shadow:0 2px 8px rgba(15,23,42,0.18);transform:translateY(-0.5px);filter:none;}
      #${PANEL_ID} .egs-ver-btn:active:not(:disabled){transform:translateY(0.5px);}
      #${PANEL_ID} .egs-ver-btn.is-checking{opacity:0.85;}
      #${PANEL_ID} .egs-ver-btn.is-ok{background:rgba(16,185,129,0.34);border-color:rgba(167,243,208,0.8);color:#ecfdf5;}
      #${PANEL_ID} .egs-ver-btn.is-pulling{background:rgba(245,158,11,0.36);border-color:rgba(253,230,138,0.85);color:#fffbeb;}
      #${PANEL_ID} #egs-keepalive.is-on{background:rgba(16,185,129,0.42);border-color:rgba(167,243,208,0.88);color:#ecfdf5;box-shadow:0 0 8px rgba(52,211,153,0.48);}
      #${PANEL_ID} #egs-keepalive.is-on:hover{background:rgba(16,185,129,0.56);}
      #${PANEL_ID} .egs-dl-menu{display:none;position:absolute;bottom:calc(100% + 5px);right:0;min-width:196px;background:#ffffff;border:1px solid #cbd5e1;border-radius:10px;box-shadow:0 10px 26px rgba(15,23,42,0.18);padding:4px;z-index:120;flex-direction:column;gap:2px;}
      #${PANEL_ID} .egs-dl-menu.open{display:flex;}
      #${PANEL_ID} .egs-dl-opt{display:flex;flex-direction:column;align-items:flex-start;gap:1px;width:100%;text-align:left;background:transparent;border:none;border-radius:7px;padding:6px 9px;cursor:pointer;color:#0f172a;font-family:inherit;}
      #${PANEL_ID} .egs-dl-opt:hover{background:#f1f5f9;filter:none;}
      #${PANEL_ID} .egs-dl-opt strong{font-size:11.5px;font-weight:700;color:#0f172a;}
      #${PANEL_ID} .egs-dl-opt span{font-size:10px;color:#64748b;}
    </style>
    <div id="egs-resize-w" class="egs-resize-w" title="Drag to resize panel width"></div>
    <div id="egs-header" title="Drag to move · Double-click to minimize/restore" style="background:linear-gradient(135deg,#1e3a8a 0%,#2563eb 100%);color:#ffffff;padding:10px 12px 10px 14px;display:flex;justify-content:space-between;align-items:center;cursor:move;user-select:none;flex-shrink:0;">
      <div style="font-weight:700;font-size:14px;display:flex;align-items:center;gap:7px;letter-spacing:-0.015em;min-width:0;">
        ${SVG.compass}
        <span>ePilot</span>
        <button id="egs-refresh" type="button" class="egs-ver-btn" title="Click to check &amp; pull latest ePilot update"><span id="egs-ver-txt">v${VERSION}</span></button>
        <span id="egs-live-dot" title="Running"></span>
        <span id="egs-elapsed" style="display:none;font-size:11px;font-weight:600;color:#dbeafe;font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;"></span>
      </div>
      <div style="display:flex;gap:4px;align-items:center;">
        <button id="egs-preview" class="egs-icon-btn" title="Article Preview">${SVG.eye}</button>
        <button id="egs-keepalive" class="egs-icon-btn" title="Keep-Alive (Off)" aria-pressed="false"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M9 12l2 2 4-4"/></svg></button>
        <button id="egs-close" class="egs-icon-btn" title="Close">${SVG.close}</button>
      </div>
    </div>
    <div id="egs-toast" style="display:none;padding:7px 12px;font-size:11.5px;font-weight:700;text-align:center;flex-shrink:0;"></div>
    <div id="egs-body" style="padding:10px 12px 12px;display:flex;flex-direction:column;gap:9px;overflow-y:auto;flex:1;min-height:0;background:#ffffff;">
      <div class="egs-card" style="padding:7px 10px;display:flex;align-items:flex-start;gap:7px;background:#f1f5f9;">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#2563eb" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;margin-top:2px;"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>
        <div id="egs-selected" title="(Click a folder in eGain)" style="font-size:11.5px;color:#334155;font-weight:500;word-break:break-word;flex:1;min-width:0;line-height:1.35;">(Click a folder in eGain)</div>
        <button id="egs-jump-btn" type="button" class="egs-jump-toggle" title="Quick Jump to Article by ID">${SVG.search}</button>
      </div>
      <div id="egs-jump-bar" style="display:none;align-items:center;gap:5px;padding:5px 8px;background:#f8fafc;border:1px solid #cbd5e1;border-radius:9px;">
        <input id="egs-jump-input" type="text" placeholder="Article ID (e.g. KB-117140)..." style="flex:1;min-width:0;background:#ffffff;color:#0f172a;border:1px solid #cbd5e1;border-radius:6px;padding:4px 8px;font-size:11.5px;outline:none;" />
        <button id="egs-jump-go" type="button" class="egs-btn egs-btn-primary" style="padding:4px 10px;font-size:11px;flex-shrink:0;">Go</button>
      </div>

      <div id="egs-tab-wrap" style="position:relative;display:flex;align-items:center;gap:6px;">
        <div style="position:relative;flex:1;min-width:0;">
          <button id="egs-tab-trigger" type="button" class="egs-tab-trigger" aria-label="Select ePilot tool" aria-haspopup="listbox" aria-expanded="false">
            <span id="egs-tab-label" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">Import Flow</span>
            <svg class="egs-tab-chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#2563eb" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
          </button>
        </div>
        <button id="egs-tab-tree" class="egs-tab-tree-btn" title="Live folder &amp; article progress tree">Tree</button>
        <div id="egs-tab-menu" class="egs-tab-menu" role="listbox" aria-label="ePilot tools">
          <div id="egs-tab-list" class="egs-tab-list">
            <button type="button" class="egs-tab-opt is-active" role="option" data-tab="import"><span class="egs-tab-opt-label">Import Flow</span><span class="egs-tab-opt-chk">✓</span></button>
            <button type="button" class="egs-tab-opt" role="option" data-tab="media"><span class="egs-tab-opt-label">Media &amp; Article Linker</span><span class="egs-tab-opt-chk">✓</span></button>
            <button type="button" class="egs-tab-opt" role="option" data-tab="actions"><span class="egs-tab-opt-label">Bulk Actions</span><span class="egs-tab-opt-chk">✓</span></button>
            <button type="button" class="egs-tab-opt" role="option" data-tab="upload"><span class="egs-tab-opt-label">Excel Update</span><span class="egs-tab-opt-chk">✓</span></button>
            <button type="button" class="egs-tab-opt" role="option" data-tab="overview"><span class="egs-tab-opt-label">Scan &amp; Review</span><span class="egs-tab-opt-chk">✓</span></button>
          </div>
          <div id="egs-tab-preview" class="egs-tab-preview">
            <div id="egs-tab-preview-title" class="egs-tab-preview-title">Import Flow</div>
            <ul id="egs-tab-preview-list" class="egs-tab-preview-list"></ul>
          </div>
        </div>
      </div>

      <div style="background:#e2e8f0;height:4px;border-radius:999px;overflow:hidden;flex-shrink:0;">
        <div id="egs-bar" style="height:100%;width:0%;background:linear-gradient(90deg,#2563eb,#06b6d4);transition:width 0.25s ease;"></div>
      </div>

      <div id="egs-pane-overview" style="display:none;flex-direction:column;gap:7px;">
        <div class="egs-card" style="padding:5px 8px;display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:11px;">
          <span style="color:#475569;font-weight:600;flex-shrink:0;">Scope</span>
          <div style="display:inline-flex;background:#f1f5f9;border:1px solid #cbd5e1;border-radius:8px;padding:2px;gap:2px;">
            <button type="button" id="egs-scan-scope-all" class="egs-tr-pill is-on" style="border-radius:6px;padding:2px 8px;font-size:10.5px;">All in Folder</button>
            <button type="button" id="egs-scan-scope-article" class="egs-tr-pill" style="border-radius:6px;padding:2px 8px;font-size:10.5px;">This Article</button>
            <button type="button" id="egs-scan-scope-pick" class="egs-tr-pill" style="border-radius:6px;padding:2px 8px;font-size:10.5px;">Pick Articles</button>
          </div>
        </div>
        <div id="egs-scan-picker" class="egs-card" style="display:none;flex-direction:column;gap:5px;padding:7px 8px;">
          <div style="display:flex;align-items:center;gap:4px;">
            <input id="egs-scan-pick-q" type="text" placeholder="Filter articles..." style="flex:1;min-width:0;background:#ffffff;color:#0f172a;border:1px solid #cbd5e1;border-radius:6px;padding:3px 7px;font-size:11px;outline:none;" />
            <button type="button" id="egs-scan-pick-all" class="egs-tr-pill" style="padding:2px 6px;font-size:10px;">All</button>
            <button type="button" id="egs-scan-pick-none" class="egs-tr-pill" style="padding:2px 6px;font-size:10px;">None</button>
            <button type="button" id="egs-scan-pick-reload" class="egs-tr-pill" title="Reload articles from selected folder" style="padding:2px 6px;font-size:10.5px;">&#8635;</button>
          </div>
          <div id="egs-scan-pick-list" style="max-height:150px;overflow-y:auto;display:flex;flex-direction:column;gap:3px;font-size:11px;background:#ffffff;border:1px solid #e2e8f0;border-radius:7px;padding:5px;"></div>
          <div style="display:flex;justify-content:space-between;align-items:center;font-size:10.5px;color:#475569;">
            <span id="egs-scan-pick-info">Select articles to scan &amp; review</span>
            <b id="egs-scan-pick-cnt" style="color:#2563eb;">0 selected</b>
          </div>
        </div>
        <div style="display:flex;gap:6px;">
          <button id="egs-start" class="egs-btn egs-btn-primary" style="flex:1;">${SVG.play}<span>Start Scan &amp; Review</span></button>
          <button id="egs-reset" class="egs-btn egs-btn-soft" style="display:none;" title="Clear progress and start fresh">Reset</button>
          <button id="egs-pause" disabled class="egs-btn egs-btn-warn" style="opacity:0.45;">Pause</button>
          <button id="egs-stop" disabled class="egs-btn egs-btn-danger" style="opacity:0.45;">Stop</button>
        </div>

        <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:5px;text-align:center;">
          <div class="egs-card" style="padding:5px 4px;">
            <div id="egs-s-folders" style="font-weight:700;font-size:13px;color:#0f172a;">0/0</div>
            <div style="font-size:9.5px;color:#475569;">Folders</div>
          </div>
          <div class="egs-card" style="padding:5px 4px;">
            <div id="egs-s-articles" style="font-weight:700;font-size:13px;color:#2563eb;">0</div>
            <div style="font-size:9.5px;color:#475569;">Articles</div>
          </div>
          <div id="egs-card-rv-issues" class="egs-card egs-filter-card" data-rev-filter="comments" title="Click to filter review log by comments" style="padding:5px 4px;">
            <div id="egs-rv-issues" style="font-weight:700;font-size:13px;color:#b45309;">0</div>
            <div style="font-size:9.5px;color:#475569;">Comments</div>
          </div>
          <div id="egs-card-rv-links" class="egs-card egs-filter-card" data-rev-filter="links" title="Click to filter review log by link issues" style="padding:5px 4px;">
            <div id="egs-rv-links" style="font-weight:700;font-size:13px;color:#be123c;">0</div>
            <div style="font-size:9.5px;color:#475569;">Link Issues</div>
          </div>
        </div>

        <div style="display:flex;justify-content:space-between;align-items:center;font-size:10.5px;color:#475569;padding:0 1px;gap:6px;">
          <span id="egs-pill-rv-clean" class="egs-mini-pill is-clickable" data-rev-filter="clean" title="Click to filter review log by clean articles">Clean <b id="egs-rv-clean" style="color:#047857;">0</b></span>
          <span class="egs-mini-pill">Locked <b id="egs-s-locked" style="color:#b45309;">0</b></span>
          <span class="egs-mini-pill">Empty <b id="egs-s-empty" style="color:#be123c;">0</b></span>
        </div>

        <div id="egs-accuracy" style="display:none;border-radius:8px;padding:6px 9px;font-size:11.5px;border:1px solid #34d399;background:#ecfdf5;color:#047857;"></div>

        <div id="egs-status" style="font-size:11.5px;color:#334155;min-height:18px;line-height:1.35;word-break:break-word;">
          Select any folder in eGain and click <b style="color:#0f172a;">Start Scan &amp; Review</b> to inventory &amp; peer-review all subfolders and articles in one pass.
        </div>

        <div id="egs-rev-log" style="max-height:150px;overflow-y:auto;border:1px solid #cbd5e1;border-radius:10px;padding:7px;background:#f8fafc;font-size:11px;display:flex;flex-direction:column;gap:4px;">
          <div style="color:#64748b;text-align:center;padding:8px;">Live peer review results will appear here.</div>
        </div>

        <div id="egs-exports" style="display:none;flex-direction:column;gap:5px;border-top:1px solid #e2e8f0;padding-top:7px;">
          <div style="font-size:10px;text-transform:uppercase;letter-spacing:0.04em;font-weight:700;color:#475569;">Export Results</div>
          <div style="display:flex;gap:5px;position:relative;">
            <button id="egs-exp-html" class="egs-btn egs-btn-emerald" style="flex:1;padding:7px 10px;font-size:12px;">${SVG.eye}<span>Folder Preview</span></button>
            <button id="egs-exp-html-dl" class="egs-btn egs-btn-emerald" style="padding:7px 11px;flex-shrink:0;" title="Download Folder Preview (.html)">${SVG.download}</button>
            <div id="egs-exp-html-menu" class="egs-dl-menu" role="menu">
              <button type="button" id="egs-exp-html-dl-full" class="egs-dl-opt" role="menuitem"><strong>Preview (.html)</strong><span>Includes Auto-Fix &amp; Fix buttons</span></button>
              <button type="button" id="egs-exp-html-dl-nofix" class="egs-dl-opt" role="menuitem"><strong>No-Fix Preview (.html)</strong><span>Clean peer-review copy (no Fix)</span></button>
            </div>
          </div>
          <div id="egs-rev-med-wrap" style="display:none;align-items:center;gap:5px;padding:4px 7px;background:#f8fafc;border:1px solid #cbd5e1;border-radius:8px;font-size:11px;">
            <span style="color:#475569;font-weight:700;font-size:10px;text-transform:uppercase;white-space:nowrap;">Media Folder</span>
            <input id="egs-rev-med-folder" type="text" placeholder="auto-detected or type folder..." style="flex:1;min-width:0;background:#ffffff;color:#0f172a;border:1px solid #cbd5e1;border-radius:6px;padding:3px 7px;font-size:11px;outline:none;" />
          </div>
          <button id="egs-rev-autofix" class="egs-btn egs-btn-sky" style="display:none;width:100%;padding:7px 10px;font-size:12px;" title="Auto-fix safe HTML, Style Guide, Media Server URLs, &amp; exact-match Article links (Save &amp; Check-In only — never auto-publishes)">✨ Auto-Fix Safe Issues</button>
          <button id="egs-rev-autofix-bak" class="egs-btn egs-btn-soft" style="display:none;width:100%;padding:6px 8px;font-size:11.5px;">${SVG.download}<span>Download Pre-Fix Backup (.json)</span></button>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:5px;">
            <button id="egs-exp-xlsx" class="egs-btn egs-btn-soft" style="padding:6px 8px;font-size:11.5px;">${SVG.download}<span>Scan (.xlsx)</span></button>
            <button id="egs-rev-export-zip" class="egs-btn egs-btn-soft" style="padding:6px 8px;font-size:11.5px;">${SVG.download}<span>Review (.zip)</span></button>
          </div>
          <details style="font-size:11px;color:#64748b;margin-top:1px;">
            <summary style="cursor:pointer;user-select:none;font-weight:600;color:#64748b;padding:2px 2px;">More</summary>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:5px;margin-top:5px;">
              <button id="egs-exp-json" class="egs-btn egs-btn-soft" style="padding:6px 8px;font-size:11.5px;">Full JSON</button>
              <button id="egs-exp-md" class="egs-btn egs-btn-soft" style="padding:6px 8px;font-size:11.5px;">Copy Markdown</button>
            </div>
          </details>
        </div>
      </div>

      <div id="egs-pane-tree" style="display:none;flex-direction:column;gap:6px;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:5px;">
          <div style="display:flex;gap:4px;align-items:center;">
            <button id="egs-tr-f-all" class="egs-tr-pill is-on">All</button>
            <button id="egs-tr-f-err" class="egs-tr-pill">Errors</button>
            <button id="egs-tr-search-btn" class="egs-tr-pill" title="Quick search folders &amp; articles" style="width:24px;height:22px;padding:0;display:inline-flex;align-items:center;justify-content:center;">${SVG.search}</button>
          </div>
          <div style="display:flex;gap:6px;align-items:center;min-width:0;">
            <span id="egs-tree-count" style="font-size:10.5px;color:#334155;font-weight:700;font-variant-numeric:tabular-nums;white-space:nowrap;">0/0</span>
            <button id="egs-tr-toggle-all" class="egs-tr-pill" title="Collapse or expand all folders">Collapse</button>
          </div>
        </div>
        <div id="egs-tr-search-wrap" class="egs-tr-search-box" style="display:none;">
          <span style="color:#94a3b8;display:inline-flex;flex-shrink:0;pointer-events:none;">${SVG.search}</span>
          <input id="egs-tr-search" type="text" class="egs-tr-search-in" placeholder="Filter folders or articles..." autocomplete="off" />
          <button id="egs-tr-search-clear" type="button" title="Clear search" style="display:none;width:18px;height:18px;border:none;background:transparent;color:#64748b;cursor:pointer;font-size:14px;line-height:1;padding:0;flex-shrink:0;align-items:center;justify-content:center;">&times;</button>
        </div>
        <div style="position:relative;">
          <div id="egs-tree-list" style="max-height:345px;overflow-y:auto;border:1px solid #cbd5e1;border-radius:10px;padding:6px;background:#ffffff;font-size:11.5px;display:flex;flex-direction:column;gap:0;box-shadow:0 1px 2px rgba(15,23,42,0.04) inset;">
            <div style="color:#64748b;padding:18px 12px;text-align:center;">Start an import, scan, action, or update to watch live folder &amp; article progress.</div>
          </div>
          <button id="egs-tr-jump" title="Jump to active item" style="display:none;position:absolute;right:12px;bottom:10px;width:28px;height:28px;align-items:center;justify-content:center;background:#2563eb;color:#ffffff;border:none;border-radius:999px;cursor:pointer;box-shadow:0 4px 12px rgba(37,99,235,0.38);padding:0;"></button>
        </div>
        <div id="egs-tree-legend" style="display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:10px;font-size:10px;color:#64748b;padding:2px 4px;font-variant-numeric:tabular-nums;">
          <span style="display:inline-flex;align-items:center;gap:3px;"><svg width="11" height="11" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="10" fill="#dcfce7"/><path d="M8 12.5l2.5 2.5L16 9.5" stroke="#059669" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>Done</span>
          <span style="display:inline-flex;align-items:center;gap:3px;"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#2563eb" stroke-width="2.6" stroke-linecap="round"><path d="M21 12a9 9 0 1 1-6.22-8.56"/></svg>Active</span>
          <span style="display:inline-flex;align-items:center;gap:3px;"><svg width="11" height="11" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="10" fill="#f1f5f9"/><path d="M9 8.5l4.5 3.5L9 15.5V8.5zM15.5 8.5v7" stroke="#64748b" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>Skipped</span>
          <span style="display:inline-flex;align-items:center;gap:3px;"><svg width="11" height="11" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="10" fill="#ffe4e6"/><path d="M12 8v5M12 16h.01" stroke="#dc2626" stroke-width="2.5" stroke-linecap="round"/></svg>Error</span>
          <span style="display:inline-flex;align-items:center;gap:3px;"><svg width="11" height="11" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="7" stroke="#cbd5e1" stroke-width="2"/></svg>Pending</span>
        </div>
      </div>

      <div id="egs-pane-actions" style="display:none;flex-direction:column;gap:7px;">
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
          <button id="egs-act-checkin" class="egs-btn egs-btn-sky">${SVG.checkin}<span>Check-In All</span></button>
          <button id="egs-act-publish" class="egs-btn egs-btn-emerald">${SVG.publish}<span>Publish All</span></button>
        </div>
        <div id="egs-act-pub-note" style="display:none;font-size:11px;line-height:1.35;padding:5px 8px;border-radius:7px;font-weight:600;background:#fff1f2;border:1px solid #fecdd3;color:#be123c;">🛑 Publish All is permanently disabled inside Zzz Archive.</div>
        <div style="display:flex;gap:6px;">
          <button id="egs-act-resume" class="egs-btn egs-btn-emerald" style="display:none;flex:1;">Resume Action</button>
          <button id="egs-act-reset" class="egs-btn egs-btn-soft" style="display:none;" title="Clear stopped progress">Reset</button>
          <button id="egs-act-pause" disabled class="egs-btn egs-btn-warn" style="flex:1;opacity:0.45;">Pause</button>
          <button id="egs-act-stop" disabled class="egs-btn egs-btn-danger" style="flex:1;opacity:0.45;">Stop</button>
        </div>

        <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:5px;text-align:center;">
          <div class="egs-card" style="padding:5px 4px;">
            <div id="egs-a-pub" style="font-weight:700;font-size:13px;color:#047857;">0</div>
            <div style="font-size:9.5px;color:#475569;">Published</div>
          </div>
          <div class="egs-card" style="padding:5px 4px;">
            <div id="egs-a-chk" style="font-weight:700;font-size:13px;color:#0369a1;">0</div>
            <div style="font-size:9.5px;color:#475569;">Checked-In</div>
          </div>
          <div class="egs-card" style="padding:5px 4px;">
            <div id="egs-a-skip" style="font-weight:700;font-size:13px;color:#475569;">0</div>
            <div style="font-size:9.5px;color:#475569;">Skipped</div>
          </div>
          <div class="egs-card" style="padding:5px 4px;">
            <div id="egs-a-err" style="font-weight:700;font-size:13px;color:#be123c;">0</div>
            <div style="font-size:9.5px;color:#475569;">Errors</div>
          </div>
        </div>

        <div id="egs-act-status" style="font-size:11.5px;color:#334155;line-height:1.4;">Select a folder and choose an action above.</div>
        <div id="egs-act-log" style="max-height:185px;overflow-y:auto;border:1px solid #cbd5e1;border-radius:10px;padding:7px;background:#f8fafc;font-size:11px;display:flex;flex-direction:column;gap:4px;">
          <div style="color:#64748b;text-align:center;padding:10px;">Action log will appear here.</div>
        </div>
        <button id="egs-act-export-log" class="egs-btn egs-btn-soft" style="display:none;padding:6px 10px;font-size:11.5px;">${SVG.download}<span>Download Action Log (.csv)</span></button>
        <button id="egs-act-export-backup" class="egs-btn egs-btn-soft" style="display:none;padding:6px 10px;font-size:11.5px;">${SVG.download}<span>Download Pre-Change Backup (.json)</span></button>
      </div>

      <div id="egs-pane-upload" style="display:none;flex-direction:column;gap:7px;">
        <input type="file" id="egs-up-file" accept=".xlsx" style="display:none;" />
        <button id="egs-up-pick" class="egs-btn egs-btn-soft" style="width:100%;">${SVG.file}<span>Choose Updated Excel (.xlsx)</span></button>
        <div id="egs-up-file-info" style="display:none;border-radius:9px;padding:7px 10px;font-size:11.5px;line-height:1.35;border:1px solid #34d399;background:#ecfdf5;color:#047857;"></div>

        <div class="egs-card" style="display:flex;flex-direction:column;gap:5px;font-size:12px;color:#1e293b;">
          <label style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
            <span style="color:#475569;">After edit</span>
            <select id="egs-up-mode">
              <option value="checkin" selected>Save &amp; Check-In</option>
              <option value="publish">Save &amp; Publish</option>
              <option value="save">Save Only (Checked Out)</option>
            </select>
          </label>
          <div id="egs-up-pub-note" style="display:none;font-size:11px;line-height:1.35;padding:5px 8px;border-radius:7px;font-weight:600;"></div>
        </div>

        <div style="display:flex;gap:6px;">
          <button id="egs-up-apply" disabled class="egs-btn egs-btn-primary" style="flex:1;opacity:0.45;">${SVG.apply}<span>Apply Excel</span></button>
          <button id="egs-up-reset" class="egs-btn egs-btn-soft" style="display:none;" title="Clear stopped progress">Reset</button>
          <button id="egs-up-pause" disabled class="egs-btn egs-btn-warn" style="opacity:0.45;">Pause</button>
          <button id="egs-up-stop" disabled class="egs-btn egs-btn-danger" style="opacity:0.45;">Stop</button>
        </div>

        <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:5px;text-align:center;">
          <div class="egs-card" style="padding:5px 4px;">
            <div id="egs-u-upd" style="font-weight:700;font-size:13px;color:#047857;">0</div>
            <div style="font-size:9.5px;color:#475569;">Updated</div>
          </div>
          <div class="egs-card" style="padding:5px 4px;">
            <div id="egs-u-unch" style="font-weight:700;font-size:13px;color:#475569;">0</div>
            <div style="font-size:9.5px;color:#475569;">Unchanged</div>
          </div>
          <div class="egs-card" style="padding:5px 4px;">
            <div id="egs-u-miss" style="font-weight:700;font-size:13px;color:#b45309;">0</div>
            <div style="font-size:9.5px;color:#475569;">Not in File</div>
          </div>
          <div class="egs-card" style="padding:5px 4px;">
            <div id="egs-u-err" style="font-weight:700;font-size:13px;color:#be123c;">0</div>
            <div style="font-size:9.5px;color:#475569;">Errors</div>
          </div>
        </div>

        <div id="egs-up-status" style="font-size:11.5px;color:#334155;line-height:1.4;">Choose an updated ePilot Excel (.xlsx) to apply edits back to eGain.</div>
        <div id="egs-up-log" style="max-height:175px;overflow-y:auto;border:1px solid #cbd5e1;border-radius:10px;padding:7px;background:#f8fafc;font-size:11px;display:flex;flex-direction:column;gap:4px;">
          <div style="color:#64748b;text-align:center;padding:10px;">Update log will appear here.</div>
        </div>
        <button id="egs-up-export-log" class="egs-btn egs-btn-soft" style="display:none;padding:6px 10px;font-size:11.5px;">${SVG.download}<span>Download Update Log (.csv)</span></button>
      </div>

      <div id="egs-pane-import" style="display:flex;flex-direction:column;gap:7px;">
        <input type="file" id="egs-imp-dir" webkitdirectory directory multiple style="display:none;" />
        <input type="file" id="egs-imp-zip" accept=".zip" style="display:none;" />
        <div id="egs-imp-pick-row" style="display:flex;gap:5px;">
          <button id="egs-imp-pick" class="egs-btn egs-btn-soft" style="flex:1;">${SVG.file}<span>Choose Articles Folder (.htm)</span></button>
          <button id="egs-imp-zip-pick" class="egs-btn egs-btn-soft" style="padding:7px 9px;font-size:11.5px;" title="Import from a .zip archive (bypasses Windows 260-char MAX_PATH limit)">📦 .zip</button>
        </div>
        <div id="egs-imp-info" style="display:none;border-radius:9px;padding:6px 9px;font-size:11px;line-height:1.35;border:1px solid #34d399;background:#ecfdf5;color:#047857;"></div>

        <input type="file" id="egs-imp-med-dir" webkitdirectory directory multiple style="display:none;" />
        <div id="egs-imp-med-row" style="display:flex;gap:5px;">
          <button id="egs-imp-med-pick" class="egs-btn egs-btn-soft" style="flex:1;padding:6px 8px;font-size:11.5px;">📁 + Local Media Folder (optional)</button>
          <button id="egs-imp-med-clear" class="egs-btn egs-btn-danger" style="display:none;padding:6px 8px;font-size:11px;" title="Remove local media folder">×</button>
        </div>
        <div id="egs-imp-med-info" style="display:none;border-radius:9px;padding:6px 9px;font-size:11px;line-height:1.35;border:1px solid #38bdf8;background:#f0f9ff;color:#0369a1;"></div>

        <div id="egs-imp-tpl-box" class="egs-card" style="font-size:11px;color:#334155;line-height:1.35;padding:6px 10px;">
          <div id="egs-imp-tpl-text"><span style="font-size:9.5px;text-transform:uppercase;letter-spacing:0.05em;color:#475569;font-weight:700;margin-right:5px;">Attributes</span><b style="color:#2563eb;">fLoadTKOTheme · Everyone · Auto Type</b> · opens on Article #1</div>
          <button id="egs-imp-continue" class="egs-btn egs-btn-emerald" style="display:none;width:100%;margin-top:6px;">${SVG.play}<span>Continue Import (Use These Attributes)</span></button>
        </div>

        <div class="egs-card" style="display:flex;flex-direction:column;gap:6px;font-size:11.5px;color:#1e293b;">
          <label style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
            <span style="color:#475569;">After create</span>
            <select id="egs-imp-mode">
              <option value="checkin" selected>Save &amp; Check-In</option>
              <option value="publish">Save &amp; Publish</option>
              <option value="save">Save Only (Checked Out)</option>
            </select>
          </label>
          <div id="egs-imp-pub-note" style="display:none;font-size:11px;line-height:1.35;padding:5px 8px;border-radius:7px;font-weight:600;"></div>
          <details style="font-size:11px;color:#475569;padding-top:4px;border-top:1px solid #e2e8f0;">
            <summary style="cursor:pointer;user-select:none;font-weight:600;color:#475569;">Options</summary>
            <label style="display:flex;align-items:center;gap:7px;cursor:pointer;margin-top:6px;color:#1e293b;font-size:11.5px;">
              <input type="checkbox" id="egs-imp-skip-existing" checked />
              <span>Skip existing articles (uncheck to update body)</span>
            </label>
            <label style="display:flex;align-items:center;gap:7px;cursor:pointer;margin-top:5px;color:#1e293b;font-size:11.5px;">
              <input type="checkbox" id="egs-imp-auto-articles" checked />
              <span>Auto-link articles (2-pass: save all &rarr; link &rarr; check-in/publish)</span>
            </label>
          </details>
        </div>

        <div style="display:flex;gap:6px;">
          <button id="egs-imp-start" disabled class="egs-btn egs-btn-primary" style="flex:1;opacity:0.45;">${SVG.apply}<span>Import to eGain</span></button>
          <button id="egs-imp-reset" class="egs-btn egs-btn-soft" style="display:none;" title="Clear stopped progress">Reset</button>
          <button id="egs-imp-pause" disabled class="egs-btn egs-btn-warn" style="opacity:0.45;">Pause</button>
          <button id="egs-imp-stop" disabled class="egs-btn egs-btn-danger" style="opacity:0.45;">Stop</button>
        </div>

        <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:5px;text-align:center;">
          <div class="egs-card" style="padding:5px 4px;">
            <div id="egs-i-fold" style="font-weight:700;font-size:13px;color:#2563eb;">0</div>
            <div style="font-size:9.5px;color:#475569;">Folders</div>
          </div>
          <div class="egs-card" style="padding:5px 4px;">
            <div id="egs-i-created" style="font-weight:700;font-size:13px;color:#047857;">0</div>
            <div style="font-size:9.5px;color:#475569;">Created</div>
          </div>
          <div class="egs-card" style="padding:5px 4px;">
            <div id="egs-i-skip" style="font-weight:700;font-size:13px;color:#475569;">0</div>
            <div style="font-size:9.5px;color:#475569;">Skipped</div>
          </div>
          <div class="egs-card" style="padding:5px 4px;">
            <div id="egs-i-err" style="font-weight:700;font-size:13px;color:#be123c;">0</div>
            <div style="font-size:9.5px;color:#475569;">Errors</div>
          </div>
        </div>

        <div id="egs-imp-status" style="font-size:11.5px;color:#334155;line-height:1.4;">Choose a local folder with .htm files, customize attributes, and click Import.</div>
        <div id="egs-imp-log" style="max-height:165px;overflow-y:auto;border:1px solid #cbd5e1;border-radius:10px;padding:7px;background:#f8fafc;font-size:11px;display:flex;flex-direction:column;gap:4px;">
          <div style="color:#64748b;text-align:center;padding:10px;">Import log will appear here.</div>
        </div>
        <button id="egs-imp-export-log" class="egs-btn egs-btn-soft" style="display:none;padding:6px 10px;font-size:11.5px;">${SVG.download}<span>Download Import Log (.csv)</span></button>
        <button id="egs-imp-export-backup" class="egs-btn egs-btn-soft" style="display:none;padding:6px 10px;font-size:11.5px;">${SVG.download}<span>Download Pre-Change Backup (.json)</span></button>
      </div>

      <div id="egs-pane-media" style="display:none;flex-direction:column;gap:7px;">
        <div id="egs-med-conn-card" class="egs-card" style="display:flex;flex-direction:column;gap:6px;font-size:11px;color:#334155;line-height:1.4;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
            <span id="egs-med-conn-badge" style="font-size:10.5px;font-weight:700;color:#b45309;">Media Server: Not Connected (1-time setup)</span>
            <div style="display:flex;gap:4px;align-items:center;">
            </div>
          </div>
          <div id="egs-med-conn-actions" style="display:flex;flex-direction:column;gap:5px;">
            <div id="egs-med-conn-hint" style="font-size:10.5px;color:#475569;">Click <b>Open Media Server</b> → click your <b>ePilot</b> bookmarklet there (auto-connects once per session).</div>
            <button id="egs-med-open" class="egs-btn egs-btn-sky" style="width:100%;padding:6px 8px;font-size:11.5px;">Open Media Server</button>
            <button id="egs-med-paste" style="align-self:flex-end;background:transparent;border:none;color:#64748b;font-size:10px;cursor:pointer;padding:0;text-decoration:underline;">Paste key manually</button>
            <div id="egs-med-paste-box" style="display:none;flex-direction:column;gap:5px;margin-top:2px;">
              <textarea id="egs-med-paste-ta" rows="2" placeholder="Paste Media Server Key here (Ctrl+V)..." style="width:100%;background:#ffffff;color:#0f172a;border:1px solid #94a3b8;border-radius:7px;padding:6px 8px;font-size:11px;resize:vertical;outline:none;"></textarea>
              <button id="egs-med-paste-apply" class="egs-btn egs-btn-emerald" style="padding:5px 8px;font-size:11px;">Apply Key</button>
            </div>
          </div>
        </div>

        <div class="egs-card" style="display:flex;flex-direction:column;gap:5px;">
          <label for="egs-med-folder" style="font-size:10.5px;font-weight:700;color:#475569;text-transform:uppercase;letter-spacing:0.04em;">Media Server Folder Name</label>
          <input type="text" id="egs-med-folder" placeholder="e.g. product_media" style="width:100%;background:#ffffff;color:#0f172a;border:1px solid #94a3b8;border-radius:8px;padding:7px 10px;font-size:12px;outline:none;" />
          <div id="egs-med-choices" style="display:none;flex-direction:column;gap:4px;max-height:120px;overflow-y:auto;"></div>
        </div>

        <div id="egs-med-info" style="display:none;border-radius:9px;padding:7px 10px;font-size:11.5px;line-height:1.35;border:1px solid #34d399;background:#ecfdf5;color:#047857;"></div>

        <div class="egs-card" style="display:flex;flex-direction:column;gap:6px;font-size:11.5px;color:#1e293b;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
            <span style="color:#475569;">Scope</span>
            <div style="display:inline-flex;background:#f1f5f9;border:1px solid #cbd5e1;border-radius:8px;padding:2px;gap:2px;">
              <button type="button" id="egs-med-scope-folder" class="egs-tr-pill is-on" style="border-radius:6px;padding:2px 9px;font-size:11px;">Folder</button>
              <button type="button" id="egs-med-scope-article" class="egs-tr-pill" style="border-radius:6px;padding:2px 9px;font-size:11px;">This Article</button>
            </div>
          </div>
          <label style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
            <span style="color:#475569;">After media link</span>
            <select id="egs-med-mode">
              <option value="checkin" selected>Save &amp; Check-In</option>
              <option value="publish">Save &amp; Publish</option>
              <option value="save">Save Only (Checked Out)</option>
            </select>
          </label>
          <div id="egs-med-pub-note" style="display:none;font-size:11px;line-height:1.35;padding:5px 8px;border-radius:7px;font-weight:600;"></div>
        </div>

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
          <button id="egs-med-start" disabled class="egs-btn egs-btn-primary" style="opacity:0.45;" title="Link images, PDFs, DWGs, &amp; docs to Media Server">${SVG.apply}<span>Link Media</span></button>
          <button id="egs-med-link-articles" class="egs-btn egs-btn-sky" title="Resolve .htm links, Article IDs, &amp; authoring URLs to native eGainArticleLink (Save &amp; Check-In only — never auto-publishes)"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg><span>Link Articles</span></button>
        </div>
        <button id="egs-med-link-all" class="egs-btn egs-btn-emerald" style="width:100%;" title="Run Link Media first, then automatically run Link Articles (by Article ID) in one click">⚡ Link All (Media + Articles)</button>
        <div style="display:flex;gap:6px;">
          <button id="egs-med-reset" class="egs-btn egs-btn-soft" style="display:none;" title="Clear stopped progress">Reset</button>
          <button id="egs-med-pause" disabled class="egs-btn egs-btn-warn" style="flex:1;opacity:0.45;">Pause</button>
          <button id="egs-med-stop" disabled class="egs-btn egs-btn-danger" style="flex:1;opacity:0.45;">Stop</button>
        </div>

        <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:5px;text-align:center;">
          <div class="egs-card" style="padding:5px 4px;">
            <div id="egs-m-upd" style="font-weight:700;font-size:13px;color:#047857;">0</div>
            <div style="font-size:9.5px;color:#475569;">Updated</div>
          </div>
          <div class="egs-card" style="padding:5px 4px;">
            <div id="egs-m-lnk" style="font-weight:700;font-size:13px;color:#0369a1;">0</div>
            <div style="font-size:9.5px;color:#475569;">Linked</div>
          </div>
          <div class="egs-card" style="padding:5px 4px;">
            <div id="egs-m-miss" style="font-weight:700;font-size:13px;color:#b45309;">0</div>
            <div style="font-size:9.5px;color:#475569;">Missing</div>
          </div>
          <div class="egs-card" style="padding:5px 4px;">
            <div id="egs-m-err" style="font-weight:700;font-size:13px;color:#be123c;">0</div>
            <div style="font-size:9.5px;color:#475569;">Errors</div>
          </div>
        </div>

        <div id="egs-med-status" style="font-size:11.5px;color:#334155;line-height:1.4;">Type a Media Server folder name above, select your target eGain folder, and click Link Media to eGain.</div>
        <div id="egs-med-log" style="max-height:165px;overflow-y:auto;border:1px solid #cbd5e1;border-radius:10px;padding:7px;background:#f8fafc;font-size:11px;display:flex;flex-direction:column;gap:4px;">
          <div style="color:#64748b;text-align:center;padding:10px;">Media linking log will appear here.</div>
        </div>
        <button id="egs-med-export-log" class="egs-btn egs-btn-soft" style="display:none;padding:6px 10px;font-size:11.5px;">${SVG.download}<span>Download Linker Log (.csv)</span></button>
        <button id="egs-med-export-backup" class="egs-btn egs-btn-soft" style="display:none;padding:6px 10px;font-size:11.5px;">${SVG.download}<span>Download Pre-Change Backup (.json)</span></button>
      </div>
    </div>
  `;

  document.body.appendChild(panel);

  const ui = {
    header: panel.querySelector('#egs-header'),
    liveDot: panel.querySelector('#egs-live-dot'),
    elapsed: panel.querySelector('#egs-elapsed'),
    toast: panel.querySelector('#egs-toast'),
    body: panel.querySelector('#egs-body'),
    selected: panel.querySelector('#egs-selected'),
    jumpBtn: panel.querySelector('#egs-jump-btn'),
    jumpBar: panel.querySelector('#egs-jump-bar'),
    jumpInput: panel.querySelector('#egs-jump-input'),
    jumpGo: panel.querySelector('#egs-jump-go'),
    optBody: panel.querySelector('#egs-opt-body'),
    optHtmlInCsv: panel.querySelector('#egs-opt-html'),
    optEmptyFolders: panel.querySelector('#egs-opt-empty-folders'),
    btnStart: panel.querySelector('#egs-start'),
    btnReset: panel.querySelector('#egs-reset'),
    btnPause: panel.querySelector('#egs-pause'),
    btnStop: panel.querySelector('#egs-stop'),
    btnKeepAlive: panel.querySelector('#egs-keepalive'),
    btnPreview: panel.querySelector('#egs-preview'),
    btnRefresh: panel.querySelector('#egs-refresh'),
    btnClose: panel.querySelector('#egs-close'),
    bar: panel.querySelector('#egs-bar'),
    sFolders: panel.querySelector('#egs-s-folders'),
    sArticles: panel.querySelector('#egs-s-articles'),
    sLocked: panel.querySelector('#egs-s-locked'),
    sEmpty: panel.querySelector('#egs-s-empty'),
    status: panel.querySelector('#egs-status'),
    accuracy: panel.querySelector('#egs-accuracy'),
    exports: panel.querySelector('#egs-exports'),
    btnXlsx: panel.querySelector('#egs-exp-xlsx'),
    btnHtml: panel.querySelector('#egs-exp-html'),
    btnHtmlDl: panel.querySelector('#egs-exp-html-dl'),
    btnHtmlMenu: panel.querySelector('#egs-exp-html-menu'),
    btnHtmlDlFull: panel.querySelector('#egs-exp-html-dl-full'),
    btnHtmlDlNoFix: panel.querySelector('#egs-exp-html-dl-nofix'),
    btnRevAutoFix: panel.querySelector('#egs-rev-autofix'),
    btnRevAutoFixBak: panel.querySelector('#egs-rev-autofix-bak'),
    revMedWrap: panel.querySelector('#egs-rev-med-wrap'),
    revMedFolder: panel.querySelector('#egs-rev-med-folder'),
    scanScopeAll: panel.querySelector('#egs-scan-scope-all'),
    scanScopeArticle: panel.querySelector('#egs-scan-scope-article'),
    scanScopePick: panel.querySelector('#egs-scan-scope-pick'),
    scanPicker: panel.querySelector('#egs-scan-picker'),
    scanPickQ: panel.querySelector('#egs-scan-pick-q'),
    scanPickAll: panel.querySelector('#egs-scan-pick-all'),
    scanPickNone: panel.querySelector('#egs-scan-pick-none'),
    scanPickReload: panel.querySelector('#egs-scan-pick-reload'),
    scanPickList: panel.querySelector('#egs-scan-pick-list'),
    scanPickInfo: panel.querySelector('#egs-scan-pick-info'),
    scanPickCnt: panel.querySelector('#egs-scan-pick-cnt'),
    btnJson: panel.querySelector('#egs-exp-json'),
    btnMd: panel.querySelector('#egs-exp-md'),
    tabWrap: panel.querySelector('#egs-tab-wrap'),
    tabTrigger: panel.querySelector('#egs-tab-trigger'),
    tabLabel: panel.querySelector('#egs-tab-label'),
    tabMenu: panel.querySelector('#egs-tab-menu'),
    tabOptions: Array.from(panel.querySelectorAll('#egs-tab-list .egs-tab-opt')),
    tabPreviewTitle: panel.querySelector('#egs-tab-preview-title'),
    tabPreviewList: panel.querySelector('#egs-tab-preview-list'),
    tabTree: panel.querySelector('#egs-tab-tree'),

    paneOverview: panel.querySelector('#egs-pane-overview'),
    paneTree: panel.querySelector('#egs-pane-tree'),
    paneActions: panel.querySelector('#egs-pane-actions'),
    paneUpload: panel.querySelector('#egs-pane-upload'),
    paneImport: panel.querySelector('#egs-pane-import'),
    paneMedia: panel.querySelector('#egs-pane-media'),
    revTestMedia: panel.querySelector('#egs-rev-test-media'),
    rvClean: panel.querySelector('#egs-rv-clean'),
    rvIssues: panel.querySelector('#egs-rv-issues'),
    rvLinks: panel.querySelector('#egs-rv-links'),
    revLog: panel.querySelector('#egs-rev-log'),
    revExportZip: panel.querySelector('#egs-rev-export-zip'),
    treeList: panel.querySelector('#egs-tree-list'),
    treeCount: panel.querySelector('#egs-tree-count'),
    treeLegend: panel.querySelector('#egs-tree-legend'),
    treeJump: panel.querySelector('#egs-tr-jump'),
    treeFilterAll: panel.querySelector('#egs-tr-f-all'),
    treeFilterErr: panel.querySelector('#egs-tr-f-err'),
    treeToggleAll: panel.querySelector('#egs-tr-toggle-all'),
    treeSearchBtn: panel.querySelector('#egs-tr-search-btn'),
    treeSearchWrap: panel.querySelector('#egs-tr-search-wrap'),
    treeSearchInput: panel.querySelector('#egs-tr-search'),
    treeSearchClear: panel.querySelector('#egs-tr-search-clear'),
    revCardIssues: panel.querySelector('#egs-card-rv-issues'),
    revCardLinks: panel.querySelector('#egs-card-rv-links'),
    revPillClean: panel.querySelector('#egs-pill-rv-clean'),
    actSubfolders: panel.querySelector('#egs-act-subfolders'),
    actCheckIn: panel.querySelector('#egs-act-checkin'),
    actPublish: panel.querySelector('#egs-act-publish'),
    actLinkArticles: panel.querySelector('#egs-act-link-articles'),
    actExportBackup: panel.querySelector('#egs-act-export-backup'),
    actPubNote: panel.querySelector('#egs-act-pub-note'),
    actResume: panel.querySelector('#egs-act-resume'),
    actReset: panel.querySelector('#egs-act-reset'),
    actPause: panel.querySelector('#egs-act-pause'),
    actStop: panel.querySelector('#egs-act-stop'),
    aPub: panel.querySelector('#egs-a-pub'),
    aChk: panel.querySelector('#egs-a-chk'),
    aSkip: panel.querySelector('#egs-a-skip'),
    aErr: panel.querySelector('#egs-a-err'),
    actStatus: panel.querySelector('#egs-act-status'),
    actLog: panel.querySelector('#egs-act-log'),
    actExportLog: panel.querySelector('#egs-act-export-log'),
    upFile: panel.querySelector('#egs-up-file'),
    upPick: panel.querySelector('#egs-up-pick'),
    upFileInfo: panel.querySelector('#egs-up-file-info'),
    upSubfolders: panel.querySelector('#egs-up-subfolders'),
    upOnlyChanged: panel.querySelector('#egs-up-only-changed'),
    upUpdateTitle: panel.querySelector('#egs-up-update-title'),
    upMode: panel.querySelector('#egs-up-mode'),
    upPubNote: panel.querySelector('#egs-up-pub-note'),
    upApply: panel.querySelector('#egs-up-apply'),
    upReset: panel.querySelector('#egs-up-reset'),
    upPause: panel.querySelector('#egs-up-pause'),
    upStop: panel.querySelector('#egs-up-stop'),
    uUpd: panel.querySelector('#egs-u-upd'),
    uUnch: panel.querySelector('#egs-u-unch'),
    uMiss: panel.querySelector('#egs-u-miss'),
    uErr: panel.querySelector('#egs-u-err'),
    upStatus: panel.querySelector('#egs-up-status'),
    upLog: panel.querySelector('#egs-up-log'),
    upExportLog: panel.querySelector('#egs-up-export-log'),
    impDir: panel.querySelector('#egs-imp-dir'),
    impPick: panel.querySelector('#egs-imp-pick'),
    impZip: panel.querySelector('#egs-imp-zip'),
    impZipPick: panel.querySelector('#egs-imp-zip-pick'),
    impInfo: panel.querySelector('#egs-imp-info'),
    impMedDir: panel.querySelector('#egs-imp-med-dir'),
    impMedPick: panel.querySelector('#egs-imp-med-pick'),
    impMedClear: panel.querySelector('#egs-imp-med-clear'),
    impMedInfo: panel.querySelector('#egs-imp-med-info'),
    impTplBox: panel.querySelector('#egs-imp-tpl-box'),
    impTplText: panel.querySelector('#egs-imp-tpl-text'),
    impContinue: panel.querySelector('#egs-imp-continue'),
    impIncludeRoot: panel.querySelector('#egs-imp-include-root'),
    impSkipExisting: panel.querySelector('#egs-imp-skip-existing'),
    impAutoArticles: panel.querySelector('#egs-imp-auto-articles'),
    impExportBackup: panel.querySelector('#egs-imp-export-backup'),
    impAutoCtype: panel.querySelector('#egs-imp-auto-ctype'),
    impAutoMedia: panel.querySelector('#egs-imp-auto-media'),
    impAutoMediaLbl: panel.querySelector('#egs-imp-auto-media-lbl'),
    impMode: panel.querySelector('#egs-imp-mode'),
    impPubNote: panel.querySelector('#egs-imp-pub-note'),
    impStart: panel.querySelector('#egs-imp-start'),
    impReset: panel.querySelector('#egs-imp-reset'),
    impPause: panel.querySelector('#egs-imp-pause'),
    impStop: panel.querySelector('#egs-imp-stop'),
    iFold: panel.querySelector('#egs-i-fold'),
    iCreated: panel.querySelector('#egs-i-created'),
    iSkip: panel.querySelector('#egs-i-skip'),
    iErr: panel.querySelector('#egs-i-err'),
    impStatus: panel.querySelector('#egs-imp-status'),
    impLog: panel.querySelector('#egs-imp-log'),
    impExportLog: panel.querySelector('#egs-imp-export-log'),
    medConnBadge: panel.querySelector('#egs-med-conn-badge'),
    medConnActions: panel.querySelector('#egs-med-conn-actions'),
    medScopeFolder: panel.querySelector('#egs-med-scope-folder'),
    medScopeArticle: panel.querySelector('#egs-med-scope-article'),
    medLinkArticles: panel.querySelector('#egs-med-link-articles'),
    medLinkAll: panel.querySelector('#egs-med-link-all'),
    medExportBackup: panel.querySelector('#egs-med-export-backup'),
    medOpen: panel.querySelector('#egs-med-open'),
    medPaste: panel.querySelector('#egs-med-paste'),
    medPasteBox: panel.querySelector('#egs-med-paste-box'),
    medPasteTa: panel.querySelector('#egs-med-paste-ta'),
    medPasteApply: panel.querySelector('#egs-med-paste-apply'),
    medFolder: panel.querySelector('#egs-med-folder'),
    medChoices: panel.querySelector('#egs-med-choices'),
    medInfo: panel.querySelector('#egs-med-info'),
    medSubfolders: panel.querySelector('#egs-med-subfolders'),
    medImgs: panel.querySelector('#egs-med-imgs'),
    medFiles: panel.querySelector('#egs-med-files'),
    medSkipLinked: panel.querySelector('#egs-med-skip-linked'),
    medMode: panel.querySelector('#egs-med-mode'),
    medPubNote: panel.querySelector('#egs-med-pub-note'),
    medStart: panel.querySelector('#egs-med-start'),
    medReset: panel.querySelector('#egs-med-reset'),
    medPause: panel.querySelector('#egs-med-pause'),
    medStop: panel.querySelector('#egs-med-stop'),
    mUpd: panel.querySelector('#egs-m-upd'),
    mLnk: panel.querySelector('#egs-m-lnk'),
    mMiss: panel.querySelector('#egs-m-miss'),
    mErr: panel.querySelector('#egs-m-err'),
    medStatus: panel.querySelector('#egs-med-status'),
    medLog: panel.querySelector('#egs-med-log'),
    medExportLog: panel.querySelector('#egs-med-export-log'),
  };

  function attachSmartLogScroll(logEl) {
    if (!logEl || !logEl.parentNode || logEl.__smartLogReady) return;
    logEl.__smartLogReady = true;
    const wrap = document.createElement('div');
    wrap.style.cssText = 'position:relative;';
    logEl.parentNode.insertBefore(wrap, logEl);
    wrap.appendChild(logEl);
    const jumpBtn = document.createElement('button');
    jumpBtn.type = 'button';
    jumpBtn.title = 'Jump to latest log';
    jumpBtn.style.cssText = 'display:none;position:absolute;right:12px;bottom:8px;width:26px;height:26px;align-items:center;justify-content:center;background:#2563eb;color:#ffffff;border:none;border-radius:999px;cursor:pointer;box-shadow:0 4px 12px rgba(37,99,235,0.38);padding:0;z-index:5;';
    jumpBtn.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><polyline points="19 12 12 19 5 12"/></svg>';
    wrap.appendChild(jumpBtn);

    let pinned = true;
    const isNearBottom = () => (logEl.scrollHeight - logEl.scrollTop - logEl.clientHeight) <= 28;
    const syncJump = () => {
      const scrollable = logEl.scrollHeight > logEl.clientHeight + 24;
      jumpBtn.style.display = (scrollable && !pinned) ? 'inline-flex' : 'none';
    };
    logEl.addEventListener('scroll', () => {
      pinned = isNearBottom();
      syncJump();
    }, { passive: true });
    jumpBtn.addEventListener('click', () => {
      pinned = true;
      logEl.scrollTo({ top: logEl.scrollHeight, behavior: 'smooth' });
      syncJump();
    });
    logEl.__smartScrollAfterAppend = () => {
      if (pinned) logEl.scrollTop = logEl.scrollHeight;
      syncJump();
    };
  }
  [ui.revLog, ui.impLog, ui.medLog, ui.actLog, ui.upLog].forEach(attachSmartLogScroll);

  let quickToastTimer = null;
  function flashQuickToast(msg, tone = 'info', ms = 2600) {
    if (!ui.toast) return;
    const styles = {
      ok: 'background:#dcfce7;color:#047857;border-bottom:1px solid #86efac;',
      warn: 'background:#fef3c7;color:#b45309;border-bottom:1px solid #fcd34d;',
      error: 'background:#ffe4e6;color:#be123c;border-bottom:1px solid #fda4af;',
      info: 'background:#e0f2fe;color:#0369a1;border-bottom:1px solid #7dd3fc;',
    };
    ui.toast.style.cssText = `display:block;padding:6px 12px;font-size:11px;font-weight:700;text-align:center;flex-shrink:0;${styles[tone] || styles.info}`;
    ui.toast.textContent = msg;
    clearTimeout(quickToastTimer);
    if (ms > 0) quickToastTimer = setTimeout(() => { ui.toast.style.display = 'none'; }, ms);
  }

  function extractArticleIdFromLogText(text) {
    const s = String(text || '');
    const altMatch = s.match(/\b([A-Za-z][A-Za-z0-9]{1,7}-\d{4,})\b/);
    if (altMatch) return altMatch[1];
    const numMatch = s.match(/\b(\d{12,})\b/);
    if (numMatch) return numMatch[1];
    return '';
  }

  async function jumpToArticleById(rawId, newTab = false) {
    const q = cleanText(rawId || '');
    if (!q) return;
    flashQuickToast(`Opening ${q}...`, 'info', 4000);
    const kbBaseMatch = window.location.pathname.match(/^(\/system\/web\/apps\/kb\/work\/[^/]+)/i);
    const kbBase = kbBaseMatch ? kbBaseMatch[1] : '/system/web/apps/kb/work/Service';

    const findRowInPane2 = (wantAlt, wantNum) => {
      try {
        const rows = getArticleRows();
        const altLow = cleanText(wantAlt || '').toLowerCase();
        return rows.find((tr) => {
          const m = parseArticleRowMetadata(tr);
          if (altLow && m.articleId && m.articleId.toLowerCase() === altLow) return true;
          if (wantNum && (tr.innerHTML || '').includes(wantNum)) return true;
          return false;
        }) || null;
      } catch (_) { return null; }
    };

    const clickArticleRow = (tr) => {
      if (!tr) return false;
      tr.scrollIntoView({ block: 'nearest' });
      const target = tr.querySelector('.common-ellipses, [role="gridcell"], td') || tr;
      target.click();
      return true;
    };

    const navigateTo = async (url, label) => {
      if (newTab) {
        window.open(url, '_blank', 'noopener');
        flashQuickToast(`Opened ${label} in new tab`, 'ok', 2200);
        return;
      }
      const mParts = String(url || '').match(/^(https?:\/\/[^/]+\/system\/web\/apps\/kb\/work\/[^/]+\/folder\/\d+)\/article\/(\d+)/i);
      const folderUrl = mParts ? mParts[1] : '';
      const wantNum = mParts ? mParts[2] : ((String(url || '').match(/\/article\/(\d+)/i) || [])[1] || '');
      const wantAlt = cleanText(label || '');

      // 1. If the target article card is already visible in Pane 2, click it directly!
      const existingRow = findRowInPane2(wantAlt, wantNum);
      if (existingRow) {
        clickArticleRow(existingRow);
        flashQuickToast(`Jumped to ${label}`, 'ok', 2000);
        return;
      }

      // 2. Otherwise open the folder URL first so Pane 2 loads the full list (no "Click to View" collapse),
      //    then click the target article card in Pane 2 so Pane 1, Pane 2, and Pane 3 all stay in sync.
      if (folderUrl) {
        window.history.pushState({}, '', folderUrl);
        window.dispatchEvent(new PopStateEvent('popstate'));
        const row = await waitFor(() => findRowInPane2(wantAlt, wantNum), 2600, 150);
        if (row) {
          clickArticleRow(row);
          flashQuickToast(`Jumped to ${label}`, 'ok', 2000);
          return;
        }
      }

      // 3. Fallback (e.g. article on page 2+): jump directly to full article URL
      window.history.pushState({}, '', url);
      window.dispatchEvent(new PopStateEvent('popstate'));
      flashQuickToast(`Jumped to ${label}`, 'ok', 2000);
    };

    // 1. Check in-memory scanned articles first
    const qLow = q.toLowerCase();
    const cached = (state.articles || []).find((a) =>
      a && a.recordType === 'Article' && (
        String(a.articleId || '').toLowerCase() === qLow ||
        String(a.numericId || '') === q
      ) && a.articleUrl && /\/article\/\d+/.test(a.articleUrl)
    );
    if (cached) {
      navigateTo(cached.articleUrl, cached.articleId || q);
      return;
    }

    // 2. Derive numeric ID (directly or from tenant prefix + altId numeric suffix)
    let candNumericId = /^\d{8,}$/.test(q) ? q : '';
    if (!candNumericId) {
      const mNum = q.match(/-(\d{4,})$/);
      if (mNum) {
        const suffix = mNum[1];
        const sampleNum =
          parseArticleIdFromUrl() ||
          parseFolderIdFromUrl() ||
          ((state.folders || []).find((f) => f && /^\d{10,}$/.test(String(f.folderId || ''))) || {}).folderId ||
          '';
        if (sampleNum && sampleNum.length > suffix.length) {
          candNumericId = sampleNum.slice(0, sampleNum.length - suffix.length) + suffix;
        }
      }
    }

    if (!candNumericId) {
      flashQuickToast(`Could not resolve "${q}" — click any folder or article in eGain first.`, 'warn', 3500);
      return;
    }

    try {
      const data = await egainApiGet(`/system/ws/v20/internal/kb/article/${encodeURIComponent(candNumericId)}/latest?$attribute=all&$lang=en-us&expandMacros=no`);
      const art = (data && data.article && data.article[0]) || data;
      const verifiedId = String((art && art.id) || candNumericId);
      const altId = art ? extractAltIdFromApiArticle(art) : q;
      if (!/^\d{8,}$/.test(q) && altId && altId.toLowerCase() !== qLow) {
        flashQuickToast(`ID mismatch: expected ${q}, found ${altId}.`, 'warn', 3500);
        return;
      }
      const fId =
        (art && art.folder && art.folder.id) ||
        (art && art.parentFolder && art.parentFolder.id) ||
        (art && art.folderId) ||
        parseFolderIdFromUrl() ||
        '';
      const targetUrl = fId
        ? `${window.location.origin}${kbBase}/folder/${fId}/article/${verifiedId}`
        : `${window.location.origin}${kbBase}/article/${verifiedId}`;
      navigateTo(targetUrl, altId || verifiedId);
    } catch (_) {
      flashQuickToast(`Article "${q}" not found or inaccessible.`, 'error', 3500);
    }
  }

  function enhanceLogRowWithArticleJump(row, text) {
    if (!row) return;
    const foundId = extractArticleIdFromLogText(text);
    if (!foundId) return;
    row.classList.add('egs-log-jump');
    row.title = `Click to open ${foundId} in eGain (Ctrl+Click for new tab)`;
    row.addEventListener('click', (ev) => {
      if (window.getSelection && String(window.getSelection()).trim()) return;
      jumpToArticleById(foundId, ev.ctrlKey || ev.metaKey);
    });
  }

  if (ui.jumpBtn && ui.jumpBar && ui.jumpInput && ui.jumpGo) {
    ui.jumpBtn.addEventListener('click', () => {
      const open = ui.jumpBar.style.display !== 'flex';
      ui.jumpBar.style.display = open ? 'flex' : 'none';
      ui.jumpBtn.classList.toggle('is-on', open);
      if (open) { ui.jumpInput.focus(); ui.jumpInput.select(); }
    });
    const runJump = (ev) => {
      const val = cleanText(ui.jumpInput.value);
      if (!val) return;
      jumpToArticleById(val, Boolean(ev && (ev.ctrlKey || ev.metaKey)));
    };
    ui.jumpGo.addEventListener('click', runJump);
    ui.jumpInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); runJump(e); }
      else if (e.key === 'Escape') { ui.jumpBar.style.display = 'none'; ui.jumpBtn.classList.remove('is-on'); }
    });
  }

  let currentTab = 'import';
  let lastToolTab = 'import';
  let activeRunTab = '';
  let activeRunSegmentStart = 0;
  const tabElapsedMs = { import: 0, media: 0, actions: 0, upload: 0, overview: 0 };
  const tabProgress = { import: 0, media: 0, actions: 0, upload: 0, overview: 0 };

  function startRunTimer(tab, resume = false) {
    if (!resume) tabElapsedMs[tab] = 0;
    activeRunSegmentStart = Date.now();
    acquireRunKeepAlive();
    updateHeaderProgress();
  }

  function pauseRunTimer(tab) {
    if (activeRunSegmentStart && tab) {
      tabElapsedMs[tab] = (tabElapsedMs[tab] || 0) + Math.max(0, Date.now() - activeRunSegmentStart);
    }
    activeRunSegmentStart = 0;
    releaseRunKeepAlive();
  }

  function getRunElapsedMs(tab) {
    const base = (tab && tabElapsedMs[tab]) || 0;
    const live = (tab && activeRunTab === tab && activeRunSegmentStart) ? Math.max(0, Date.now() - activeRunSegmentStart) : 0;
    return base + live;
  }

  function setRunPaused(paused) {
    const next = !!paused;
    if (next === state.paused) return;
    state.paused = next;
    if (state.paused) {
      pauseRunTimer(activeRunTab);
    } else if (state.running && activeRunTab && !activeRunSegmentStart) {
      activeRunSegmentStart = Date.now();
    }
    updateHeaderProgress();
  }

  function syncBarStyle(pct) {
    if (!ui.bar) return;
    ui.bar.style.width = `${pct}%`;
    const isDone = pct >= 100;
    const isLive = state.running && !state.paused && pct > 0 && pct < 100;
    ui.bar.classList.toggle('egs-bar-done', isDone);
    ui.bar.classList.toggle('egs-bar-run', isLive);
  }

  function setTabProgress(tab, pct) {
    const clamped = Math.max(0, Math.min(100, Math.round(pct || 0)));
    tabProgress[tab] = clamped;
    if (currentTab === tab || (currentTab === 'tree' && activeRunTab === tab)) {
      syncBarStyle(clamped);
    }
  }

  const TOOL_TABS = [
    {
      key: 'import',
      label: 'Import Flow',
      bullets: [
        'Creates folders & articles from local .htm folders or .zip',
        'Captures Custom Attributes once on Article #1 (auto-continues on Done)',
        'Optionally uploads & auto-links Media Server files in one go',
      ],
    },
    {
      key: 'media',
      label: 'Media & Article Linker',
      bullets: [
        'Links images, PDFs, DWGs, & docs to Media Server (respects existing classes)',
        'Links relative .htm, bare Article IDs, & authoring URLs to native eGainArticleLink',
        'Supports whole Folder or This Article only scope',
      ],
    },
    {
      key: 'actions',
      label: 'Bulk Actions',
      bullets: [
        'Runs Check-In All or Publish All across all subfolders',
        'Skips already-DRAFT or already-Published articles via REST API',
        'Permanently blocks Publish inside Zzz Archive',
      ],
    },
    {
      key: 'upload',
      label: 'Excel Update',
      bullets: [
        'Applies edited .xlsx Body HTML & Titles back to eGain',
        'Skips unchanged articles via REST API before opening the editor',
        'Auto-handles modified-form prompts & exports a CSV audit log',
      ],
    },
    {
      key: 'overview',
      label: 'Scan & Review',
      bullets: [
        '100% REST API scan for exact folder & article counts in seconds',
        'Peer-reviews HTML, style guide, live Media Server & cross-article links',
        'Exports Excel (.xlsx), HTML Report, JSON, Markdown & Review .zip',
      ],
    },
  ];
  const TOOL_TAB_MAP = new Map(TOOL_TABS.map((t) => [t.key, t]));
  let tabMenuOpen = false;
  let tabHoveredKey = 'import';

  function renderTabPreview(key) {
    const info = TOOL_TAB_MAP.get(key) || TOOL_TABS[0];
    tabHoveredKey = info.key;
    if (ui.tabPreviewTitle) ui.tabPreviewTitle.textContent = info.label;
    if (ui.tabPreviewList) {
      ui.tabPreviewList.innerHTML = info.bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join('');
    }
    for (const opt of ui.tabOptions || []) {
      opt.classList.toggle('is-hovered', opt.dataset.tab === info.key);
    }
  }

  function setTabMenuOpen(open) {
    tabMenuOpen = !!open;
    if (ui.tabMenu) ui.tabMenu.classList.toggle('open', tabMenuOpen);
    if (ui.tabTrigger) ui.tabTrigger.setAttribute('aria-expanded', tabMenuOpen ? 'true' : 'false');
    if (tabMenuOpen) renderTabPreview(lastToolTab || 'import');
  }

  function renderTabRunIndicators() {
    const activeInfo = TOOL_TAB_MAP.get(lastToolTab) || TOOL_TABS[0];
    if (ui.tabLabel) {
      ui.tabLabel.textContent = activeRunTab === activeInfo.key ? `● ${activeInfo.label}` : activeInfo.label;
    }
    for (const opt of ui.tabOptions || []) {
      const key = opt.dataset.tab;
      const info = TOOL_TAB_MAP.get(key);
      const lbl = opt.querySelector('.egs-tab-opt-label');
      if (lbl && info) lbl.textContent = activeRunTab === key ? `● ${info.label}` : info.label;
    }
  }

  const PANEL_POS_STORAGE_KEY = 'epilot_panel_pos_v1';
  const PANEL_WIDTH_STORAGE_KEY = 'epilot_panel_width_v1';
  const origDocTitle = window.__epilotOrigTitle || (window.__epilotOrigTitle = document.title || 'eGain Knowledge');
  let prevRunningForTitle = false;
  let titleDoneShown = false;

  function playDoneChime() {
    try {
      if (localStorage.getItem('epilot_mute_v1') === '1') return;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      const now = ctx.currentTime;
      const playTone = (freq, start, dur) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(0.06, start + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + dur + 0.02);
      };
      playTone(880, now, 0.16);
      playTone(1174.66, now + 0.11, 0.24);
      setTimeout(() => { try { ctx.close(); } catch (_) {} }, 600);
    } catch (_) {}
  }

  // Restore saved panel width & enable smooth left-edge drag-to-resize (380px - 560px)
  try {
    const savedW = parseInt(localStorage.getItem(PANEL_WIDTH_STORAGE_KEY) || '', 10);
    if (savedW >= 380 && savedW <= 560) panel.style.width = `${savedW}px`;
  } catch (_) {}
  const resizeWHandle = panel.querySelector('#egs-resize-w');
  if (resizeWHandle) {
    let resizing = null;
    resizeWHandle.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const r = panel.getBoundingClientRect();
      resizing = { startX: e.clientX, startW: r.width, startLeft: r.left, hasLeft: Boolean(panel.style.left && panel.style.left !== 'auto') };
      resizeWHandle.classList.add('is-resizing');
    });
    window.addEventListener('mousemove', (e) => {
      if (!resizing) return;
      const dx = resizing.startX - e.clientX;
      const nextW = Math.max(380, Math.min(560, Math.min(window.innerWidth - 32, Math.round(resizing.startW + dx))));
      const appliedDx = nextW - resizing.startW;
      panel.style.width = `${nextW}px`;
      if (resizing.hasLeft) {
        const nextLeft = Math.max(8, Math.round(resizing.startLeft - appliedDx));
        panel.style.left = `${nextLeft}px`;
      }
    });
    window.addEventListener('mouseup', () => {
      if (!resizing) return;
      resizeWHandle.classList.remove('is-resizing');
      try { localStorage.setItem(PANEL_WIDTH_STORAGE_KEY, String(Math.round(panel.getBoundingClientRect().width))); } catch (_) {}
      resizing = null;
    });
  }

  // Click-to-copy on any error/warning log row + Esc closes Tool Selector dropdown
  for (const logEl of [ui.impLog, ui.actLog, ui.upLog, ui.medLog, ui.revLog]) {
    if (!logEl) continue;
    logEl.addEventListener('click', async (e) => {
      const row = e.target.closest('div');
      if (!row || row === logEl || !logEl.contains(row)) return;
      const txt = cleanText(row.textContent);
      if (!txt || (!txt.includes('⚠️') && !txt.includes('❌') && !/error|failed/i.test(txt))) return;
      try {
        await navigator.clipboard.writeText(txt);
        showPanelToast('📋 Copied error to clipboard!', 'ok');
      } catch (_) {}
    });
  }
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && ui.tabSelectMenu && ui.tabSelectMenu.style.display !== 'none') {
      ui.tabSelectMenu.style.display = 'none';
    }
  });

  function updateHeaderProgress() {
    if (ui.liveDot) {
      ui.liveDot.style.display = state.running ? 'inline-block' : 'none';
      if (state.running && state.paused) {
        ui.liveDot.style.background = '#fbbf24';
        ui.liveDot.style.boxShadow = '0 0 8px #fbbf24';
        ui.liveDot.style.animation = 'none';
        ui.liveDot.title = 'Paused';
      } else {
        ui.liveDot.style.background = '#4ade80';
        ui.liveDot.style.boxShadow = '0 0 8px #4ade80';
        ui.liveDot.style.animation = '';
        ui.liveDot.title = 'Running';
      }
    }
    if (!state.running) {
      if (ui.elapsed) ui.elapsed.style.display = 'none';
      const curKey = currentTab === 'tree' ? (activeRunTab || lastToolTab || 'overview') : currentTab;
      syncBarStyle(tabProgress[curKey] || 0);
      if (prevRunningForTitle) {
        prevRunningForTitle = false;
        playDoneChime();
        if (document.hidden) {
          titleDoneShown = true;
          document.title = '✅ Done · ePilot';
        } else {
          titleDoneShown = false;
          document.title = origDocTitle;
        }
      }
      return;
    }
    prevRunningForTitle = true;
    titleDoneShown = false;
    const sec = Math.max(0, Math.floor(getRunElapsedMs(activeRunTab) / 1000));
    const mm = String(Math.floor(sec / 60)).padStart(2, '0');
    const ss = String(sec % 60).padStart(2, '0');
    const minimized = ui.body.style.display === 'none';
    const foldTxt = state.stats.foldersTotal > 0 ? `${state.stats.foldersDone}/${state.stats.foldersTotal} · ` : '';
    const pausePrefix = state.paused ? '⏸ ' : '';
    const curPct = tabProgress[activeRunTab] || 0;
    if (ui.elapsed) {
      ui.elapsed.style.display = 'inline';
      ui.elapsed.textContent = minimized ? `${pausePrefix}${foldTxt}${mm}:${ss}` : `${pausePrefix}${mm}:${ss}`;
    }
    if (currentTab === activeRunTab || currentTab === 'tree') syncBarStyle(curPct);
    document.title = `${state.paused ? '⏸' : '●'} ${foldTxt}${mm}:${ss} · ePilot`;
  }

  const LAST_TAB_STORAGE_KEY = 'epilot_last_tab_v1';
  function switchTab(name) {
    currentTab = name;
    if (name !== 'tree') {
      lastToolTab = name;
      try { localStorage.setItem(LAST_TAB_STORAGE_KEY, name); } catch (_) {}
    }
    const panes = [
      ['import', ui.paneImport],
      ['media', ui.paneMedia],
      ['actions', ui.paneActions],
      ['upload', ui.paneUpload],
      ['overview', ui.paneOverview],
      ['tree', ui.paneTree],
    ];
    for (const [key, pane] of panes) {
      if (pane) pane.style.display = key === name ? 'flex' : 'none';
    }
    const isTree = name === 'tree';
    if (ui.tabTrigger) {
      ui.tabTrigger.style.borderColor = isTree ? '#cbd5e1' : '#2563eb';
      ui.tabTrigger.style.background = isTree ? '#f8fafc' : '#eff6ff';
      ui.tabTrigger.style.color = isTree ? '#475569' : '#0f172a';
    }
    for (const opt of ui.tabOptions || []) {
      const active = !isTree && opt.dataset.tab === lastToolTab;
      opt.classList.toggle('is-active', active);
      opt.setAttribute('aria-selected', active ? 'true' : 'false');
    }
    renderTabRunIndicators();
    if (ui.tabTree) {
      ui.tabTree.style.background = isTree ? '#2563eb' : '#f8fafc';
      ui.tabTree.style.borderColor = isTree ? '#2563eb' : '#cbd5e1';
      ui.tabTree.style.color = isTree ? '#ffffff' : '#334155';
    }
    const barKey = isTree ? (activeRunTab || lastToolTab || 'overview') : name;
    syncBarStyle(tabProgress[barKey] || 0);
    if (isTree) renderLiveTree(true);
    if (name === 'media' && typeof updateMediaButtons === 'function') updateMediaButtons();
  }

  // ---------- Bulk Actions (Check-In / Publish) ----------
  function isElVisible(el) {
    if (!el || panel.contains(el) || el.disabled) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  function findVisibleButton(label, root = document) {
    if (label === 'Edit' && root === document) {
      const byTestId = document.querySelector('[data-testid="button-article-content-edit"]');
      if (isElVisible(byTestId)) return byTestId;
    }
    const want = label.toLowerCase();
    const els = Array.from(root.querySelectorAll('button, [role="button"]'));
    for (const el of els) {
      if (!isElVisible(el)) continue;
      const txt = cleanText(el.textContent).toLowerCase();
      const title = cleanText(el.getAttribute('title')).toLowerCase();
      const aria = cleanText(el.getAttribute('aria-label')).toLowerCase();
      if (txt === want || title === want || aria === want) return el;
    }
    return null;
  }

  function setReactInputValue(el, value) {
    const tracker = el._valueTracker;
    const prev = el.value;
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (setter) setter.call(el, value);
    else el.value = value;
    if (tracker) tracker.setValue(prev === value ? '' : prev);
    try {
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: String(value) }));
    } catch (_) {
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  let toastTimer = null;
  function showPanelToast(msg, tone = 'ok') {
    if (!ui.toast) return;
    if (toastTimer) clearTimeout(toastTimer);
    ui.toast.textContent = msg;
    const styles = tone === 'warn'
      ? 'background:rgba(245,158,11,0.18);color:#b45309;border-bottom:1px solid rgba(251,191,36,0.35);'
      : tone === 'error'
      ? 'background:rgba(244,63,94,0.18);color:#be123c;border-bottom:1px solid rgba(251,113,133,0.35);'
      : 'background:rgba(16,185,129,0.18);color:#047857;border-bottom:1px solid rgba(52,211,153,0.35);';
    ui.toast.style.cssText = `display:block;padding:6px 12px;font-size:11.5px;font-weight:600;text-align:center;flex-shrink:0;${styles}`;
    toastTimer = setTimeout(() => { ui.toast.style.display = 'none'; }, 3500);
  }

  if (window.__epilotJustUpdatedFrom) {
    const prevV = window.__epilotJustUpdatedFrom;
    delete window.__epilotJustUpdatedFrom;
    showPanelToast(prevV === VERSION ? `✅ Reloaded ePilot v${VERSION}` : `✅ Updated ePilot v${prevV} → v${VERSION}!`, 'ok');
  }

  function exportCsvLog(entries, prefix) {
    if (!entries || !entries.length) return;
    const escCsv = (v) => {
      const s = String(v ?? '');
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = ['Timestamp,Status,Message'];
    for (const e of entries) {
      lines.push([e.time, e.status, e.text].map(escCsv).join(','));
    }
    triggerDownload('\uFEFF' + lines.join('\r\n'), `${prefix}_${timestampSlug()}.csv`, 'text/csv;charset=utf-8;');
  }

  function addActionLog(icon, text, color = '#334155') {
    const darkMap = { '#0369a1': '#0369a1', '#047857': '#047857', '#b91c1c': '#be123c', '#6b7280': '#475569', '#374151': '#334155' };
    const row = document.createElement('div');
    row.style.cssText = `display:flex;gap:6px;align-items:flex-start;color:${darkMap[color] || color};line-height:1.35;word-break:break-word;`;
    row.innerHTML = `<span style="display:inline-flex;margin-top:1px;flex-shrink:0;">${logIconHtml(icon)}</span><span>${escapeHtml(text)}</span>`;
    enhanceLogRowWithArticleJump(row, text);
    ui.actLog.appendChild(row);
    if (ui.actLog.__smartScrollAfterAppend) ui.actLog.__smartScrollAfterAppend(); else ui.actLog.scrollTop = ui.actLog.scrollHeight;
    actionState.logEntries.push({ time: new Date().toISOString(), status: icon, text });
  }

  const actionState = {
    stoppedMidRun: false,
    mode: '',
    startedAt: 0,
    folders: [],
    resumeIndex: 0,
    doneKeys: new Set(),
    logEntries: [],
    counts: { checkedIn: 0, published: 0, skipped: 0, errors: 0 },
  };

  function setActionStatus(msg, tone = 'info') {
    ui.actStatus.textContent = msg;
    if (tone === 'done') {
      ui.actStatus.style.cssText = 'font-size:12px;font-weight:700;line-height:1.4;padding:8px 10px;border-radius:9px;background:#ecfdf5;border:1px solid #34d399;color:#047857;';
    } else if (tone === 'warn') {
      ui.actStatus.style.cssText = 'font-size:12px;font-weight:700;line-height:1.4;padding:8px 10px;border-radius:9px;background:#fffbeb;border:1px solid #f59e0b;color:#b45309;';
    } else if (tone === 'error') {
      ui.actStatus.style.cssText = 'font-size:12px;font-weight:700;line-height:1.4;padding:8px 10px;border-radius:9px;background:#fff1f2;border:1px solid #fb7185;color:#be123c;';
    } else {
      ui.actStatus.style.cssText = 'font-size:11.5px;font-weight:400;line-height:1.4;padding:0;border:none;background:transparent;color:#334155;';
    }
  }

  function updateActionStatsUI() {
    const c = actionState.counts;
    if (ui.aPub) ui.aPub.textContent = String(c.published);
    if (ui.aChk) ui.aChk.textContent = String(c.checkedIn);
    if (ui.aSkip) ui.aSkip.textContent = String(c.skipped);
    if (ui.aErr) ui.aErr.textContent = String(c.errors);
  }

  function updateActionButtons() {
    const busy = state.running;
    const selTr = getSelectedFolderRow();
    const selPath = selTr ? (computeFolderPath(selTr) || getFolderInfo(selTr).name) : '';
    const inZzz = /\bZzz Archive\b/i.test(selPath);
    const canResume = !busy && actionState.stoppedMidRun && actionState.resumeIndex < actionState.folders.length;
    if (ui.liveDot) ui.liveDot.style.display = busy ? 'inline-block' : 'none';
    const runningActions = busy && activeRunTab === 'actions';
    const runningCheckIn = runningActions && actionState.mode === 'checkin';
    const runningPublish = runningActions && actionState.mode === 'publish';
    const runningLinkArts = runningActions && actionState.mode === 'link-articles';
    ui.actCheckIn.disabled = busy;
    ui.actCheckIn.style.opacity = runningCheckIn ? '0.92' : (busy ? '0.35' : '1');
    ui.actCheckIn.style.boxShadow = runningCheckIn ? '0 0 0 2.5px rgba(2,132,199,0.45)' : '';
    ui.actCheckIn.innerHTML = `${runningCheckIn && !state.paused ? SVG.spinWhite : SVG.checkin}<span>${runningCheckIn ? (state.paused ? 'Check-In (Paused)' : 'Checking-In...') : 'Check-In All'}</span>`;
    ui.actPublish.disabled = busy || inZzz;
    ui.actPublish.style.opacity = runningPublish ? '0.92' : ((busy || inZzz) ? '0.35' : '1');
    ui.actPublish.style.boxShadow = runningPublish ? '0 0 0 2.5px rgba(5,150,105,0.45)' : '';
    ui.actPublish.innerHTML = `${runningPublish && !state.paused ? SVG.spinWhite : SVG.publish}<span>${runningPublish ? (state.paused ? 'Publish (Paused)' : 'Publishing...') : 'Publish All'}</span>`;
    ui.actPublish.title = inZzz ? 'Publish All is permanently disabled inside Zzz Archive' : 'Publish all applicable articles';
    if (ui.actLinkArticles) {
      ui.actLinkArticles.disabled = busy;
      ui.actLinkArticles.style.opacity = runningLinkArts ? '0.92' : (busy ? '0.35' : '1');
      ui.actLinkArticles.style.boxShadow = runningLinkArts ? '0 0 0 2.5px rgba(37,99,235,0.45)' : '';
      ui.actLinkArticles.innerHTML = `${runningLinkArts && !state.paused ? SVG.spinWhite : '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>'}<span>${runningLinkArts ? (state.paused ? 'Link Articles (Paused)' : 'Linking Articles...') : 'Link Articles'}</span>`;
    }
    if (ui.actPubNote) ui.actPubNote.style.display = inZzz ? 'block' : 'none';
    ui.actResume.style.display = canResume ? 'inline-flex' : 'none';
    ui.actResume.textContent = canResume ? `Resume ${actionState.mode === 'checkin' ? 'Check-In' : actionState.mode === 'link-articles' ? 'Link Articles' : 'Publish'}` : 'Resume';
    ui.actReset.style.display = canResume ? 'inline-flex' : 'none';
    ui.actPause.disabled = !busy;
    ui.actPause.style.opacity = busy ? '1' : '0.45';
    ui.actPause.textContent = state.paused ? 'Resume' : 'Pause';
    ui.actStop.disabled = !busy;
    ui.actStop.style.opacity = busy ? '1' : '0.45';
    if (ui.actExportLog) ui.actExportLog.style.display = (!busy && actionState.logEntries.length > 0) ? 'inline-flex' : 'none';
    if (ui.actExportBackup) ui.actExportBackup.style.display = (!busy && actionState.preChangeBackup && actionState.preChangeBackup.articles && actionState.preChangeBackup.articles.length > 0) ? 'inline-flex' : 'none';
  }

  async function openArticleForAction(rowMeta) {
    const prevArtId = parseArticleIdFromUrl();
    if (typeof tryClickModifiedFormYesNow === 'function') tryClickModifiedFormYesNow();
    rowMeta.clickEl.scrollIntoView({ block: 'nearest' });
    rowMeta.clickEl.click();
    // Wait until the NEW article itself has mounted (title or iframe ID matches) AND its toolbar is visible
    await waitFor(() => {
      if (typeof tryClickModifiedFormYesNow === 'function') tryClickModifiedFormYesNow();
      const curArtId = parseArticleIdFromUrl();
      const titleEl = document.querySelector('.article-name-component_input-span');
      const shownTitle = titleEl ? cleanText(titleEl.getAttribute('title') || titleEl.textContent) : '';
      const iframe = document.querySelector('iframe.cke_wysiwyg_frame');
      const iframeTitle = iframe ? iframe.getAttribute('title') || '' : '';
      const contentMatched =
        (shownTitle && shownTitle === rowMeta.title) ||
        (curArtId && curArtId !== prevArtId && iframeTitle.includes(curArtId));
      const hasToolbar = Boolean(
        findVisibleButton('Edit') || findVisibleButton('Check-In') || findVisibleButton('Publish')
      );
      return contentMatched && hasToolbar;
    }, 10000, 80);
    await sleep(350);
  }

  async function handlePublishDialog() {
    const modal = await waitFor(
      () => document.querySelector('[role="dialog"], .modal-dialog, .modal-content'),
      2500,
      60
    );
    if (!modal) return true; // Published immediately without dialog
    await sleep(150);
    const doneBtn = findVisibleButton('Done', modal) || findVisibleButton('Publish', modal) || findVisibleButton('OK', modal);
    if (!doneBtn) return false;
    doneBtn.click();
    await waitFor(() => !findVisibleButton('Done', document), 10000, 100);
    return true;
  }

  async function ensureEditModeFor(targetBtnLabel) {
    // Wait briefly in case toolbar is still settling
    await waitFor(
      () => Boolean(findVisibleButton(targetBtnLabel) || findVisibleButton('Edit')),
      4000,
      80
    );
    let btn = findVisibleButton(targetBtnLabel);
    if (btn) return btn;
    const editBtn = findVisibleButton('Edit');
    if (!editBtn) return null;
    editBtn.click();
    await waitFor(() => Boolean(findVisibleButton(targetBtnLabel)), 12000, 100);
    await sleep(350);
    return findVisibleButton(targetBtnLabel);
  }

  function findModifiedFormYesBtn() {
    const bodyTxt = (document.body && document.body.innerText ? document.body.innerText : '').toLowerCase();
    const hasPrompt =
      bodyTxt.includes('form has been modified') ||
      bodyTxt.includes('has been modified') ||
      bodyTxt.includes('save your changes') ||
      bodyTxt.includes('unsaved changes') ||
      bodyTxt.includes('do you want to save');
    if (!hasPrompt) return null;

    const matchYes = (el) => {
      if (!isElVisible(el)) return false;
      const txt = cleanText(el.textContent || el.value || '').toLowerCase();
      const title = cleanText(el.getAttribute('title') || '').toLowerCase();
      const aria = cleanText(el.getAttribute('aria-label') || '').toLowerCase();
      return (
        txt === 'yes' || txt === 'yes, save' || txt === 'save' ||
        title === 'yes' || aria === 'yes'
      );
    };

    // 1. Prefer buttons inside any visible modal/dialog/overlay
    const modals = Array.from(document.querySelectorAll('[role="dialog"], [role="alertdialog"], [aria-modal="true"], .modal-dialog, .modal-content, [class*="modal" i], [class*="dialog" i], [class*="popup" i]'));
    for (const m of modals) {
      if (!isElVisible(m)) continue;
      const mTxt = (m.textContent || '').toLowerCase();
      if (!(mTxt.includes('modified') || mTxt.includes('save') || mTxt.includes('unsaved'))) continue;
      const candidates = Array.from(m.querySelectorAll('button, [role="button"], a, input[type="button"], input[type="submit"]'));
      const hit = candidates.find(matchYes);
      if (hit) return hit;
    }

    // 2. Fallback: any visible "Yes" button on screen while the modified-form prompt is visible
    const allBtns = Array.from(document.querySelectorAll('button, [role="button"], a, input[type="button"], input[type="submit"]'));
    return allBtns.find((el) => {
      if (!isElVisible(el)) return false;
      const txt = cleanText(el.textContent || el.value || '').toLowerCase();
      return txt === 'yes' || txt === 'yes, save';
    }) || null;
  }

  let lastModYesClickAt = 0;
  function tryClickModifiedFormYesNow() {
    if (Date.now() - lastModYesClickAt < 800) return false;
    const btn = findModifiedFormYesBtn();
    if (!btn) return false;
    lastModYesClickAt = Date.now();
    try {
      btn.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
      btn.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
      btn.click();
    } catch (_) {
      btn.click();
    }
    return true;
  }

  async function handleModifiedFormDialog(waitMs = 2000) {
    const btn = await waitFor(findModifiedFormYesBtn, waitMs, 80);
    if (!btn) return false;
    const t0 = performance.now();
    tryClickModifiedFormYesNow();
    await waitFor(() => !findModifiedFormYesBtn(), 6000, 80);
    await waitForApiSettle(t0, [], 300, 3500);
    await sleep(250);
    return true;
  }

  async function performCheckIn() {
    const btn = await ensureEditModeFor('Check-In');
    if (!btn) return 'skipped';
    btn.click();
    // Handle "The form has been modified..." (click Yes to save changes!) or any Check-In confirmation modal
    const handledMod = await handleModifiedFormDialog(1600);
    if (!handledMod) {
      const modal = document.querySelector('[role="dialog"], [aria-modal="true"], .modal-dialog, .modal-content');
      if (modal && isElVisible(modal)) {
        const okBtn = findVisibleButton('Yes', modal) || findVisibleButton('Check-In', modal) || findVisibleButton('OK', modal) || findVisibleButton('Done', modal);
        if (okBtn) okBtn.click();
      }
    }
    await waitFor(() => !findVisibleButton('Check-In') || Boolean(findVisibleButton('Edit')), 12000, 100);
    await sleep(350);
    return 'done';
  }

  async function performPublish() {
    const btn = await ensureEditModeFor('Publish');
    if (!btn) return 'skipped';
    btn.click();
    await handleModifiedFormDialog(1200);
    const ok = await handlePublishDialog();
    if (!ok) return 'error';
    await waitFor(() => !findVisibleButton('Publish') || Boolean(findVisibleButton('Edit')), 12000, 120);
    await sleep(400);
    return 'done';
  }

  function isApiArticleCheckedOut(a, v0) {
    if (!a && !v0) return false;
    const st = cleanText((v0 && v0.articleState) || (a && a.articleState) || '').toLowerCase();
    const stateInfo = (v0 && v0.articleStateInfo) || (a && a.articleStateInfo);
    let stateInfoLocked = false;
    if (stateInfo) {
      if (typeof stateInfo === 'string') {
        stateInfoLocked = /checked\s*out|checked_out|locked|transient/i.test(stateInfo);
      } else if (typeof stateInfo === 'object') {
        stateInfoLocked = Boolean(
          stateInfo.checkedOutBy || stateInfo.lockedBy || stateInfo.isCheckedOut || stateInfo.checkedOut || stateInfo.isLocked || stateInfo.locked ||
          /checked\s*out|checked_out|locked|transient/i.test(JSON.stringify(stateInfo))
        );
      }
    }
    return Boolean(
      (a && (a.checkedOutBy || a.lockedBy || a.lock || a.isCheckedOut || a.checkedOut || a.isLocked || a.locked)) ||
      (v0 && (v0.checkedOutBy || v0.lockedBy || v0.lock || v0.isCheckedOut || v0.checkedOut || v0.isLocked || v0.locked)) ||
      stateInfoLocked ||
      /checked\s*out|transient/i.test(st)
    );
  }

  function getOpenArticleHeaderLabels() {
    const stageRoot = document.querySelector('[data-testid="button-article-stage"]');
    const stageEl = document.querySelector('[data-testid="button-article-stage"] #article-workflow-stage .article_stage');
    const availEl = document.querySelector('[data-testid="button-article-stage"] .availability-badge');
    const stageTxt = cleanText((stageEl && (stageEl.getAttribute('title') || stageEl.textContent)) || '');
    const availTxt = cleanText((availEl && (availEl.getAttribute('title') || availEl.textContent)) || '');
    const fullTxt = cleanText((stageRoot && stageRoot.textContent) || `${stageTxt} ${availTxt}`);
    const combined = `${stageTxt} ${availTxt} ${fullTxt}`;
    return {
      stageTxt,
      availTxt,
      fullTxt,
      isDraft: /\bdraft\b/i.test(combined),
      isPublishedOrLive: /\b(published|live)\b/i.test(combined),
    };
  }

  // ---------- Verified Native eGain Article-to-Article Linking Engine ----------
  const IMPORT_MANIFEST_KEY = 'epilot_import_manifest_v1';
  const ARTICLE_LINK_BACKUP_KEY = 'epilot_article_link_backup_v1';

  function getLoggedInEgainUser() {
    try {
      const candidates = [
        document.querySelector('[data-testid*="user" i], .user-name, .profile-name, [aria-label*="profile" i]'),
        ...Array.from(document.querySelectorAll('header button, nav button, [role="banner"] button')).filter((b) => !panel.contains(b)),
      ].filter(Boolean);
      for (const el of candidates) {
        const txt = cleanText(el.getAttribute('title') || el.textContent || '');
        if (txt && txt.length >= 2 && txt.length <= 60 && !/^(article|help|notifications|search|\+ article)$/i.test(txt)) {
          return txt.replace(/\s*[▾▼⌄]\s*$/, '').trim();
        }
      }
    } catch (_) {}
    return '';
  }

  function isCheckedOutByOtherAuthor(apiArt, apiVer) {
    if (!isApiArticleCheckedOut(apiArt, apiVer)) return { locked: false, owner: '' };
    const currentUser = getLoggedInEgainUser().toLowerCase();
    const candidates = [
      apiVer && apiVer.checkedOutBy,
      apiArt && apiArt.checkedOutBy,
      apiVer && apiVer.lockedBy,
      apiArt && apiArt.lockedBy,
      apiVer && apiVer.articleStateInfo && apiVer.articleStateInfo.checkedOutBy,
      apiArt && apiArt.articleStateInfo && apiArt.articleStateInfo.checkedOutBy,
      apiVer && apiVer.articleStateInfo && apiVer.articleStateInfo.lockedBy,
      apiArt && apiArt.articleStateInfo && apiArt.articleStateInfo.lockedBy,
    ].filter(Boolean);
    let owner = '';
    for (const c of candidates) {
      owner = typeof c === 'object' ? extractUserDisplay(c) : cleanText(c);
      if (owner) break;
    }
    if (!owner) return { locked: true, owner: 'another author' };
    if (!currentUser) return { locked: true, owner };
    const ownLo = owner.toLowerCase();
    const isSelf = ownLo === currentUser || ownLo.startsWith(currentUser + ' ') || currentUser.startsWith(ownLo + ' ');
    return { locked: !isSelf, owner };
  }

  function saveImportManifest(rootKey, entries) {
    if (!rootKey || !Array.isArray(entries)) return;
    try {
      const store = JSON.parse(localStorage.getItem(IMPORT_MANIFEST_KEY) || '{}');
      store[rootKey] = {
        savedAt: new Date().toISOString(),
        entries: entries.map((e) => ({
          relPath: e.relPath || '',
          relFolder: e.relFolder || '',
          fileName: e.fileName || '',
          title: e.title || '',
          folderPath: e.folderPath || '',
          folderId: e.folderId || '',
          articleId: e.articleId || '',
          numericId: e.numericId || '',
          linkAlias: e.linkAlias || '',
        })),
      };
      // Keep at most 12 recent root manifests to stay well within localStorage quota
      const keys = Object.keys(store);
      if (keys.length > 12) {
        keys.sort((a, b) => String((store[a] && store[a].savedAt) || '').localeCompare(String((store[b] && store[b].savedAt) || '')));
        while (keys.length > 12) delete store[keys.shift()];
      }
      localStorage.setItem(IMPORT_MANIFEST_KEY, JSON.stringify(store));
    } catch (_) {}
  }

  function loadImportManifest(rootKeys) {
    const out = [];
    try {
      const store = JSON.parse(localStorage.getItem(IMPORT_MANIFEST_KEY) || '{}');
      for (const k of (Array.isArray(rootKeys) ? rootKeys : [rootKeys])) {
        if (k && store[k] && Array.isArray(store[k].entries)) {
          out.push(...store[k].entries);
        }
      }
    } catch (_) {}
    return out;
  }

  function savePreLinkBackupToStorage(backupObj) {
    try {
      const slim = {
        savedAt: backupObj.savedAt,
        mode: backupObj.mode,
        rootPath: backupObj.rootPath,
        articles: (backupObj.articles || []).slice(0, 80),
      };
      localStorage.setItem(ARTICLE_LINK_BACKUP_KEY, JSON.stringify(slim));
    } catch (_) {}
  }

  function downloadJsonBackup(backupObj, prefix) {
    if (!backupObj || !backupObj.articles || !backupObj.articles.length) return;
    const blob = new Blob([JSON.stringify(backupObj, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${prefix}_${timestampSlug()}.json`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 1000);
  }

  function normalizeRelFolderFromRoot(folderPath, rootPath) {
    const fSegs = String(folderPath || '').split(/\s*>\s*/).map((s) => s.trim()).filter(Boolean);
    const rSegs = String(rootPath || '').split(/\s*>\s*/).map((s) => s.trim()).filter(Boolean);
    if (rSegs.length && fSegs.length >= rSegs.length) {
      let matches = true;
      for (let i = 0; i < rSegs.length; i++) {
        if (fSegs[i] !== rSegs[i]) { matches = false; break; }
      }
      if (matches) return fSegs.slice(rSegs.length).join('/');
    }
    return '';
  }

  function parseSameOriginAuthoringArticleUrl(rawHref) {
    const raw = String(rawHref || '').trim();
    if (!raw) return { eligible: false };
    let pathAndRest = '';
    if (/^https?:\/\//i.test(raw)) {
      if (typeof location !== 'undefined' && location.origin && !raw.toLowerCase().startsWith(location.origin.toLowerCase() + '/')) {
        return { eligible: false };
      }
      pathAndRest = raw.replace(/^https?:\/\/[^/]+/i, '');
    } else if (raw.startsWith('/system/web/apps/kb/work/')) {
      pathAndRest = raw;
    } else {
      return { eligible: false };
    }
    if (!/^\/system\/web\/apps\/kb\/work\//i.test(pathAndRest)) return { eligible: false };
    const qIdx = pathAndRest.indexOf('?');
    const hIdx = pathAndRest.indexOf('#');
    let splitIdx = -1;
    if (qIdx >= 0 && hIdx >= 0) splitIdx = Math.min(qIdx, hIdx);
    else if (qIdx >= 0) splitIdx = qIdx;
    else if (hIdx >= 0) splitIdx = hIdx;
    const pathOnly = splitIdx >= 0 ? pathAndRest.slice(0, splitIdx) : pathAndRest;
    const suffix = splitIdx >= 0 ? pathAndRest.slice(splitIdx) : '';
    const m = pathOnly.match(/\/article\/(\d+)\/?$/i);
    if (!m) return { eligible: false };
    if (suffix) {
      return { eligible: true, error: 'unsupported_query_or_fragment', detail: `Query/fragment "${suffix}" on authoring URL is not verified for native eGainArticleLink` };
    }
    return { eligible: true, error: '', isAuthoringUrl: true, numericId: m[1] };
  }

  function resolveRelativeHtmHref(rawHref, sourceRelFolder) {
    const raw = String(rawHref || '').trim();
    if (!raw) return { eligible: false };
    if (/^(#|mailto:|javascript:|tel:|void\(0\)|https?:\/\/|\/\/)/i.test(raw)) return { eligible: false };
    if (/egain\.services\/media-server\//i.test(raw)) return { eligible: false };

    // Split off ?query and #fragment BEFORE decoding so we never silently drop them
    const qIdx = raw.indexOf('?');
    const hIdx = raw.indexOf('#');
    let splitIdx = -1;
    if (qIdx >= 0 && hIdx >= 0) splitIdx = Math.min(qIdx, hIdx);
    else if (qIdx >= 0) splitIdx = qIdx;
    else if (hIdx >= 0) splitIdx = hIdx;

    const pathOnly = splitIdx >= 0 ? raw.slice(0, splitIdx) : raw;
    const suffix = splitIdx >= 0 ? raw.slice(splitIdx) : '';

    // Skip media links explicitly
    if (/\.(png|jpe?g|gif|svg|webp|pdf|dwg|dxf|zip|docx?|xlsx?|pptx?|mp4)(\?|$)/i.test(pathOnly)) return { eligible: false };
    if (/\/(media|pdf|dwg|graphic|schematic)\//i.test(pathOnly.replace(/\\/g, '/'))) return { eligible: false };

    // Only eligible if path points to .htm or .html
    if (!/\.html?$/i.test(pathOnly)) return { eligible: false };

    // Flag query strings or fragments rather than silently dropping them
    if (suffix) {
      return { eligible: true, error: 'unsupported_query_or_fragment', detail: `Query/fragment "${suffix}" is not verified for native eGainArticleLink` };
    }

    // Single-pass percent-decoding (never double-decode, never treat '+' as space!)
    let decoded;
    try {
      decoded = decodeURIComponent(pathOnly);
    } catch (_) {
      return { eligible: true, error: 'invalid_href_encoding', detail: `Malformed percent-encoding in "${raw}"` };
    }

    const norm = decoded.replace(/\\/g, '/');
    if (norm.startsWith('/')) {
      return { eligible: true, error: 'outside_scope', detail: `Absolute path "${raw}" is outside selected folder scope` };
    }

    const baseSegs = String(sourceRelFolder || '').replace(/\\/g, '/').split('/').filter(Boolean);
    const relSegs = norm.split('/');
    const stack = baseSegs.slice();
    for (const seg of relSegs) {
      if (!seg || seg === '.') continue;
      if (seg === '..') {
        if (stack.length === 0) {
          return { eligible: true, error: 'outside_scope', detail: `Relative path "${raw}" climbs above selected root folder` };
        }
        stack.pop();
      } else {
        stack.push(seg);
      }
    }
    if (!stack.length) return { eligible: true, error: 'unresolved_target', detail: `Resolved path is empty for "${raw}"` };

    const fileName = stack[stack.length - 1];
    const resolvedRelFolder = stack.slice(0, -1).join('/');
    const resolvedRelPath = stack.join('/');
    const stem = fileName.replace(/\.html?$/i, '');
    const isBareFileName = !norm.includes('/');
    return { eligible: true, error: '', resolvedRelPath, resolvedRelFolder, fileName, stem, isBareFileName };
  }

  function parseBareArticleIdHref(rawHref) {
    const raw = cleanText(rawHref || '');
    if (!raw || raw.includes('/') || raw.includes('\\') || /[?#:\s.]/.test(raw)) return { eligible: false };
    if (/^[A-Za-z][A-Za-z0-9]{1,7}-\d{4,}$/.test(raw)) {
      return { eligible: true, altId: raw };
    }
    return { eligible: false };
  }

  function buildVerifiedArticleIndex(manifestEntries, inventoryEntries) {
    const manExact = new Map();
    const manLower = new Map();
    const manByFile = new Map();
    const manByFileLower = new Map();
    const byAltId = new Map();
    const byNumericId = new Map();
    const registerIds = (e) => {
      if (!e) return;
      if (e.articleId) {
        const ak = cleanText(e.articleId).toLowerCase();
        if (ak && !byAltId.has(ak)) byAltId.set(ak, e);
      }
      if (e.numericId) {
        const nk = String(e.numericId).trim();
        if (nk && !byNumericId.has(nk)) byNumericId.set(nk, e);
      }
    };
    for (const e of (manifestEntries || [])) {
      registerIds(e);
      if (!e || !e.relPath) continue;
      const key = String(e.relPath).replace(/\\/g, '/').replace(/^\/+/, '');
      if (!manExact.has(key)) manExact.set(key, []);
      manExact.get(key).push(e);
      const lk = key.toLowerCase();
      if (!manLower.has(lk)) manLower.set(lk, []);
      manLower.get(lk).push(e);
      const fName = e.fileName || key.split('/').pop() || '';
      if (fName) {
        if (!manByFile.has(fName)) manByFile.set(fName, []);
        manByFile.get(fName).push(e);
        const flk = fName.toLowerCase();
        if (!manByFileLower.has(flk)) manByFileLower.set(flk, []);
        manByFileLower.get(flk).push(e);
      }
    }
    const invExact = new Map();
    const invLower = new Map();
    const invByTitle = new Map();
    const invByTitleLower = new Map();
    for (const e of (inventoryEntries || [])) {
      registerIds(e);
      if (!e || !e.title) continue;
      const rf = String(e.relFolder || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
      const key = rf ? `${rf}/${e.title}` : e.title;
      if (!invExact.has(key)) invExact.set(key, []);
      invExact.get(key).push(e);
      const lk = key.toLowerCase();
      if (!invLower.has(lk)) invLower.set(lk, []);
      invLower.get(lk).push(e);
      const tKey = cleanText(e.title);
      if (tKey) {
        if (!invByTitle.has(tKey)) invByTitle.set(tKey, []);
        invByTitle.get(tKey).push(e);
        const tlk = tKey.toLowerCase();
        if (!invByTitleLower.has(tlk)) invByTitleLower.set(tlk, []);
        invByTitleLower.get(tlk).push(e);
      }
    }
    return { manExact, manLower, manByFile, manByFileLower, invExact, invLower, invByTitle, invByTitleLower, byAltId, byNumericId };
  }

  function lookupVerifiedArticleTarget(resolved, index) {
    // Priority 1: Exact original relative path from persisted import manifest
    const manHits = index.manExact.get(resolved.resolvedRelPath) || [];
    const manLowHits = index.manLower.get(resolved.resolvedRelPath.toLowerCase()) || [];
    if (manHits.length === 1 && manLowHits.length === 1) {
      return { ok: true, target: manHits[0], matchType: 'manifest_exact' };
    }
    if (manHits.length > 1) {
      return { ok: false, reason: 'ambiguous_duplicate_target', detail: `Multiple manifest entries match "${resolved.resolvedRelPath}"` };
    }
    if (manHits.length === 0 && manLowHits.length >= 1) {
      return { ok: false, reason: 'case_collision_or_mismatch', detail: `Case mismatch/collision in manifest for "${resolved.resolvedRelPath}"` };
    }
    if (manHits.length === 1 && manLowHits.length > 1) {
      return { ok: false, reason: 'case_collision_or_mismatch', detail: `Case-only collision in manifest for "${resolved.resolvedRelPath}"` };
    }

    // Priority 2: Exact resolved folder path + exact filename-stem/article-title match with one unique target
    const invKey = resolved.resolvedRelFolder ? `${resolved.resolvedRelFolder}/${resolved.stem}` : resolved.stem;
    const invHits = index.invExact.get(invKey) || [];
    const invLowHits = index.invLower.get(invKey.toLowerCase()) || [];
    if (invHits.length === 1 && invLowHits.length === 1) {
      return { ok: true, target: invHits[0], matchType: 'inventory_exact' };
    }
    if (invHits.length > 1) {
      return { ok: false, reason: 'ambiguous_duplicate_target', detail: `Multiple articles match "${invKey}"` };
    }
    if (invHits.length === 0 && invLowHits.length >= 1) {
      return { ok: false, reason: 'case_collision_or_mismatch', detail: `Case mismatch/collision for "${invKey}"` };
    }
    if (invHits.length === 1 && invLowHits.length > 1) {
      return { ok: false, reason: 'case_collision_or_mismatch', detail: `Case-only collision for "${invKey}"` };
    }

    // Priority 3: Bare "article name.htm" unique match across all subfolders in the imported package / inventory
    if (resolved.isBareFileName) {
      const bfHits = (index.manByFile && index.manByFile.get(resolved.fileName)) || [];
      const bfLowHits = (index.manByFileLower && index.manByFileLower.get(resolved.fileName.toLowerCase())) || [];
      if (bfHits.length === 1 && bfLowHits.length === 1) {
        return { ok: true, target: bfHits[0], matchType: 'manifest_unique_name' };
      }
      if (bfHits.length > 1) {
        return { ok: false, reason: 'ambiguous_duplicate_target', detail: `Multiple articles share filename "${resolved.fileName}" — use a relative folder path` };
      }
      if ((bfHits.length === 0 && bfLowHits.length >= 1) || (bfHits.length === 1 && bfLowHits.length > 1)) {
        return { ok: false, reason: 'case_collision_or_mismatch', detail: `Case mismatch/collision for "${resolved.fileName}"` };
      }
      const tHits = (index.invByTitle && index.invByTitle.get(resolved.stem)) || [];
      const tLowHits = (index.invByTitleLower && index.invByTitleLower.get(resolved.stem.toLowerCase())) || [];
      if (tHits.length === 1 && tLowHits.length === 1) {
        return { ok: true, target: tHits[0], matchType: 'inventory_unique_name' };
      }
      if (tHits.length > 1) {
        return { ok: false, reason: 'ambiguous_duplicate_target', detail: `Multiple articles share title "${resolved.stem}" — use a relative folder path` };
      }
      if ((tHits.length === 0 && tLowHits.length >= 1) || (tHits.length === 1 && tLowHits.length > 1)) {
        return { ok: false, reason: 'case_collision_or_mismatch', detail: `Case mismatch/collision for "${resolved.stem}"` };
      }
    }
    return { ok: false, reason: 'unresolved_target', detail: `No verified target found for "${resolved.resolvedRelPath}"` };
  }

  async function fetchArticleLinkAlias(target, aliasCache, sampleNumericId = '') {
    if (target.linkAlias) return target.linkAlias;
    let lookupId = target.numericId || '';
    const wantAltId = cleanText(target.articleId || '');
    // Derive candidate numeric ID from tenant numeric prefix when resolving a cross-folder bare Article ID (e.g. PREFIX-117140)
    if (!lookupId && wantAltId) {
      const refNum = String(sampleNumericId || parseArticleIdFromUrl() || parseFolderIdFromUrl() || '').trim();
      const digitsM = wantAltId.match(/-(\d{4,})$/);
      if (/^\d{10,}$/.test(refNum) && digitsM) {
        const suffix = digitsM[1];
        const prefixLen = refNum.length - suffix.length;
        if (prefixLen >= 4) {
          lookupId = refNum.slice(0, prefixLen) + suffix;
        }
      }
    }
    if (!lookupId) lookupId = wantAltId;
    if (!lookupId) return '';
    const cacheKey = wantAltId ? `${lookupId}::${wantAltId.toLowerCase()}` : lookupId;
    if (aliasCache.has(cacheKey)) return aliasCache.get(cacheKey);
    try {
      const data = await egainApiGet(`/system/ws/v20/internal/kb/article/${encodeURIComponent(lookupId)}/latest?$attribute=all&$lang=en-us&expandMacros=no`);
      const dArt = Array.isArray(data.article) ? data.article[0] : (data.article || {});
      const dVer = dArt && dArt.versions && Array.isArray(dArt.versions.version) ? dArt.versions.version[0] : {};
      const alias = cleanText(dArt.linkAlias || dVer.linkAlias || '');
      const altId = extractAltIdFromApiArticle(dArt);
      // Strict safety check: if we derived a candidate numeric ID from a bare Article ID, verify the returned altId matches 100%!
      if (!target.numericId && wantAltId && altId && altId.toLowerCase() !== wantAltId.toLowerCase()) {
        return '';
      }
      if (altId && !target.articleId) target.articleId = altId;
      if (dArt && dArt.id && !target.numericId) target.numericId = String(dArt.id);
      if (alias) {
        target.linkAlias = alias;
        aliasCache.set(cacheKey, alias);
      }
      return alias;
    } catch (_) {
      return '';
    }
  }

  async function rewriteArticleLinksInHtml(html, sourceInfo, index, aliasCache, opts = {}) {
    const articleIdOnly = Boolean(opts && opts.articleIdOnly);
    const container = document.createElement('div');
    container.innerHTML = String(html || '');
    const anchors = Array.from(container.querySelectorAll('a[href], a[data-cke-saved-href]'));
    let linkedCount = 0;
    const expectedTokens = [];
    const unresolved = [];
    const auditRows = [];
    const srcLabel = sourceInfo.articleId ? `${sourceInfo.articleId} — ${sourceInfo.title}` : sourceInfo.title;
    const sampleNumId = sourceInfo.numericId || parseArticleIdFromUrl() || '';

    for (const a of anchors) {
      // Idempotency guard: preserve existing native eGainArticleLink elements untouched
      const existingDataUrl = a.getAttribute('data-url') || '';
      if (a.classList.contains('eGainArticleLink') || /^DO_NOT_MODIFY:ARTICLE_LINK_/i.test(existingDataUrl)) {
        continue;
      }

      const rawHref = a.getAttribute('href') || a.getAttribute('data-cke-saved-href') || '';
      const bareIdParsed = parseBareArticleIdHref(rawHref);
      if (bareIdParsed.eligible) {
        const altKey = bareIdParsed.altId.toLowerCase();
        const idTarget = (index && index.byAltId && index.byAltId.get(altKey)) || { articleId: bareIdParsed.altId, numericId: '', title: bareIdParsed.altId, linkAlias: '' };
        const linkAlias = await fetchArticleLinkAlias(idTarget, aliasCache, sampleNumId);
        if (!linkAlias) {
          const detail = `Article ID "${bareIdParsed.altId}" could not be verified or is missing linkAlias UUID`;
          unresolved.push({ href: rawHref, reason: 'unresolved_article_id', detail });
          auditRows.push({ sourceArticle: srcLabel, originalHref: rawHref, resolvedTargetId: bareIdParsed.altId, action: 'flag', outcome: `unresolved_article_id: ${detail}` });
          continue;
        }
        const token = `DO_NOT_MODIFY:ARTICLE_LINK_${linkAlias}`;
        a.classList.add('eGainArticleLink');
        a.setAttribute('data-url', token);
        a.setAttribute('href', 'void(0)');
        a.setAttribute('data-cke-saved-href', 'void(0)');
        linkedCount++;
        expectedTokens.push(token);
        auditRows.push({
          sourceArticle: srcLabel,
          originalHref: rawHref,
          resolvedTargetId: idTarget.articleId || idTarget.numericId || bareIdParsed.altId,
          action: 'linked (article_id)',
          outcome: `ok (${token})`,
        });
        continue;
      }

      if (articleIdOnly) continue;

      const authParsed = parseSameOriginAuthoringArticleUrl(rawHref);
      if (authParsed.eligible) {
        if (authParsed.error) {
          unresolved.push({ href: rawHref, reason: authParsed.error, detail: authParsed.detail });
          auditRows.push({ sourceArticle: srcLabel, originalHref: rawHref, resolvedTargetId: '', action: 'flag', outcome: `${authParsed.error}: ${authParsed.detail}` });
          continue;
        }
        const authTarget = { numericId: authParsed.numericId, articleId: '', title: authParsed.numericId, linkAlias: '' };
        const linkAlias = await fetchArticleLinkAlias(authTarget, aliasCache, sampleNumId);
        if (!linkAlias) {
          const detail = `Authoring URL target article "${authParsed.numericId}" could not be verified or is missing linkAlias UUID`;
          unresolved.push({ href: rawHref, reason: 'unresolved_authoring_url', detail });
          auditRows.push({ sourceArticle: srcLabel, originalHref: rawHref, resolvedTargetId: authParsed.numericId, action: 'flag', outcome: `unresolved_authoring_url: ${detail}` });
          continue;
        }
        const token = `DO_NOT_MODIFY:ARTICLE_LINK_${linkAlias}`;
        a.classList.add('eGainArticleLink');
        a.setAttribute('data-url', token);
        a.setAttribute('href', 'void(0)');
        a.setAttribute('data-cke-saved-href', 'void(0)');
        linkedCount++;
        expectedTokens.push(token);
        auditRows.push({
          sourceArticle: srcLabel,
          originalHref: rawHref,
          resolvedTargetId: authTarget.articleId || authParsed.numericId,
          action: 'upgraded (authoring_url)',
          outcome: `ok (${token})`,
        });
        continue;
      }

      const resolved = resolveRelativeHtmHref(rawHref, sourceInfo.relFolder || '');
      if (!resolved.eligible) continue;

      if (resolved.error) {
        unresolved.push({ href: rawHref, reason: resolved.error, detail: resolved.detail });
        auditRows.push({ sourceArticle: srcLabel, originalHref: rawHref, resolvedTargetId: '', action: 'flag', outcome: `${resolved.error}: ${resolved.detail}` });
        continue;
      }

      const match = lookupVerifiedArticleTarget(resolved, index);
      if (!match.ok) {
        unresolved.push({ href: rawHref, reason: match.reason, detail: match.detail });
        auditRows.push({ sourceArticle: srcLabel, originalHref: rawHref, resolvedTargetId: '', action: 'flag', outcome: `${match.reason}: ${match.detail}` });
        continue;
      }

      const linkAlias = await fetchArticleLinkAlias(match.target, aliasCache, sampleNumId);
      if (!linkAlias) {
        const detail = `Verified target "${match.target.articleId || match.target.title}" is missing linkAlias UUID from eGain API`;
        unresolved.push({ href: rawHref, reason: 'missing_link_alias', detail });
        auditRows.push({ sourceArticle: srcLabel, originalHref: rawHref, resolvedTargetId: match.target.articleId || match.target.numericId || '', action: 'flag', outcome: `missing_link_alias: ${detail}` });
        continue;
      }

      const token = `DO_NOT_MODIFY:ARTICLE_LINK_${linkAlias}`;
      a.classList.add('eGainArticleLink');
      a.setAttribute('data-url', token);
      a.setAttribute('href', 'void(0)');
      a.setAttribute('data-cke-saved-href', 'void(0)');
      linkedCount++;
      expectedTokens.push(token);
      auditRows.push({
        sourceArticle: srcLabel,
        originalHref: rawHref,
        resolvedTargetId: match.target.articleId || match.target.numericId || '',
        action: `linked (${match.matchType})`,
        outcome: `ok (${token})`,
      });
    }

    return {
      html: container.innerHTML,
      changed: linkedCount > 0,
      linkedCount,
      expectedTokens: Array.from(new Set(expectedTokens)),
      unresolved,
      auditRows,
    };
  }

  function verifyArticleLinksInSavedHtml(savedHtml, expectedTokens) {
    const raw = String(savedHtml || '');
    if (!raw.trim()) return { ok: false, missing: expectedTokens.slice() };
    const missing = (expectedTokens || []).filter((tok) => !raw.includes(tok));
    return { ok: missing.length === 0, missing };
  }

  function hasEligibleArticleLinksInHtml(html, relFolder) {
    const raw = String(html || '');
    const bareIdHrefRe = new RegExp('href\\s*=\\s*["\'][A-Za-z][A-Za-z0-9]{1,7}-\\d{4,}["\']', 'i');
    if (!raw || (!/\.html?/i.test(raw) && !/\/system\/web\/apps\/kb\/work\//i.test(raw) && !bareIdHrefRe.test(raw))) return false;
    const div = document.createElement('div');
    div.innerHTML = raw;
    const anchors = Array.from(div.querySelectorAll('a[href], a[data-cke-saved-href]'));
    for (const a of anchors) {
      const existingDataUrl = a.getAttribute('data-url') || '';
      if (a.classList.contains('eGainArticleLink') || /^DO_NOT_MODIFY:ARTICLE_LINK_/i.test(existingDataUrl)) continue;
      const href = a.getAttribute('href') || a.getAttribute('data-cke-saved-href') || '';
      if (parseSameOriginAuthoringArticleUrl(href).eligible) return true;
      if (parseBareArticleIdHref(href).eligible) return true;
      if (resolveRelativeHtmHref(href, relFolder || '').eligible) return true;
    }
    return false;
  }

  function formatLinkAuditLog(ar, isFlag = false) {
    const rawSrc = cleanText(ar && ar.sourceArticle || '');
    const srcTitle = rawSrc.replace(/^\S+\s+[—-]\s+/, '') || rawSrc;
    const rawHref = cleanText(ar && ar.originalHref || '');
    const targetId = cleanText(ar && ar.resolvedTargetId || '');
    if (isFlag) {
      return `${srcTitle} — unresolved "${rawHref}" (${cleanText(ar && ar.outcome || 'not found')})`;
    }
    let cleanHref = rawHref.replace(/^.*\//, '').replace(/\.(html?|xhtml)$/i, '').replace(/#.*$/, '').trim();
    try { cleanHref = decodeURIComponent(cleanHref); } catch (_) {}
    if (cleanHref && targetId && cleanHref.toLowerCase() !== targetId.toLowerCase()) {
      return `${srcTitle} → ${cleanHref} (${targetId})`;
    }
    return `${srcTitle} → ${targetId || cleanHref || rawHref}`;
  }

  async function runLinkArticlesBulkAction(resume = false, skipConfirm = false) {
    if (state.running) return;
    const isSingleArticle = !resume && mediaState.scope === 'article';
    const canResume = !isSingleArticle && resume && mediaState.stoppedMidRun && mediaState.activeMode === 'articles' && mediaState.folders.length > 0 && mediaState.resumeIndex < mediaState.folders.length;
    const rootTr = getSelectedFolderRow();
    const openArtId = parseArticleIdFromUrl();
    if (isSingleArticle && !openArtId) {
      flashQuickToast('Open an article in eGain first (or switch Scope to Folder).', 'warn', 3400);
      return;
    }
    if (!isSingleArticle && !canResume && !rootTr) {
      setMediaStatus('Please click a folder in eGain first.', 'error');
      return;
    }
    const rootPath = rootTr ? (computeFolderPath(rootTr) || getFolderInfo(rootTr).name) : '';
    const rootFolderId = (rootTr ? getFolderInfo(rootTr).folderId : '') || parseFolderIdFromUrl() || '';

    if (!canResume) {
      const scopeDesc = isSingleArticle
        ? `Current Open Article (ID: ${openArtId})`
        : `${rootPath} (and all subfolders)`;
      if (!skipConfirm && !window.confirm(
        `ePilot: Link Articles (by Article ID) in:\n\n${scopeDesc}\n\n• Resolves href="<Article ID>" links to native eGainArticleLink markup (works across any folder in eGain).\n• Preserves link text, media links, and existing native links.\n• Flags unresolved Article IDs without guessing.\n• Save & Check-In ONLY (never auto-publishes).\n• Never overwrites another author's checkout.\n\nClick OK to proceed.`
      )) {
        return;
      }
      mediaState.stoppedMidRun = false;
      mediaState.activeMode = 'articles';
      mediaState.startedAt = Date.now();
      mediaState.folders = [];
      mediaState.resumeIndex = 0;
      mediaState.doneKeys = new Set();
      mediaState.logEntries = [];
      mediaState.counts = { updated: 0, linked: 0, missing: 0, errors: 0 };
      mediaState.preChangeBackup = { savedAt: new Date().toISOString(), mode: isSingleArticle ? 'single-link-articles' : 'bulk-link-articles', rootPath: rootPath || openArtId, articles: [] };
      updateMediaStatsUI();
      setTabProgress('media', 0);
      ui.medLog.innerHTML = '';
      if (ui.medExportLog) ui.medExportLog.style.display = 'none';
      if (ui.medExportBackup) ui.medExportBackup.style.display = 'none';
      setMediaStatus(isSingleArticle ? 'Inspecting current article for link targets...' : 'Inventorying folders & articles for verified link matching...', 'info');
    } else {
      mediaState.stoppedMidRun = false;
      setMediaStatus(`Resuming Link Articles from folder ${mediaState.resumeIndex + 1}/${mediaState.folders.length}...`, 'info');
    }

    state.running = true;
    state.paused = false;
    state.stopRequested = false;
    activeRunTab = 'media';
    startRunTimer('media', canResume);
    renderTabRunIndicators();
    updateButtons();
    updateActionButtons();
    updateUploadButtons();
    updateImportButtons();
    updateMediaButtons();

    const c = mediaState.counts;
    const aliasCache = new Map();
    let totalFlagged = 0;

    try {
      const actApiReady = await probeEgainApi(rootFolderId, rootTr);
      if (!actApiReady) {
        throw new Error(`eGain REST API is required to read verified linkAlias UUIDs (${lastApiProbeErr || 'no auth header captured'}). Refresh eGain or click an article, then retry.`);
      }

      // Single-article fast path: read-only target lookup (current folder + manifest), edit ONLY the open article!
      if (isSingleArticle) {
        const curFolderId = parseFolderIdFromUrl() || rootFolderId;
        const inventoryEntries = [];
        if (curFolderId) {
          try {
            const apiArts = await apiListArticlesInFolder(curFolderId);
            for (const a of apiArts) {
              const v0 = a.versions && Array.isArray(a.versions.version) ? a.versions.version[0] : {};
              const altId = extractAltIdFromApiArticle(a);
              const numericId = a.id ? String(a.id) : '';
              const title = cleanText((v0 && v0.name) || a.name || altId || 'Untitled');
              const linkAlias = cleanText(a.linkAlias || (v0 && v0.linkAlias) || '');
              inventoryEntries.push({ relFolder: '', folderPath: rootPath, folderId: curFolderId, title, articleId: altId, numericId, linkAlias });
            }
          } catch (_) {}
        }
        // Also check saved import manifests for this folder or any ancestor path so cross-folder ../ links resolve!
        const manifestKeys = [curFolderId, rootFolderId].filter(Boolean);
        if (rootPath) {
          const segs = rootPath.split(' > ');
          for (let k = segs.length; k >= 1; k--) manifestKeys.push(segs.slice(0, k).join(' > '));
        }
        const manifestEntries = loadImportManifest(manifestKeys);
        const verifiedIndex = buildVerifiedArticleIndex(manifestEntries, inventoryEntries);

        const detailData = await egainApiGet(`/system/ws/v20/internal/kb/article/${encodeURIComponent(openArtId)}/latest?$attribute=all&$lang=en-us&expandMacros=no`);
        const dArt = Array.isArray(detailData.article) ? detailData.article[0] : (detailData.article || {});
        const dVer = dArt && dArt.versions && Array.isArray(dArt.versions.version) ? dArt.versions.version[0] : {};
        const altId = extractAltIdFromApiArticle(dArt) || openArtId;
        const title = cleanText((dVer && dVer.name) || dArt.name || altId);
        const label = altId !== title ? `${altId} — ${title}` : title;
        const liveHtml = String((dVer && dVer.content) || readOpenArticleBodyHtml() || '').trim();
        const manMatch = manifestEntries.find((m) => (m.numericId && String(m.numericId) === String(openArtId)) || (m.articleId && m.articleId === altId) || cleanText(m.title) === title);
        const relFolder = manMatch ? (manMatch.relFolder || '') : '';

        const lockInfo = isCheckedOutByOtherAuthor(dArt, dVer);
        if (lockInfo.locked) {
          c.errors++;
          addMediaLog('🔒', `Skipped (checked out by ${lockInfo.owner}): ${label}`, '#b45309');
          setMediaStatus(`⚠️ Cannot link — checked out by ${lockInfo.owner}.`, 'warn');
        } else {
          const rw = await rewriteArticleLinksInHtml(liveHtml, { articleId: altId, numericId: openArtId, title, relFolder }, verifiedIndex, aliasCache, { articleIdOnly: true });
          for (const ar of rw.auditRows) {
            if (ar.action === 'flag') {
              totalFlagged++;
              c.missing++;
              addMediaLog('🚩', formatLinkAuditLog(ar, true), '#b45309');
            }
          }
          if (!rw.changed) {
            if (rw.unresolved.length > 0) {
              c.errors++;
              setMediaStatus(`⚠️ 0 link(s) applied · ${rw.unresolved.length} flagged on ${label}.`, 'warn');
            } else {
              addMediaLog('⏭️', `No unlinked article links: ${label}`, '#6b7280');
              setMediaStatus(`✅ Done! No unlinked article links found on ${label}.`, 'done');
            }
          } else {
            mediaState.preChangeBackup.articles.push({ articleId: altId, numericId: openArtId, title, folderPath: rootPath, preHtml: liveHtml });
            savePreLinkBackupToStorage(mediaState.preChangeBackup);
            const editReady = await ensureEditModeFor('Check-In');
            if (!editReady) throw new Error('Could not enter Edit mode');
            await setEditorBodyHtml(rw.html);
            await performSave();
            const pollLinkVerify = async (timeoutMs = 6000) => {
              let lastVer = { ok: false, missing: rw.expectedTokens.slice() };
              await waitFor(() => {
                const sHtml = readOpenArticleBodyHtml();
                const v = verifyArticleLinksInSavedHtml(sHtml, rw.expectedTokens);
                lastVer = v;
                return v.ok;
              }, timeoutMs, 150);
              return lastVer;
            };
            let ver = await pollLinkVerify(6000);
            if (!ver.ok && !state.stopRequested) {
              await ensureEditModeFor('Check-In');
              await setEditorBodyHtml(rw.html);
              await performSave();
              ver = await pollLinkVerify(6000);
            }
            if (!ver.ok) throw new Error(`Read-back verification failed — missing ${ver.missing.length} link token(s)`);
            let chkRes = await performCheckIn();
            for (let rTry = 0; chkRes !== 'done' && rTry < 2; rTry++) {
              await sleep(1000 + rTry * 700);
              chkRes = await performCheckIn();
            }
            if (chkRes !== 'done') throw new Error('Saved & verified, but Check-In failed');
            c.updated++;
            c.linked += rw.linkedCount;
            for (const ar of rw.auditRows) {
              if (ar.action !== 'flag') {
                addMediaLog('🔗', formatLinkAuditLog(ar, false), '#047857');
              }
            }
            setTabProgress('media', 100);
            const elapsed = formatDuration(getRunElapsedMs('media'));
            setMediaStatus(`${totalFlagged ? '⚠️' : '✅'} Linked ${rw.linkedCount} article link(s) & Checked In in ${elapsed}!${totalFlagged ? ` (${totalFlagged} flagged)` : ''}`, totalFlagged ? 'warn' : 'done');
          }
        }
        updateMediaStatsUI();
        return;
      }

      const folders = canResume ? mediaState.folders : await expandSubtree(rootTr);
      if (folders[0] && !folders[0].folderId && rootFolderId) folders[0].folderId = rootFolderId;
      mediaState.folders = folders;
      state.folders = folders;
      state.stats.foldersTotal = folders.length;
      if (!canResume) state.stats.foldersDone = 0;
      renderLiveTree(true);

      // Build complete verified inventory across the selected subtree
      const inventoryEntries = [];
      const folderArticlesMap = new Map();
      const effectiveRootPath = (folders[0] && folders[0].path) || rootPath;
      for (let i = 0; i < folders.length; i++) {
        if (state.stopRequested) break;
        const f = folders[i];
        if (!f.folderId) continue;
        setMediaStatus(`Indexing folder ${i + 1}/${folders.length}: ${f.name}...`, 'info');
        const apiArts = await apiListArticlesInFolder(f.folderId);
        folderArticlesMap.set(f.folderId, apiArts);
        f.articleTotal = apiArts.length;
        const relFolder = normalizeRelFolderFromRoot(f.path, effectiveRootPath);
        f.treeArticles = apiArts.map((a) => {
          const v0 = a.versions && Array.isArray(a.versions.version) ? a.versions.version[0] : {};
          const altId = extractAltIdFromApiArticle(a);
          const numericId = a.id ? String(a.id) : '';
          const title = cleanText((v0 && v0.name) || a.name || altId || 'Untitled');
          const linkAlias = cleanText(a.linkAlias || (v0 && v0.linkAlias) || '');
          inventoryEntries.push({ relFolder, folderPath: f.path, folderId: f.folderId, title, articleId: altId, numericId, linkAlias });
          return { key: altId || title, title, status: 'pending' };
        });
      }
      renderLiveTree(false);

      const manifestEntries = loadImportManifest([effectiveRootPath, rootFolderId, folders[0] && folders[0].folderId].filter(Boolean));
      const verifiedIndex = buildVerifiedArticleIndex(manifestEntries, inventoryEntries);
      addMediaLog('🧭', `Indexed ${inventoryEntries.length} article(s) across ${folders.length} folder(s)` + (manifestEntries.length ? ` + ${manifestEntries.length} manifest entry(s)` : ''), '#0369a1');

      for (let fIdx = canResume ? mediaState.resumeIndex : 0; fIdx < folders.length; fIdx++) {
        if (state.stopRequested) { mediaState.resumeIndex = fIdx; break; }
        await waitWhilePaused();
        if (state.stopRequested) { mediaState.resumeIndex = fIdx; break; }
        const folder = folders[fIdx];
        folder.status = 'scanning';
        folder.currentArticle = '';
        renderLiveTree(true);
        setTabProgress('media', Math.round((fIdx / Math.max(1, folders.length)) * 100));
        setMediaStatus(`Link Articles · Folder ${fIdx + 1}/${folders.length}: ${folder.name}`, 'info');

        const apiArts = folderArticlesMap.get(folder.folderId) || [];
        const relFolder = normalizeRelFolderFromRoot(folder.path, effectiveRootPath);
        const uiQueue = [];

        for (const a of apiArts) {
          if (state.stopRequested) break;
          await waitWhilePaused();
          if (state.stopRequested) break;
          const v0 = a.versions && Array.isArray(a.versions.version) ? a.versions.version[0] : {};
          const altId = extractAltIdFromApiArticle(a);
          const numericId = a.id ? String(a.id) : '';
          const title = cleanText((v0 && v0.name) || a.name || altId || 'Untitled');
          const artKey = altId || `${folder.folderId}::${title}`;
          const label = altId ? `${altId} — ${title}` : title;
          if (mediaState.doneKeys.has(artKey)) continue;

          try {
            const detailData = await egainApiGet(`/system/ws/v20/internal/kb/article/${encodeURIComponent(numericId || altId)}/latest?$attribute=all&$lang=en-us&expandMacros=no`);
            const dArt = Array.isArray(detailData.article) ? detailData.article[0] : (detailData.article || {});
            const dVer = dArt && dArt.versions && Array.isArray(dArt.versions.version) ? dArt.versions.version[0] : {};
            const liveHtml = String((dVer && dVer.content) || '').trim();
            const bareIdHrefRe2 = new RegExp('href\\s*=\\s*["\'][A-Za-z][A-Za-z0-9]{1,7}-\\d{4,}["\']', 'i');
            if (!liveHtml || !bareIdHrefRe2.test(liveHtml)) {
              mediaState.doneKeys.add(artKey);
              setTreeArticleStatus(folder, altId || title, title, 'skipped');
              continue;
            }

            const lockInfo = isCheckedOutByOtherAuthor(dArt, dVer);
            if (lockInfo.locked) {
              c.errors++;
              totalFlagged++;
              mediaState.doneKeys.add(artKey);
              setTreeArticleStatus(folder, altId || title, title, 'error');
              addMediaLog('🔒', `Skipped (checked out by ${lockInfo.owner}): ${label}`, '#b45309');
              continue;
            }

            const rw = await rewriteArticleLinksInHtml(liveHtml, { articleId: altId, numericId, title, relFolder }, verifiedIndex, aliasCache, { articleIdOnly: true });
            for (const ar of rw.auditRows) {
              if (ar.action === 'flag') {
                totalFlagged++;
                c.missing++;
                addMediaLog('🚩', formatLinkAuditLog(ar, true), '#b45309');
              }
            }
            if (!rw.changed) {
              if (rw.unresolved.length > 0) {
                c.errors++;
                setTreeArticleStatus(folder, altId || title, title, 'error');
              } else {
                setTreeArticleStatus(folder, altId || title, title, 'skipped');
              }
              mediaState.doneKeys.add(artKey);
              continue;
            }

            uiQueue.push({ altId, numericId, title, artKey, label, preHtml: liveHtml, rw });
          } catch (err) {
            c.errors++;
            setTreeArticleStatus(folder, altId || title, title, 'error');
            addMediaLog('⚠️', `Inspect failed (${label}): ${err.message || err}`, '#b91c1c');
          }
        }

        if (uiQueue.length > 0 && !state.stopRequested) {
          await selectFolderAndWait(folder);
          for (const item of uiQueue) {
            if (state.stopRequested) break;
            await waitWhilePaused();
            if (state.stopRequested) break;
            folder.currentArticle = `Linking: ${item.title}`;
            setTreeArticleStatus(folder, item.altId || item.title, item.title, 'active');
            renderLiveTree(false);

            try {
              const rowTr = await waitFor(() => getArticleRows().find((tr) => {
                const m = parseArticleRowMetadata(tr);
                return (item.altId && m.articleId === item.altId) || m.title === item.title;
              }), 5000, 100);
              if (!rowTr) throw new Error('Article row not found in folder list');

              // Save recoverable pre-change HTML backup before mutating
              mediaState.preChangeBackup.articles.push({
                articleId: item.altId,
                numericId: item.numericId,
                title: item.title,
                folderPath: folder.path,
                preHtml: item.preHtml,
              });
              savePreLinkBackupToStorage(mediaState.preChangeBackup);

              const rowMeta = parseArticleRowMetadata(rowTr);
              await openArticleForAction(rowMeta);
              const editReady = await ensureEditModeFor('Check-In');
              if (!editReady) throw new Error('Could not enter Edit mode');
              await setEditorBodyHtml(item.rw.html);
              await performSave();

              // Poll read-back saved HTML (CKEditor briefly reloads after Save) and retry once if needed
              const pollLinkVerify = async (timeoutMs = 6000) => {
                let lastVer = { ok: false, missing: item.rw.expectedTokens.slice() };
                await waitFor(() => {
                  const sHtml = readOpenArticleBodyHtml();
                  const v = verifyArticleLinksInSavedHtml(sHtml, item.rw.expectedTokens);
                  lastVer = v;
                  return v.ok;
                }, timeoutMs, 150);
                return lastVer;
              };
              let ver = await pollLinkVerify(6000);
              if (!ver.ok && !state.stopRequested) {
                await ensureEditModeFor('Check-In');
                await setEditorBodyHtml(item.rw.html);
                await performSave();
                ver = await pollLinkVerify(6000);
              }
              if (!ver.ok) {
                throw new Error(`Read-back verification failed — missing ${ver.missing.length} link token(s)`);
              }

              // Strictly Save & Check-In ONLY (never auto-publish)
              let chkRes = await performCheckIn();
              for (let rTry = 0; chkRes !== 'done' && rTry < 2; rTry++) {
                await sleep(1000 + rTry * 700);
                chkRes = await performCheckIn();
              }
              if (chkRes !== 'done') throw new Error('Saved & verified, but Check-In failed');

              c.updated++;
              c.linked += item.rw.linkedCount;
              mediaState.doneKeys.add(item.artKey);
              setTreeArticleStatus(folder, item.altId || item.title, item.title, item.rw.unresolved.length ? 'error' : 'done');
              for (const ar of item.rw.auditRows) {
                if (ar.action !== 'flag') {
                  addMediaLog('🔗', formatLinkAuditLog(ar, false), '#047857');
                }
              }
            } catch (err) {
              c.errors++;
              setTreeArticleStatus(folder, item.altId || item.title, item.title, 'error');
              addMediaLog('⚠️', `Link failed (${item.label}): ${err.message || err}`, '#b91c1c');
            }
            updateMediaStatsUI();
            renderLiveTree(false);
          }
        }

        folder.status = 'done';
        folder.currentArticle = '';
        state.stats.foldersDone = fIdx + 1;
        mediaState.resumeIndex = fIdx + 1;
        updateMediaStatsUI();
        renderLiveTree(false);
      }

      const elapsed = formatDuration(getRunElapsedMs('media'));
      if (state.stopRequested && mediaState.resumeIndex < folders.length) {
        mediaState.stoppedMidRun = true;
        setMediaStatus(`⏸ Stopped Link Articles at folder ${mediaState.resumeIndex}/${folders.length} · Articles: ${c.updated} · Links: ${c.linked} · Flagged: ${c.missing} · Errors: ${c.errors}`, 'warn');
      } else {
        mediaState.stoppedMidRun = false;
        setTabProgress('media', 100);
        const hasIssues = c.errors > 0 || totalFlagged > 0;
        setMediaStatus(
          `${hasIssues ? '⚠️' : '✅'} Link Articles done in ${elapsed}! Articles: ${c.updated} · Links: ${c.linked} · Flagged: ${c.missing} · Errors: ${c.errors}`,
          hasIssues ? 'warn' : 'done'
        );
      }
    } catch (err) {
      setMediaStatus(`⚠️ Error: ${err.message || err}`, 'error');
    } finally {
      pauseRunTimer('media');
      state.running = false;
      state.paused = false;
      activeRunTab = '';
      renderTabRunIndicators();
      updateHeaderProgress();
      updateButtons();
      updateActionButtons();
      updateUploadButtons();
      updateImportButtons();
      updateMediaButtons();
    }
  }

  async function runBulkAction(mode, resume = false) {
    if (state.running) return;
    const canResume = resume && actionState.stoppedMidRun && actionState.folders.length > 0 && actionState.resumeIndex < actionState.folders.length;
    const activeMode = canResume ? actionState.mode : mode;
    const rootTr = getSelectedFolderRow();
    if (!canResume && !rootTr) {
      ui.actStatus.textContent = 'Please click a folder in eGain first.';
      return;
    }
    const includeSub = true;
    const rootPath = rootTr ? (computeFolderPath(rootTr) || getFolderInfo(rootTr).name) : '';
    const modeLabel = activeMode === 'checkin' ? 'Check-In' : 'Publish';

    const savedActionPath = (actionState.folders && actionState.folders[0] && actionState.folders[0].path) || '';
    if (activeMode === 'publish' && (/\bZzz Archive\b/i.test(rootPath) || (canResume && /\bZzz Archive\b/i.test(savedActionPath)))) {
      setActionStatus('🛑 SAFETY STOP: Publishing inside Zzz Archive is permanently disabled.', 'error');
      return;
    }

    if (!canResume) {
      if (!window.confirm(`ePilot: ${modeLabel} all applicable articles in:\n\n${rootPath}${includeSub ? ' (and all subfolders)' : ' (this folder only)'}?\n\nClick OK to proceed.`)) {
        return;
      }
      actionState.stoppedMidRun = false;
      actionState.mode = activeMode;
      actionState.startedAt = Date.now();
      actionState.folders = [];
      actionState.resumeIndex = 0;
      actionState.doneKeys = new Set();
      actionState.logEntries = [];
      actionState.counts = { checkedIn: 0, published: 0, skipped: 0, errors: 0 };
      updateActionStatsUI();
      setTabProgress('actions', 0);
      ui.actLog.innerHTML = '';
      if (ui.actExportLog) ui.actExportLog.style.display = 'none';
      setActionStatus(`Preparing ${modeLabel}...`, 'info');
    } else {
      actionState.stoppedMidRun = false;
      setActionStatus(`Resuming ${modeLabel} from folder ${actionState.resumeIndex + 1}/${actionState.folders.length}...`, 'info');
    }

    state.running = true;
    state.paused = false;
    state.stopRequested = false;
    activeRunTab = 'actions';
    startRunTimer('actions', canResume);
    renderTabRunIndicators();
    updateButtons();
    updateActionButtons();

    const c = actionState.counts;

    try {
      const folders = canResume
        ? actionState.folders
        : (includeSub
            ? await expandSubtree(rootTr)
            : [{
                name: getFolderInfo(rootTr).name,
                level: getFolderInfo(rootTr).level,
                relativeDepth: 0,
                path: rootPath,
                folderId: getFolderInfo(rootTr).folderId || parseFolderIdFromUrl(),
                isLeaf: getFolderInfo(rootTr).expandState === 'Leaf',
                articleCount: 0,
                status: 'pending',
                currentArticle: '',
              }]);
      actionState.folders = folders;
      state.folders = folders;
      state.stats.foldersTotal = folders.length;
      if (!canResume) state.stats.foldersDone = 0;
      renderLiveTree(true);

      const actApiReady = await probeEgainApi(folders[0] && folders[0].folderId, rootTr);

      for (let fIdx = canResume ? actionState.resumeIndex : 0; fIdx < folders.length; fIdx++) {
        if (state.stopRequested) { actionState.resumeIndex = fIdx; break; }
        await waitWhilePaused();
        if (state.stopRequested) { actionState.resumeIndex = fIdx; break; }
        const folder = folders[fIdx];
        folder.status = 'scanning';
        folder.currentArticle = '';
        renderLiveTree(true);
        setTabProgress('actions', Math.round((fIdx / Math.max(1, folders.length)) * 100));
        ui.actStatus.textContent = `${modeLabel} · Folder ${fIdx + 1}/${folders.length}: ${folder.name}`;

        // REST API pre-filter: skip empty folders and already-DRAFT / already-Published articles in ~50ms without UI clicks!
        if (actApiReady && folder.folderId) {
          try {
            const apiArts = await apiListArticlesInFolder(folder.folderId);
            folder.articleTotal = apiArts.length;
            folder.treeArticles = apiArts.map((a) => {
              const v0 = a.versions && Array.isArray(a.versions.version) ? a.versions.version[0] : {};
              const altId = extractAltIdFromApiArticle(a);
              const title = cleanText((v0 && v0.name) || a.name || altId || 'Untitled');
              return { key: altId || title, title, status: 'pending' };
            });
            let needsUiCount = 0;
            const verifyCandidates = [];
            for (const a of apiArts) {
              const v0 = a.versions && Array.isArray(a.versions.version) ? a.versions.version[0] : {};
              const altId = extractAltIdFromApiArticle(a);
              const numericId = a.id ? String(a.id) : '';
              const title = cleanText((v0 && v0.name) || a.name || altId || 'Untitled');
              const artKey = altId || `${folder.folderId}::${title}`;
              if (actionState.doneKeys.has(artKey)) continue;
              const st = cleanText((v0 && v0.articleState) || '').toLowerCase();
              const isCheckedOutApi = isApiArticleCheckedOut(a, v0);
              const isDraftCandidate = !isCheckedOutApi && st === 'draft';
              const isPubCandidate = !isCheckedOutApi && (st === 'published' || (Boolean(a.publishedVersionIsAvailable) && st !== 'transient' && st !== 'draft'));
              if ((activeMode === 'checkin' && isDraftCandidate) || (activeMode === 'publish' && isPubCandidate)) {
                verifyCandidates.push({ a, v0, altId, numericId, title, artKey, st });
              } else {
                needsUiCount++;
              }
            }
            // Authoritatively verify checkout/lock status via /latest?$attribute=all in fast parallel batches before skipping
            for (let bi = 0; bi < verifyCandidates.length; bi += 5) {
              const batch = verifyCandidates.slice(bi, bi + 5);
              await Promise.all(batch.map(async (item) => {
                try {
                  const detail = await egainApiGet(
                    `/system/ws/v20/internal/kb/article/${encodeURIComponent(item.numericId || item.altId)}/latest?$attribute=all&$lang=en-us&expandMacros=no`
                  );
                  const dArt = Array.isArray(detail.article) ? detail.article[0] : (detail.article || {});
                  const dVer = dArt && dArt.versions && Array.isArray(dArt.versions.version) ? dArt.versions.version[0] : {};
                  const dState = cleanText((dVer && dVer.articleState) || item.st || '').toLowerCase();
                  const dCheckedOut = isApiArticleCheckedOut(dArt, dVer);
                  const safeToSkip =
                    !dCheckedOut && (
                      (activeMode === 'checkin' && dState === 'draft') ||
                      (activeMode === 'publish' && (dState === 'published' || (Boolean(dArt.publishedVersionIsAvailable) && dState !== 'transient' && dState !== 'draft')))
                    );
                  if (safeToSkip) {
                    c.skipped++;
                    actionState.doneKeys.add(item.artKey);
                    setTreeArticleStatus(folder, item.altId || item.title, item.title, 'skipped');
                    addActionLog('⏭️', `Skipped (${dState.toUpperCase() || 'API'}): ${item.altId ? item.altId + ' — ' : ''}${item.title}`, '#6b7280');
                  } else {
                    needsUiCount++;
                  }
                } catch (_) {
                  // If detail verification fails, never blindly skip — let UI inspect it
                  needsUiCount++;
                }
              }));
            }
            updateActionStatsUI();
            if (needsUiCount === 0) {
              folder.status = 'done';
              folder.currentArticle = '';
              state.stats.foldersDone = fIdx + 1;
              actionState.resumeIndex = fIdx + 1;
              renderLiveTree(false);
              continue;
            }
          } catch (_) {}
        }

        await selectFolderAndWait(folder);
        if (isArticleListEmpty()) {
          folder.status = 'done';
          folder.currentArticle = '';
          state.stats.foldersDone = fIdx + 1;
          actionState.resumeIndex = fIdx + 1;
          renderLiveTree(false);
          continue;
        }

        let pageNum = 1, totalPages = 1;
        do {
          if (state.stopRequested) break;
          await waitWhilePaused();
          if (state.stopRequested) break;
          const pag = getPaginationInfo();
          pageNum = pag.current;
          totalPages = pag.total;

          const pageTargets = getArticleRows()
            .map((tr) => parseArticleRowMetadata(tr))
            .filter((m) => m.title || m.articleId);
          folder.articleTotal = pageNum === 1 ? pageTargets.length : (folder.articleTotal || 0) + pageTargets.length;
          if (!folder.treeArticles) folder.treeArticles = [];
          for (const pt of pageTargets) {
            const k = pt.articleId || pt.title;
            if (!folder.treeArticles.some((x) => x.key === k)) folder.treeArticles.push({ key: k, title: pt.title || pt.articleId, status: 'pending' });
          }
          renderLiveTree(false);

          for (let rIdx = 0; rIdx < pageTargets.length; rIdx++) {
            if (state.stopRequested) break;
            await waitWhilePaused();
            if (state.stopRequested) break;
            const target = pageTargets[rIdx];
            const artKey = target.articleId || `${folder.folderId}::${target.title}`;
            const treeK = target.articleId || target.title;
            if (actionState.doneKeys.has(artKey)) continue;

            // Wait for the live row with scroll-sweep, folder re-select & pageNum restoration
            const findTargetRow = () => getArticleRows().find((tr) => {
              const m = parseArticleRowMetadata(tr);
              return (target.articleId && m.articleId === target.articleId) || m.title === target.title;
            });
            const scrollSweepForRow = async () => {
              const listWrap = document.querySelector('div.article_list_css');
              if (!listWrap) return null;
              for (const pos of [0, Math.floor(listWrap.scrollHeight / 2), listWrap.scrollHeight, 0]) {
                listWrap.scrollTop = pos;
                await sleep(160);
                const hit = findTargetRow();
                if (hit) return hit;
              }
              return null;
            };
            let liveTr = await waitFor(() => {
              if (typeof tryClickModifiedFormYesNow === 'function') tryClickModifiedFormYesNow();
              return findTargetRow();
            }, 2500, 80);
            if (!liveTr) liveTr = await scrollSweepForRow();
            if (!liveTr) {
              try {
                await selectFolderAndWait(folder, true);
                if (pageNum > 1) {
                  const pInfo = getPaginationInfo();
                  if (pInfo.current !== pageNum && pInfo.nextBtn) {
                    for (let p = pInfo.current; p < pageNum; p++) {
                      const np = getPaginationInfo();
                      if (!np.nextBtn) break;
                      np.nextBtn.click();
                      await waitFor(() => getPaginationInfo().current === p + 1, 6000, 80);
                      await sleep(300);
                    }
                  }
                }
              } catch (_) {}
              liveTr = (await waitFor(findTargetRow, 3000, 80)) || (await scrollSweepForRow());
            }
            if (!liveTr) {
              c.errors++;
              setTreeArticleStatus(folder, treeK, target.title || target.articleId, 'error');
              addActionLog('⚠️', `Row not found in list: ${target.articleId || target.title}`, '#b91c1c');
              renderLiveTree(false);
              continue;
            }
            const rowMeta = parseArticleRowMetadata(liveTr);
            const label = rowMeta.articleId ? `${rowMeta.articleId} — ${rowMeta.title}` : rowMeta.title;

            folder.currentArticle = `${modeLabel}: ${rowMeta.title}`;
            setTreeArticleStatus(folder, treeK, rowMeta.title, 'active');
            renderLiveTree(true);
            ui.actStatus.textContent = `${modeLabel}: ${rowMeta.title} (${rIdx + 1}/${pageTargets.length})`;
            try {
              await openArticleForAction(rowMeta);
              await waitFor(
                () => Boolean(findVisibleButton('Check-In') || findVisibleButton('Publish') || findVisibleButton('Edit')),
                2500,
                80
              );
              const hdr = getOpenArticleHeaderLabels();
              const hasCheckInBtn = Boolean(findVisibleButton('Check-In'));
              const hasPublishBtn = Boolean(findVisibleButton('Publish'));
              const isLockedArticle = Boolean(rowMeta.isCheckedOut || hasCheckInBtn);
              let didAny = false;

              if (activeMode === 'checkin') {
                if (hdr.isDraft && !isLockedArticle) {
                  c.skipped++;
                  didAny = true;
                  setTreeArticleStatus(folder, treeK, rowMeta.title, 'skipped');
                  addActionLog('⏭️', `Skipped (DRAFT): ${label}`, '#6b7280');
                } else {
                  let res = await performCheckIn();
                  if (res === 'skipped') { await sleep(800); res = await performCheckIn(); }
                  if (res === 'done') { c.checkedIn++; folder.articleCount++; didAny = true; setTreeArticleStatus(folder, treeK, rowMeta.title, 'done'); addActionLog('✅', `Checked In: ${label}`, '#0369a1'); }
                }
              } else {
                if (hdr.isPublishedOrLive && !isLockedArticle && !hasPublishBtn) {
                  c.skipped++;
                  didAny = true;
                  setTreeArticleStatus(folder, treeK, rowMeta.title, 'skipped');
                  addActionLog('⏭️', `Skipped (${hdr.fullTxt || 'Published/LIVE'}): ${label}`, '#6b7280');
                } else {
                  let res = await performPublish();
                  if (res === 'skipped') { await sleep(800); res = await performPublish(); }
                  if (res === 'done') { c.published++; folder.articleCount++; didAny = true; setTreeArticleStatus(folder, treeK, rowMeta.title, 'done'); addActionLog('✅', `Published: ${label}`, '#047857'); }
                  else if (res === 'error') { c.errors++; didAny = true; setTreeArticleStatus(folder, treeK, rowMeta.title, 'error'); addActionLog('⚠️', `Publish failed: ${label}`, '#b91c1c'); }
                }
              }

              if (!didAny) {
                c.skipped++;
                setTreeArticleStatus(folder, treeK, rowMeta.title, 'skipped');
                addActionLog('⏭️', `Skipped (no button found): ${label}`, '#6b7280');
              }
              actionState.doneKeys.add(artKey);
            } catch (err) {
              c.errors++;
              setTreeArticleStatus(folder, treeK, rowMeta.title, 'error');
              addActionLog('⚠️', `Error on ${label}: ${err.message || err}`, '#b91c1c');
            }
            renderLiveTree(false);
            updateActionStatsUI();
            const frac = (fIdx + (rIdx + 1) / Math.max(1, pageTargets.length)) / Math.max(1, folders.length);
            setTabProgress('actions', Math.min(99, Math.round(frac * 100)));
          }

          if (pageNum < totalPages && !state.stopRequested) {
            const nextPag = getPaginationInfo();
            if (nextPag.nextBtn) {
              const targetPage = pageNum + 1;
              nextPag.nextBtn.click();
              await waitFor(() => getPaginationInfo().current === targetPage, 8000);
              await sleep(500);
            } else break;
          }
        } while (pageNum < totalPages && !state.stopRequested);

        if (state.stopRequested) {
          folder.status = 'pending';
          folder.currentArticle = '';
          actionState.resumeIndex = fIdx;
          renderLiveTree(false);
          break;
        }
        folder.status = 'done';
        folder.currentArticle = '';
        state.stats.foldersDone = fIdx + 1;
        actionState.resumeIndex = fIdx + 1;
        renderLiveTree(false);
      }

      const elapsed = formatDuration(getRunElapsedMs('actions'));
      if (state.stopRequested && actionState.resumeIndex < actionState.folders.length) {
        actionState.stoppedMidRun = true;
        setActionStatus(`⏸ Stopped at folder ${actionState.resumeIndex}/${actionState.folders.length} · Published: ${c.published} · Checked-In: ${c.checkedIn} · Skipped: ${c.skipped} · Errors: ${c.errors}`, 'warn');
      } else {
        actionState.stoppedMidRun = false;
        setTabProgress('actions', 100);
        const hasIssues = c.errors > 0;
        setActionStatus(
          `${hasIssues ? '⚠️' : '✅'} Done in ${elapsed}! Published: ${c.published} · Checked-In: ${c.checkedIn} · Skipped: ${c.skipped} · Errors: ${c.errors}`,
          hasIssues ? 'warn' : 'done'
        );
      }
    } catch (err) {
      setActionStatus(`⚠️ Error: ${err.message || err}`, 'error');
    } finally {
      pauseRunTimer('actions');
      state.running = false;
      state.paused = false;
      activeRunTab = '';
      renderTabRunIndicators();
      updateHeaderProgress();
      updateButtons();
      updateActionButtons();
      updateUploadButtons();
    }
  }

  // ---------- Upload & Apply Excel (.xlsx) ----------
  const uploadState = {
    fileName: '',
    rows: [],
    byId: new Map(),
    byFolderTitle: new Map(),
    mismatches: [],
    stoppedMidRun: false,
    startedAt: 0,
    folders: [],
    resumeIndex: 0,
    doneKeys: new Set(),
    logEntries: [],
    counts: { updated: 0, unchanged: 0, notInExcel: 0, errors: 0 },
  };

  function colLettersToIdx(ref) {
    const letters = (ref || '').replace(/[^A-Za-z]/g, '').toUpperCase();
    let n = 0;
    for (let i = 0; i < letters.length; i++) n = n * 26 + (letters.charCodeAt(i) - 64);
    return n - 1;
  }

  async function readZipEntryText(bytes, dv, entry) {
    const off = entry.localOff;
    if (dv.getUint32(off, true) !== 0x04034b50) throw new Error('Invalid ZIP entry header');
    const nameLen = dv.getUint16(off + 26, true);
    const extraLen = dv.getUint16(off + 28, true);
    const start = off + 30 + nameLen + extraLen;
    const slice = bytes.subarray(start, start + entry.compSize);
    if (entry.method === 0) {
      return new TextDecoder('utf-8').decode(slice);
    }
    if (entry.method === 8) {
      if (typeof DecompressionStream === 'undefined') {
        throw new Error('Browser does not support DecompressionStream for compressed .xlsx files.');
      }
      const ds = new DecompressionStream('deflate-raw');
      const stream = new Blob([slice]).stream().pipeThrough(ds);
      return await new Response(stream).text();
    }
    throw new Error(`Unsupported ZIP compression method: ${entry.method}`);
  }

  async function parseXlsxBuffer(arrayBuffer) {
    const bytes = new Uint8Array(arrayBuffer);
    const dv = new DataView(arrayBuffer);
    let eocd = -1;
    const minPos = Math.max(0, bytes.length - 65557);
    for (let i = bytes.length - 22; i >= minPos; i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd === -1) throw new Error('Not a valid .xlsx (ZIP) file.');

    const cdCount = dv.getUint16(eocd + 10, true);
    const cdOffset = dv.getUint32(eocd + 16, true);
    const dec = new TextDecoder('utf-8');
    const entries = new Map();
    let p = cdOffset;
    for (let i = 0; i < cdCount; i++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const method = dv.getUint16(p + 10, true);
      const compSize = dv.getUint32(p + 20, true);
      const nameLen = dv.getUint16(p + 28, true);
      const extraLen = dv.getUint16(p + 30, true);
      const commentLen = dv.getUint16(p + 32, true);
      const localOff = dv.getUint32(p + 42, true);
      const name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen));
      entries.set(name, { name, method, compSize, localOff });
      p += 46 + nameLen + extraLen + commentLen;
    }

    const parser = new DOMParser();
    const parseXml = (txt) => parser.parseFromString(txt, 'application/xml');

    // Shared strings
    const sharedStrings = [];
    if (entries.has('xl/sharedStrings.xml')) {
      const ssDoc = parseXml(await readZipEntryText(bytes, dv, entries.get('xl/sharedStrings.xml')));
      const sis = ssDoc.getElementsByTagName('si');
      for (let i = 0; i < sis.length; i++) {
        const ts = sis[i].getElementsByTagName('t');
        let s = '';
        for (let j = 0; j < ts.length; j++) s += ts[j].textContent || '';
        sharedStrings.push(s);
      }
    }

    // Locate Articles worksheet
    let sheetPath = 'xl/worksheets/sheet1.xml';
    if (entries.has('xl/workbook.xml') && entries.has('xl/_rels/workbook.xml.rels')) {
      const wbDoc = parseXml(await readZipEntryText(bytes, dv, entries.get('xl/workbook.xml')));
      const relDoc = parseXml(await readZipEntryText(bytes, dv, entries.get('xl/_rels/workbook.xml.rels')));
      const relMap = new Map();
      const rels = relDoc.getElementsByTagName('Relationship');
      for (let i = 0; i < rels.length; i++) {
        relMap.set(rels[i].getAttribute('Id'), rels[i].getAttribute('Target'));
      }
      const sheets = wbDoc.getElementsByTagName('sheet');
      let chosen = sheets[0] || null;
      for (let i = 0; i < sheets.length; i++) {
        if ((sheets[i].getAttribute('name') || '').trim().toLowerCase() === 'articles') {
          chosen = sheets[i];
          break;
        }
      }
      if (chosen) {
        const rid = chosen.getAttribute('r:id') || chosen.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
        let target = (relMap.get(rid) || '').replace(/^\/+/, '');
        if (target && !target.startsWith('xl/')) target = 'xl/' + target;
        if (target && entries.has(target)) sheetPath = target;
      }
    }
    if (!entries.has(sheetPath)) throw new Error('Could not find Articles worksheet in .xlsx file.');

    const wsDoc = parseXml(await readZipEntryText(bytes, dv, entries.get(sheetPath)));
    const rowEls = wsDoc.getElementsByTagName('row');
    const matrix = [];
    for (let i = 0; i < rowEls.length; i++) {
      const cells = rowEls[i].getElementsByTagName('c');
      const rowMap = {};
      for (let j = 0; j < cells.length; j++) {
        const c = cells[j];
        const idx = colLettersToIdx(c.getAttribute('r'));
        const t = c.getAttribute('t') || '';
        let val = '';
        if (t === 's') {
          const vEl = c.getElementsByTagName('v')[0];
          if (vEl && vEl.textContent !== '') val = sharedStrings[parseInt(vEl.textContent, 10)] || '';
        } else if (t === 'inlineStr') {
          const ts = c.getElementsByTagName('t');
          for (let k = 0; k < ts.length; k++) val += ts[k].textContent || '';
        } else {
          const vEl = c.getElementsByTagName('v')[0];
          if (vEl) val = vEl.textContent || '';
        }
        rowMap[idx] = val;
      }
      matrix.push(rowMap);
    }
    if (matrix.length < 2) throw new Error('Articles sheet has no data rows.');

    const headerRow = matrix[0];
    const colByName = {};
    for (const k of Object.keys(headerRow)) {
      colByName[cleanText(headerRow[k]).toLowerCase()] = Number(k);
    }
    const colId = colByName['article id'];
    const colName = colByName['article title'] !== undefined ? colByName['article title'] : colByName['article name'];
    const colFolder = colByName['folder path'];
    const colRec = colByName['record type'];
    const colHtml = colByName['body html'];
    const colText = colByName['body text'];
    if (colHtml === undefined) {
      throw new Error('Missing "Body HTML" column in Articles sheet.');
    }

    const parsed = [];
    for (let r = 1; r < matrix.length; r++) {
      const row = matrix[r];
      const recType = colRec !== undefined ? cleanText(row[colRec] || '') : 'Article';
      if (recType.toLowerCase() === 'empty folder') continue;
      const articleId = colId !== undefined ? cleanText(row[colId] || '') : '';
      const title = colName !== undefined ? cleanText(row[colName] || '') : '';
      const folderPath = colFolder !== undefined ? cleanText(row[colFolder] || '') : '';
      const bodyHtml = String(row[colHtml] || '').trim();
      const bodyText = colText !== undefined ? String(row[colText] || '').trim() : '';
      if (!articleId && !title) continue;
      parsed.push({ articleId, title, folderPath, bodyHtml, bodyText });
    }
    return parsed;
  }

  function htmlToPlainNormalized(htmlStr) {
    const cleaned = String(htmlStr || '')
      .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<[^>]+>/g, ' ');
    const ta = document.createElement('textarea');
    ta.innerHTML = cleaned;
    return cleanText(ta.value);
  }

  function normalizeHtmlForCompare(htmlStr) {
    const tmp = document.createElement('div');
    tmp.innerHTML = String(htmlStr || '');
    const dropAttrs = new Set(['contenteditable', 'spellcheck', 'tabindex', 'draggable']);
    const walk = (el) => {
      if (el.nodeType !== 1) return;
      const attrs = Array.from(el.attributes);
      const kept = [];
      for (const a of attrs) {
        const name = a.name.toLowerCase();
        el.removeAttribute(a.name);
        if (name.startsWith('data-cke-') || dropAttrs.has(name)) continue;
        let val = a.value;
        if (name === 'style') {
          val = val
            .split(';')
            .map((p) => p.trim())
            .filter(Boolean)
            .map((p) => {
              const i = p.indexOf(':');
              return i === -1 ? p.toLowerCase() : `${p.slice(0, i).trim().toLowerCase()}:${p.slice(i + 1).trim().replace(/\s+/g, ' ')}`;
            })
            .sort()
            .join(';');
          if (!val) continue;
        } else if (name === 'class') {
          val = val.trim().split(/\s+/).filter((c) => c && !c.toLowerCase().startsWith('cke_')).sort().join(' ');
          if (!val) continue;
        }
        kept.push([name, val]);
      }
      kept.sort((a, b) => a[0].localeCompare(b[0]));
      for (const [k, v] of kept) el.setAttribute(k, v);
      for (const ch of el.children) walk(ch);
    };
    for (const ch of tmp.children) walk(ch);
    return (tmp.innerHTML || '')
      .replace(/[\u200b\u200c\u200d\ufeff]/g, '')
      .replace(/\r\n/g, '\n')
      .replace(/\u00a0/g, '&nbsp;')
      .replace(/>\s+</g, '><')
      .replace(/\s+/g, ' ')
      .replace(/(?:<p>(?:&nbsp;|<br\s*\/?>|\s)*<\/p>|<br\s*\/?>)+$/gi, '')
      .trim();
  }

  async function setArticleTitle(newTitle) {
    const want = cleanText(newTitle);
    if (!want) return false;
    let input = document.querySelector(
      'input[data-testid*="article-name" i], input[data-testid*="article-title" i], .article-name-component input, input.article-name-input'
    );
    if (!isElVisible(input)) {
      const span = document.querySelector('.article-name-component_input-span');
      if (span) {
        span.click();
        await sleep(200);
        input = document.querySelector(
          'input[data-testid*="article-name" i], input[data-testid*="article-title" i], .article-name-component input, input.article-name-input'
        );
      }
    }
    if (isElVisible(input)) {
      setReactInputValue(input, want);
      input.dispatchEvent(new Event('blur', { bubbles: true }));
      await sleep(180);
      return true;
    }
    return false;
  }

  function addUploadLog(icon, text, color = '#334155') {
    const darkMap = { '#0369a1': '#0369a1', '#047857': '#047857', '#b91c1c': '#be123c', '#6b7280': '#475569', '#4f46e5': '#2563eb', '#374151': '#334155' };
    const row = document.createElement('div');
    row.style.cssText = `display:flex;gap:6px;align-items:flex-start;color:${darkMap[color] || color};line-height:1.35;word-break:break-word;`;
    row.innerHTML = `<span style="display:inline-flex;margin-top:1px;flex-shrink:0;">${logIconHtml(icon)}</span><span>${escapeHtml(text)}</span>`;
    enhanceLogRowWithArticleJump(row, text);
    ui.upLog.appendChild(row);
    if (ui.upLog.__smartScrollAfterAppend) ui.upLog.__smartScrollAfterAppend(); else ui.upLog.scrollTop = ui.upLog.scrollHeight;
    uploadState.logEntries.push({ time: new Date().toISOString(), status: icon, text });
  }

  function setUploadStatus(msg, tone = 'info') {
    ui.upStatus.textContent = msg;
    if (tone === 'done') {
      ui.upStatus.style.cssText = 'font-size:12px;font-weight:700;line-height:1.4;padding:8px 10px;border-radius:9px;background:#ecfdf5;border:1px solid #34d399;color:#047857;';
    } else if (tone === 'warn') {
      ui.upStatus.style.cssText = 'font-size:12px;font-weight:700;line-height:1.4;padding:8px 10px;border-radius:9px;background:#fffbeb;border:1px solid #f59e0b;color:#b45309;';
    } else if (tone === 'error') {
      ui.upStatus.style.cssText = 'font-size:12px;font-weight:700;line-height:1.4;padding:8px 10px;border-radius:9px;background:#fff1f2;border:1px solid #fb7185;color:#be123c;';
    } else {
      ui.upStatus.style.cssText = 'font-size:11.5px;font-weight:400;line-height:1.4;padding:0;border:none;background:transparent;color:#334155;';
    }
  }

  function updateUploadStatsUI() {
    const c = uploadState.counts;
    if (ui.uUpd) ui.uUpd.textContent = String(c.updated);
    if (ui.uUnch) ui.uUnch.textContent = String(c.unchanged);
    if (ui.uMiss) ui.uMiss.textContent = String(c.notInExcel);
    if (ui.uErr) ui.uErr.textContent = String(c.errors);
  }

  function updateUploadButtons() {
    const busy = state.running;
    const hasFile = uploadState.rows.length > 0;
    const canResume = !busy && uploadState.stoppedMidRun && uploadState.resumeIndex < uploadState.folders.length;
    if (ui.liveDot) ui.liveDot.style.display = busy ? 'inline-block' : 'none';
    ui.upPick.disabled = busy;
    ui.upPick.style.opacity = busy ? '0.45' : '1';
    const runningHere = busy && activeRunTab === 'upload';
    ui.upApply.disabled = busy || !hasFile;
    ui.upApply.style.opacity = runningHere ? '0.94' : ((busy || !hasFile) ? '0.45' : '1');
    ui.upApply.style.boxShadow = runningHere ? '0 0 0 2.5px rgba(37,99,235,0.35)' : '';
    ui.upApply.innerHTML = runningHere
      ? `${state.paused ? SVG.apply : SVG.spinWhite}<span>${state.paused ? 'Update (Paused)' : 'Updating eGain...'}</span>`
      : `${SVG.apply}<span>${canResume ? 'Resume Update' : 'Apply Excel'}</span>`;
    ui.upApply.className = canResume ? 'egs-btn egs-btn-emerald' : 'egs-btn egs-btn-primary';
    ui.upReset.style.display = canResume ? 'inline-flex' : 'none';
    ui.upPause.disabled = !busy;
    ui.upPause.style.opacity = busy ? '1' : '0.45';
    ui.upPause.textContent = state.paused ? 'Resume' : 'Pause';
    ui.upStop.disabled = !busy;
    ui.upStop.style.opacity = busy ? '1' : '0.45';
    if (ui.upExportLog) ui.upExportLog.style.display = (!busy && uploadState.logEntries.length > 0) ? 'inline-flex' : 'none';
  }

  function findSaveButton() {
    const byTestId = document.querySelector('[data-testid="button-article-content-save"], [data-testid="button-article-save"]');
    if (isElVisible(byTestId)) return byTestId;
    return findVisibleButton('Save');
  }

  async function setEditorBodyHtml(newHtml) {
    // Wait for editor surface (WYSIWYG editable iframe or Source textarea)
    await waitFor(() => {
      const f = document.querySelector('iframe.cke_wysiwyg_frame');
      if (f && f.contentDocument && f.contentDocument.body && f.contentDocument.body.getAttribute('contenteditable') === 'true') return true;
      return Boolean(document.querySelector('textarea.cke_source'));
    }, 8000, 80);

    // Tier 1: CKEditor 4 JS API (cleanest — updates model & fires change)
    try {
      const cke = window.CKEDITOR;
      if (cke && cke.instances) {
        const insts = Object.values(cke.instances).filter((inst) => inst && !inst.readOnly);
        if (insts.length > 0) {
          const iframe = document.querySelector('iframe.cke_wysiwyg_frame');
          const iframeTitle = iframe ? (iframe.getAttribute('title') || '') : '';
          const inst = insts.find((it) => it.name && iframeTitle.includes(it.name)) || insts[0];
          await new Promise((resolve) => {
            let done = false;
            const finish = () => { if (!done) { done = true; resolve(); } };
            inst.setData(newHtml, {
              callback: () => {
                try {
                  inst.updateElement();
                  inst.fire('change');
                  const docBody = inst.document && inst.document.$ && inst.document.$.body;
                  if (docBody) {
                    docBody.dispatchEvent(new Event('input', { bubbles: true }));
                    docBody.dispatchEvent(new Event('change', { bubbles: true }));
                  }
                } catch (_) {}
                finish();
              },
            });
            setTimeout(finish, 1000);
          });
          await sleep(180);
          return 'ckeditor-api';
        }
      }
    } catch (_) {}

    // Tier 2: CKEditor Source mode toggle
    const sourceBtn = document.querySelector('a.cke_button__source, [role="button"][title="Source"], [role="button"][aria-label="Source"]');
    if (isElVisible(sourceBtn)) {
      let ta = document.querySelector('textarea.cke_source');
      let toggled = false;
      if (!ta) {
        sourceBtn.click();
        ta = await waitFor(() => document.querySelector('textarea.cke_source'), 4000, 60);
        toggled = Boolean(ta);
      }
      if (ta) {
        setReactInputValue(ta, newHtml);
        ta.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true }));
        await sleep(150);
        if (toggled) {
          sourceBtn.click();
          await waitFor(() => Boolean(document.querySelector('iframe.cke_wysiwyg_frame')), 4000, 60);
          await sleep(200);
        }
        return 'source-mode';
      }
    }

    // Tier 3: Direct editable iframe DOM fallback
    const iframe = document.querySelector('iframe.cke_wysiwyg_frame');
    if (iframe && iframe.contentDocument && iframe.contentDocument.body) {
      const body = iframe.contentDocument.body;
      body.innerHTML = newHtml;
      body.dispatchEvent(new Event('input', { bubbles: true }));
      body.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true }));
      body.dispatchEvent(new Event('change', { bubbles: true }));
      body.dispatchEvent(new Event('blur', { bubbles: true }));
      await sleep(250);
      return 'iframe-dom';
    }
    throw new Error('Could not access CKEditor in Edit mode.');
  }

  async function performSave() {
    const isEnabled = (b) => b && !b.disabled && b.getAttribute('aria-disabled') !== 'true' && !b.classList.contains('disabled');
    let saveBtn = findSaveButton();
    if (!saveBtn) return false;
    if (!isEnabled(saveBtn)) {
      // Wait briefly for CKEditor/React dirty state to enable Save; nudge once if still disabled
      await waitFor(() => isEnabled(findSaveButton()), 600, 80);
      saveBtn = findSaveButton();
      if (saveBtn && !isEnabled(saveBtn)) {
        try {
          const cke = window.CKEDITOR;
          if (cke && cke.instances) {
            for (const inst of Object.values(cke.instances)) {
              if (inst && !inst.readOnly) {
                try { inst.updateElement(); inst.fire('change'); } catch (_) {}
                const docBody = inst.document && inst.document.$ && inst.document.$.body;
                if (docBody) docBody.dispatchEvent(new Event('input', { bubbles: true }));
              }
            }
          }
        } catch (_) {}
        await waitFor(() => isEnabled(findSaveButton()), 1400, 80);
        saveBtn = findSaveButton();
      }
    }
    if (!saveBtn) return false;
    const t0 = performance.now();
    saveBtn.click();
    await waitForApiSettle(t0, [], 350, 3500);
    await sleep(220);
    return true;
  }

  function findExcelRowForArticle(rowMeta, folderPath) {
    if (rowMeta.articleId) {
      const hit = uploadState.byId.get(rowMeta.articleId.toLowerCase());
      if (hit) return hit;
    }
    const key = `${cleanText(folderPath).toLowerCase()}::${cleanText(rowMeta.title).toLowerCase()}`;
    return uploadState.byFolderTitle.get(key) || null;
  }

  async function runUploadApply(resume = false, dryRun = false) {
    if (state.running || uploadState.rows.length === 0) return;
    const canResume = !dryRun && resume && uploadState.stoppedMidRun && uploadState.folders.length > 0 && uploadState.resumeIndex < uploadState.folders.length;
    const rootTr = getSelectedFolderRow();
    if (!canResume && !rootTr) {
      setUploadStatus('Please click a target folder in eGain first.', 'error');
      return;
    }
    const includeSub = true;
    const onlyChanged = true;
    const updateTitle = true;
    const postMode = ui.upMode.value; // 'checkin' | 'publish' | 'save'
    const postLabel = dryRun ? 'Dry-Run Preview (read-only)' : (postMode === 'publish' ? 'Save & Publish' : postMode === 'save' ? 'Save Only (keep Checked Out)' : 'Save & Check-In');
    const rootPath = rootTr ? (computeFolderPath(rootTr) || getFolderInfo(rootTr).name) : '';

    const savedUploadPath = (uploadState.folders && uploadState.folders[0] && uploadState.folders[0].path) || '';
    if (!dryRun && postMode === 'publish' && (/\bZzz Archive\b/i.test(rootPath) || (canResume && /\bZzz Archive\b/i.test(savedUploadPath)))) {
      setUploadStatus('🛑 SAFETY STOP: Publishing inside Zzz Archive is permanently disabled. Switch to "Save & Check-In".', 'error');
      return;
    }

    if (!canResume) {
      if (!dryRun) {
        const warnLine = uploadState.mismatches.length > 0
          ? `\n\n⚠️ Note: ${uploadState.mismatches.length} article(s) in Excel have Body Text ≠ Body HTML (ePilot applies Body HTML).`
          : '';
        if (!window.confirm(
          `ePilot: Apply "${uploadState.fileName}" (${uploadState.rows.length} articles) to:\n\n${rootPath}${includeSub ? ' (and all subfolders)' : ' (this folder only)'}\n\nMode: ${postLabel}\nSkip unchanged: ${onlyChanged ? 'Yes' : 'No'}\nUpdate titles: ${updateTitle ? 'Yes' : 'No'}${warnLine}\n\nClick OK to proceed.`
        )) {
          return;
        }
      }
      uploadState.stoppedMidRun = false;
      uploadState.startedAt = Date.now();
      uploadState.folders = [];
      uploadState.resumeIndex = 0;
      uploadState.doneKeys = new Set();
      uploadState.logEntries = [];
      uploadState.counts = { updated: 0, unchanged: 0, notInExcel: 0, errors: 0 };
      updateUploadStatsUI();
      setTabProgress('upload', 0);
      ui.upLog.innerHTML = '';
      if (ui.upExportLog) ui.upExportLog.style.display = 'none';
      setUploadStatus(dryRun ? 'Preparing dry-run preview...' : 'Preparing folder tree...', 'info');
    } else {
      uploadState.stoppedMidRun = false;
      setUploadStatus(`Resuming update from folder ${uploadState.resumeIndex + 1}/${uploadState.folders.length}...`, 'info');
    }

    state.running = true;
    state.paused = false;
    state.stopRequested = false;
    activeRunTab = 'upload';
    startRunTimer('upload', canResume);
    renderTabRunIndicators();
    updateButtons();
    updateActionButtons();
    updateUploadButtons();

    const c = uploadState.counts;

    try {
      const folders = canResume
        ? uploadState.folders
        : (includeSub
            ? await expandSubtree(rootTr)
            : [{
                name: getFolderInfo(rootTr).name,
                level: getFolderInfo(rootTr).level,
                relativeDepth: 0,
                path: rootPath,
                folderId: getFolderInfo(rootTr).folderId || parseFolderIdFromUrl(),
                isLeaf: getFolderInfo(rootTr).expandState === 'Leaf',
                articleCount: 0,
                status: 'pending',
                currentArticle: '',
              }]);
      uploadState.folders = folders;
      state.folders = folders;
      state.stats.foldersTotal = folders.length;
      if (!canResume) state.stats.foldersDone = 0;
      renderLiveTree(true);

      const erroredKeys = new Set();
      const upApiReady = await probeEgainApi(folders[0] && folders[0].folderId, rootTr);

      const processFolderArticles = async (folder, onlyIdsSet = null, fIdxForBar = -1) => {
        // REST API pre-filter: skip empty folders, not-in-Excel articles, and unchanged articles in ~150ms without UI clicks!
        if (upApiReady && !onlyIdsSet && folder.folderId) {
          try {
            const apiArts = await apiListArticlesInFolder(folder.folderId);
            folder.articleTotal = apiArts.length;
            folder.treeArticles = apiArts.map((a) => {
              const v0 = a.versions && Array.isArray(a.versions.version) ? a.versions.version[0] : {};
              const altId = extractAltIdFromApiArticle(a);
              const title = cleanText((v0 && v0.name) || a.name || altId || 'Untitled');
              return { key: altId || title, title, status: 'pending' };
            });
            let needsUiCount = 0;
            for (const a of apiArts) {
              if (state.stopRequested) break;
              const v0 = a.versions && Array.isArray(a.versions.version) ? a.versions.version[0] : {};
              const numericId = String(a.id || '');
              const altId = extractAltIdFromApiArticle(a);
              const title = cleanText((v0 && v0.name) || a.name || altId || 'Untitled');
              const target = { articleId: altId, title };
              const artKey = (altId || `${folder.folderId}::${title}`).toLowerCase();
              const label = altId ? `${altId} — ${title}` : title;
              if (uploadState.doneKeys.has(artKey)) continue;
              const excelRow = findExcelRowForArticle(target, folder.path);
              if (!excelRow) {
                c.notInExcel++;
                uploadState.doneKeys.add(artKey);
                setTreeArticleStatus(folder, altId || title, title, 'skipped');
                addUploadLog('⏭️', `Not in Excel (API): ${label}`, '#6b7280');
                continue;
              }
              if (onlyChanged) {
                const detailData = await egainApiGet(`/system/ws/v20/internal/kb/article/${encodeURIComponent(numericId || altId)}/latest?$attribute=all&$lang=en-us&expandMacros=no`);
                const dArt = Array.isArray(detailData.article) ? detailData.article[0] : (detailData.article || {});
                const dVer = dArt && dArt.versions && Array.isArray(dArt.versions.version) ? dArt.versions.version[0] : {};
                const curHtml = String((dVer && dVer.content) || '').trim();
                const htmlChanged = normalizeHtmlForCompare(curHtml) !== normalizeHtmlForCompare(excelRow.bodyHtml);
                const titleChanged = updateTitle && excelRow.title && cleanText(excelRow.title) !== cleanText(title);
                if (!htmlChanged && !titleChanged) {
                  c.unchanged++;
                  folder.articleCount++;
                  uploadState.doneKeys.add(artKey);
                  setTreeArticleStatus(folder, altId || title, title, 'skipped');
                  addUploadLog('⏭️', `Unchanged (API): ${label}`, '#6b7280');
                  continue;
                }
              }
              needsUiCount++;
            }
            updateUploadStatsUI();
            renderLiveTree(false);
            if (!state.stopRequested && needsUiCount === 0) return;
          } catch (_) {}
        }

        await selectFolderAndWait(folder);

        // If Excel expects articles in this folder but the list looks momentarily empty, wait & retry once
        const expectedInFolder = uploadState.rows.filter(
          (r) => r.folderPath && cleanText(r.folderPath).toLowerCase() === cleanText(folder.path).toLowerCase()
        );
        if (isArticleListEmpty() && expectedInFolder.length > 0) {
          await waitFor(() => getArticleRows().length > 0, 4500, 100);
        }
        if (isArticleListEmpty()) return;

        const findRowWithScroll = async (target) => {
          const matchRow = () => getArticleRows().find((tr) => {
            const m = parseArticleRowMetadata(tr);
            return (target.articleId && m.articleId === target.articleId) || m.title === target.title;
          });
          let liveTr = await waitFor(matchRow, 3500, 100);
          if (liveTr) return liveTr;
          const listWrap = document.querySelector('div.article_list_css');
          if (listWrap) {
            for (const pos of [0, Math.floor(listWrap.scrollHeight / 2), listWrap.scrollHeight]) {
              listWrap.scrollTop = pos;
              await sleep(200);
              liveTr = matchRow();
              if (liveTr) return liveTr;
            }
            listWrap.scrollTop = 0;
          }
          return await waitFor(matchRow, 2500, 100);
        };

        let pageNum = 1, totalPages = 1;
        do {
          if (state.stopRequested) break;
          await waitWhilePaused();
          if (state.stopRequested) break;
          const pag = getPaginationInfo();
          pageNum = pag.current;
          totalPages = pag.total;

          const pageTargets = getArticleRows()
            .map((tr) => parseArticleRowMetadata(tr))
            .filter((m) => m.title || m.articleId);
          folder.articleTotal = pageNum === 1 ? pageTargets.length : (folder.articleTotal || 0) + pageTargets.length;
          renderLiveTree(false);

          const deferred = [];
          const runTarget = async (target, idx, total, isRetry) => {
            const artKey = (target.articleId || `${folder.folderId}::${target.title}`).toLowerCase();
            if (uploadState.doneKeys.has(artKey)) return;
            if (onlyIdsSet && target.articleId && !onlyIdsSet.has(target.articleId.toLowerCase())) return;

            const excelRow = findExcelRowForArticle(target, folder.path);
            const label = target.articleId ? `${target.articleId} — ${target.title}` : target.title;
            if (!excelRow) {
              c.notInExcel++;
              uploadState.doneKeys.add(artKey);
              addUploadLog('⏭️', `Not in Excel: ${label}`, '#6b7280');
              return;
            }

            let liveTr = await findRowWithScroll(target);
            if (!liveTr) {
              if (!isRetry) {
                deferred.push(target);
                return;
              }
              if (!erroredKeys.has(artKey)) { c.errors++; erroredKeys.add(artKey); }
              addUploadLog('⚠️', `Row not found in list: ${label}`, '#b91c1c');
              return;
            }

            const rowMeta = parseArticleRowMetadata(liveTr);
            folder.currentArticle = `Updating: ${rowMeta.title}`;
            renderLiveTree(false);
            setUploadStatus(`Checking ${rowMeta.title} (${idx + 1}/${total})...`, 'info');

            try {
              const liveDetail = await openAndExtractArticle(rowMeta);
              const bodyChanged = normalizeHtmlForCompare(liveDetail.bodyHtml) !== normalizeHtmlForCompare(excelRow.bodyHtml);
              const titleChanged = Boolean(updateTitle && excelRow.title && cleanText(excelRow.title) !== cleanText(rowMeta.title));
              if (onlyChanged && !bodyChanged && !titleChanged) {
                c.unchanged++;
                uploadState.doneKeys.add(artKey);
                if (erroredKeys.delete(artKey)) c.errors = Math.max(0, c.errors - 1);
                addUploadLog('⏭️', `Unchanged: ${label}`, '#6b7280');
                return;
              }

              if (dryRun) {
                c.updated++;
                folder.articleCount++;
                uploadState.doneKeys.add(artKey);
                const what = bodyChanged && titleChanged ? 'Body + Title' : titleChanged ? 'Title' : 'Body';
                addUploadLog('📝', `Would update (${what}): ${label}`, '#4f46e5');
                return;
              }

              setUploadStatus(`Editing ${rowMeta.title}...`, 'info');
              const targetBtn = postMode === 'publish' ? 'Publish' : 'Check-In';
              const readyBtn = await ensureEditModeFor(targetBtn);
              if (!readyBtn && !findSaveButton()) {
                if (!erroredKeys.has(artKey)) { c.errors++; erroredKeys.add(artKey); }
                addUploadLog('⚠️', `Could not enter Edit mode: ${label}`, '#b91c1c');
                return;
              }

              if (titleChanged) {
                await setArticleTitle(excelRow.title);
              }
              if (bodyChanged || !onlyChanged) {
                await setEditorBodyHtml(excelRow.bodyHtml);
              }
              await performSave();

              if (postMode === 'checkin') {
                let res = await performCheckIn();
                if (res === 'skipped') { await sleep(800); res = await performCheckIn(); }
                if (res === 'done') {
                  c.updated++;
                  folder.articleCount++;
                  uploadState.doneKeys.add(artKey);
                  if (erroredKeys.delete(artKey)) c.errors = Math.max(0, c.errors - 1);
                  addUploadLog('✅', `Updated & Checked In: ${label}`, '#0369a1');
                } else {
                  if (!erroredKeys.has(artKey)) { c.errors++; erroredKeys.add(artKey); }
                  addUploadLog('⚠️', `Saved, but Check-In failed: ${label}`, '#b91c1c');
                }
              } else if (postMode === 'publish') {
                let res = await performPublish();
                if (res === 'skipped') { await sleep(800); res = await performPublish(); }
                if (res === 'done') {
                  c.updated++;
                  folder.articleCount++;
                  uploadState.doneKeys.add(artKey);
                  if (erroredKeys.delete(artKey)) c.errors = Math.max(0, c.errors - 1);
                  addUploadLog('✅', `Updated & Published: ${label}`, '#047857');
                } else {
                  if (!erroredKeys.has(artKey)) { c.errors++; erroredKeys.add(artKey); }
                  addUploadLog('⚠️', `Saved, but Publish failed: ${label}`, '#b91c1c');
                }
              } else {
                c.updated++;
                folder.articleCount++;
                uploadState.doneKeys.add(artKey);
                if (erroredKeys.delete(artKey)) c.errors = Math.max(0, c.errors - 1);
                addUploadLog('✅', `Updated & Saved (Checked Out): ${label}`, '#0369a1');
              }
            } catch (err) {
              if (!erroredKeys.has(artKey)) { c.errors++; erroredKeys.add(artKey); }
              addUploadLog('⚠️', `Error on ${label}: ${err.message || err}`, '#b91c1c');
            }
          };

          for (let rIdx = 0; rIdx < pageTargets.length; rIdx++) {
            if (state.stopRequested) break;
            await waitWhilePaused();
            if (state.stopRequested) break;
            await runTarget(pageTargets[rIdx], rIdx, pageTargets.length, false);
            updateUploadStatsUI();
            if (fIdxForBar >= 0) {
              const frac = (fIdxForBar + (rIdx + 1) / Math.max(1, pageTargets.length)) / Math.max(1, folders.length);
              setTabProgress('upload', Math.min(99, Math.round(frac * 100)));
            }
          }
          // Force-reload folder once if any rows momentarily vanished after a sibling Check-In/Publish
          if (deferred.length > 0 && !state.stopRequested) {
            if (folders.length > 1) {
              const other = folders.find((x) => x !== folder);
              if (other) {
                await selectFolderAndWait(other);
                await selectFolderAndWait(folder);
              }
            } else {
              await sleep(600);
            }
            for (let dIdx = 0; dIdx < deferred.length; dIdx++) {
              if (state.stopRequested) break;
              await waitWhilePaused();
              if (state.stopRequested) break;
              await runTarget(deferred[dIdx], dIdx, deferred.length, true);
              updateUploadStatsUI();
            }
          }

          if (pageNum < totalPages && !state.stopRequested) {
            const nextPag = getPaginationInfo();
            if (nextPag.nextBtn) {
              const targetPage = pageNum + 1;
              nextPag.nextBtn.click();
              await waitFor(() => getPaginationInfo().current === targetPage, 8000);
              await sleep(400);
            } else break;
          }
        } while (pageNum < totalPages && !state.stopRequested);
      };

      for (let fIdx = canResume ? uploadState.resumeIndex : 0; fIdx < folders.length; fIdx++) {
        if (state.stopRequested) { uploadState.resumeIndex = fIdx; break; }
        await waitWhilePaused();
        if (state.stopRequested) { uploadState.resumeIndex = fIdx; break; }

        const folder = folders[fIdx];
        folder.status = 'scanning';
        folder.currentArticle = '';
        renderLiveTree(true);
        setTabProgress('upload', Math.round((fIdx / Math.max(1, folders.length)) * 100));
        setUploadStatus(`Folder ${fIdx + 1}/${folders.length}: ${folder.name}`, 'info');

        await processFolderArticles(folder, null, fIdx);

        if (state.stopRequested) {
          folder.status = 'pending';
          folder.currentArticle = '';
          uploadState.resumeIndex = fIdx;
          renderLiveTree(false);
          break;
        }
        folder.status = 'done';
        folder.currentArticle = '';
        state.stats.foldersDone = fIdx + 1;
        uploadState.resumeIndex = fIdx + 1;
        renderLiveTree(false);
      }

      // Automatic recovery pass: if any Excel articles in the scanned folders were missed, re-visit their folders once
      if (!state.stopRequested && includeSub) {
        const folderPathMap = new Map(folders.map((f) => [cleanText(f.path).toLowerCase(), f]));
        const missedByFolder = new Map();
        for (const r of uploadState.rows) {
          if (!r.articleId) continue;
          const idLow = r.articleId.toLowerCase();
          if (uploadState.doneKeys.has(idLow)) continue;
          const fObj = folderPathMap.get(cleanText(r.folderPath).toLowerCase());
          if (!fObj) continue;
          if (!missedByFolder.has(fObj)) missedByFolder.set(fObj, new Set());
          missedByFolder.get(fObj).add(idLow);
        }
        if (missedByFolder.size > 0) {
          setUploadStatus(`Recovering missed articles in ${missedByFolder.size} folder(s)...`, 'info');
          addUploadLog('🔄', `Auto-retrying missed articles across ${missedByFolder.size} folder(s)...`, '#0369a1');
          for (const [fObj, idsSet] of missedByFolder.entries()) {
            if (state.stopRequested) break;
            await waitWhilePaused();
            // Click a different folder first if fObj is currently selected so eGain forces a fresh list load
            const curSel = getSelectedFolderRow();
            const fRow = findLiveFolderRow(fObj);
            if (curSel && fRow && curSel === fRow && folders.length > 1) {
              const other = folders.find((x) => x !== fObj);
              if (other) await selectFolderAndWait(other);
            }
            await processFolderArticles(fObj, idsSet);
          }
        }
      }

      const elapsed = formatDuration(getRunElapsedMs('upload'));
      if (state.stopRequested && uploadState.resumeIndex < uploadState.folders.length) {
        uploadState.stoppedMidRun = true;
        setUploadStatus(
          `⏸ Stopped at folder ${uploadState.resumeIndex}/${uploadState.folders.length} · Updated: ${c.updated} · Unchanged: ${c.unchanged} · Not in Excel: ${c.notInExcel} · Errors: ${c.errors}`,
          'warn'
        );
      } else {
        uploadState.stoppedMidRun = false;
        setTabProgress('upload', 100);
        updateUploadStatsUI();
        const hasIssues = c.errors > 0;
        const doneLabel = dryRun ? `🔍 Preview done in ${elapsed}! Would update: ${c.updated}` : `${hasIssues ? '⚠️' : '✅'} Done in ${elapsed}! Updated: ${c.updated}`;
        setUploadStatus(
          `${doneLabel} · Unchanged: ${c.unchanged} · Not in Excel: ${c.notInExcel} · Errors: ${c.errors}`,
          hasIssues ? 'warn' : 'done'
        );
      }
    } catch (err) {
      setUploadStatus(`⚠️ Error: ${err.message || err}`, 'error');
    } finally {
      pauseRunTimer('upload');
      state.running = false;
      state.paused = false;
      activeRunTab = '';
      renderTabRunIndicators();
      updateHeaderProgress();
      updateButtons();
      updateActionButtons();
      updateUploadButtons();
    }
  }

  function setTreeArticleStatus(folder, key, title, status) {
    if (!folder) return;
    if (!folder.treeArticles) folder.treeArticles = [];
    const k = String(key || title || '');
    const hit = folder.treeArticles.find((a) => a.key === k);
    if (hit) {
      hit.status = status;
      if (title) hit.title = title;
    } else {
      folder.treeArticles.push({ key: k, title: title || k, status });
    }
  }

  let treeUserScrolled = false;
  let treeProgrammaticScroll = false;
  let treeHovered = false;
  const getTreeActiveTarget = () => {
    const direct = ui.treeList.querySelector('#egs-tr-art-active') || ui.treeList.querySelector('.egs-tr-head.is-active');
    if (direct) return direct;
    if (!state.running || !state.folders.length) return null;
    // If the active folder is hidden inside a collapsed ancestor, target its nearest visible ancestor
    const activeIdx = state.folders.findIndex((f) => f.status === 'scanning');
    if (activeIdx >= 0) {
      let curDepth = state.folders[activeIdx].relativeDepth || 0;
      for (let j = activeIdx - 1; j >= 0; j--) {
        const d = state.folders[j].relativeDepth || 0;
        if (d < curDepth) {
          const anc = ui.treeList.querySelector(`#egs-tr-${j} > .egs-tr-head`);
          if (anc) return anc;
          curDepth = d;
        }
      }
    }
    // Brief gap between finishing one folder and starting the next: keep targeting next pending or last done folder
    const nextPend = state.folders.findIndex((f) => f.status === 'pending');
    if (nextPend >= 0) {
      const el = ui.treeList.querySelector(`#egs-tr-${nextPend} > .egs-tr-head`);
      if (el) return el;
    }
    for (let j = state.folders.length - 1; j >= 0; j--) {
      if (state.folders[j].status === 'done') {
        const el = ui.treeList.querySelector(`#egs-tr-${j} > .egs-tr-head`);
        if (el) return el;
      }
    }
    return null;
  };
  const syncTreeJumpBtn = () => {
    if (!ui.treeJump) return;
    if (!state.running || ui.paneTree.style.display === 'none') {
      ui.treeJump.style.display = 'none';
      return;
    }
    const target = getTreeActiveTarget();
    if (!target) {
      ui.treeJump.style.display = 'none';
      return;
    }
    const lr = ui.treeList.getBoundingClientRect();
    if (lr.height <= 0) return;
    const tr = target.getBoundingClientRect();
    const above = tr.bottom < lr.top + 4;
    const below = tr.top > lr.bottom - 4;
    if (above || below) {
      ui.treeJump.innerHTML = above
        ? '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/></svg>'
        : '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><polyline points="19 12 12 19 5 12"/></svg>';
      ui.treeJump.title = above ? 'Scroll up to active item' : 'Scroll down to active item';
      ui.treeJump.style.display = 'inline-flex';
    } else {
      ui.treeJump.style.display = 'none';
    }
  };
  ui.treeList.addEventListener('mouseenter', () => { treeHovered = true; });
  ui.treeList.addEventListener('mouseleave', () => { treeHovered = false; });
  ui.treeList.addEventListener('wheel', () => { treeUserScrolled = true; syncTreeJumpBtn(); }, { passive: true });
  ui.treeList.addEventListener('touchstart', () => { treeUserScrolled = true; syncTreeJumpBtn(); }, { passive: true });
  ui.treeList.addEventListener('pointerdown', () => { treeUserScrolled = true; syncTreeJumpBtn(); }, { passive: true });
  ui.treeList.addEventListener('scroll', () => {
    if (!treeProgrammaticScroll) { treeUserScrolled = true; syncTreeJumpBtn(); }
  }, { passive: true });
  if (ui.treeJump) {
    ui.treeJump.addEventListener('click', () => {
      treeUserScrolled = false;
      // If active folder is hidden under a collapsed ancestor, expand its ancestors first
      const activeIdx = state.folders.findIndex((f) => f.status === 'scanning');
      if (activeIdx >= 0) {
        let expandedAny = false;
        let curDepth = state.folders[activeIdx].relativeDepth || 0;
        for (let j = activeIdx - 1; j >= 0; j--) {
          const d = state.folders[j].relativeDepth || 0;
          if (d < curDepth) {
            if (state.folders[j]._expanded === false) {
              state.folders[j]._expanded = true;
              expandedAny = true;
            }
            curDepth = d;
          }
        }
        if (expandedAny) renderLiveTree(false);
      }
      const target = getTreeActiveTarget();
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setTimeout(syncTreeJumpBtn, 280);
      } else {
        syncTreeJumpBtn();
      }
    });
  }

  let treeFilterMode = 'all';
  let treeAllCollapsed = false;
  let treeSearchQuery = '';
  const TR_SVG = {
    spin: '<svg class="egs-tr-spin" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#2563eb" stroke-width="2.6" stroke-linecap="round"><path d="M21 12a9 9 0 1 1-6.22-8.56"/></svg>',
    pass1: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" style="flex-shrink:0;"><circle cx="12" cy="12" r="9.5" fill="#eff6ff" stroke="#2563eb" stroke-width="2"/><path d="M8 12.5l2.5 2.5L16 9.5" stroke="#1d4ed8" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    done: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" style="flex-shrink:0;"><circle cx="12" cy="12" r="10.5" fill="#16a34a"/><path d="M7.8 12.4l2.7 2.7 5.8-5.8" stroke="#ffffff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    skip: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" style="flex-shrink:0;"><circle cx="12" cy="12" r="10" fill="#f1f5f9"/><path d="M9 8.5l4.5 3.5L9 15.5V8.5zM15.5 8.5v7" stroke="#64748b" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    err: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" style="flex-shrink:0;"><circle cx="12" cy="12" r="10" fill="#ffe4e6"/><path d="M12 8v5M12 16h.01" stroke="#dc2626" stroke-width="2.4" stroke-linecap="round"/></svg>',
    pend: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" style="flex-shrink:0;"><circle cx="12" cy="12" r="7" stroke="#cbd5e1" stroke-width="2"/></svg>',
    chevDown: '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;"><polyline points="6 9 12 15 18 9"/></svg>',
    chevRight: '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;"><polyline points="9 6 15 12 9 18"/></svg>',
    folder: '<svg width="13" height="13" viewBox="0 0 24 24" fill="#fef3c7" stroke="#d97706" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>',
    doc: '<svg width="12" height="12" viewBox="0 0 24 24" fill="#f8fafc" stroke="#64748b" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>',
  };
  const TR_FOLDER_PALETTE = [
    { fill: '#dbeafe', stroke: '#2563eb' }, // Level 0: Blue
    { fill: '#fef3c7', stroke: '#d97706' }, // Level 1: Amber
    { fill: '#ccfbf1', stroke: '#0d9488' }, // Level 2: Teal
    { fill: '#ede9fe', stroke: '#7c3aed' }, // Level 3: Violet
    { fill: '#ffe4e6', stroke: '#e11d48' }, // Level 4: Rose
    { fill: '#dcfce7', stroke: '#059669' }, // Level 5: Emerald
    { fill: '#e0f2fe', stroke: '#0284c7' }, // Level 6: Sky
  ];
  const treeFolderSvg = (depth) => {
    const p = TR_FOLDER_PALETTE[Math.max(0, depth || 0) % TR_FOLDER_PALETTE.length];
    return `<svg width="13" height="13" viewBox="0 0 24 24" fill="${p.fill}" stroke="${p.stroke}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>`;
  };

  if (ui.treeFilterAll) {
    ui.treeFilterAll.addEventListener('click', () => {
      treeFilterMode = 'all';
      ui.treeFilterAll.classList.add('is-on');
      ui.treeFilterErr.classList.remove('is-on');
      renderLiveTree(false);
    });
  }
  if (ui.treeFilterErr) {
    ui.treeFilterErr.addEventListener('click', () => {
      treeFilterMode = 'errors';
      ui.treeFilterErr.classList.add('is-on');
      ui.treeFilterAll.classList.remove('is-on');
      renderLiveTree(false);
    });
  }
  if (ui.treeToggleAll) {
    ui.treeToggleAll.addEventListener('click', () => {
      treeAllCollapsed = !treeAllCollapsed;
      for (let i = 0; i < state.folders.length; i++) {
        const f = state.folders[i];
        const hasSub = i + 1 < state.folders.length && (state.folders[i + 1].relativeDepth || 0) > (f.relativeDepth || 0);
        const hasArts = Boolean(f.treeArticles && f.treeArticles.length);
        if (hasSub || hasArts) {
          // Keep root folder (index 0) open on Collapse All so top-level sections remain visible
          f._expanded = (treeAllCollapsed && i === 0 && hasSub) ? true : !treeAllCollapsed;
        }
      }
      ui.treeToggleAll.textContent = treeAllCollapsed ? 'Expand' : 'Collapse';
      renderLiveTree(false);
    });
  }
  if (ui.treeSearchBtn && ui.treeSearchWrap && ui.treeSearchInput) {
    const syncSearchUI = () => {
      const open = ui.treeSearchWrap.style.display !== 'none';
      ui.treeSearchBtn.classList.toggle('is-on', open || !!treeSearchQuery);
      if (ui.treeSearchClear) ui.treeSearchClear.style.display = treeSearchQuery ? 'inline-flex' : 'none';
    };
    ui.treeSearchBtn.addEventListener('click', () => {
      const opening = ui.treeSearchWrap.style.display === 'none';
      ui.treeSearchWrap.style.display = opening ? 'flex' : 'none';
      if (opening) {
        ui.treeSearchInput.focus();
        ui.treeSearchInput.select();
      } else if (treeSearchQuery) {
        treeSearchQuery = '';
        ui.treeSearchInput.value = '';
        renderLiveTree(false);
      }
      syncSearchUI();
    });
    ui.treeSearchInput.addEventListener('input', () => {
      treeSearchQuery = ui.treeSearchInput.value.trim().toLowerCase();
      syncSearchUI();
      renderLiveTree(false);
    });
    ui.treeSearchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        treeSearchQuery = '';
        ui.treeSearchInput.value = '';
        ui.treeSearchWrap.style.display = 'none';
        syncSearchUI();
        renderLiveTree(false);
      }
    });
    if (ui.treeSearchClear) {
      ui.treeSearchClear.addEventListener('click', () => {
        treeSearchQuery = '';
        ui.treeSearchInput.value = '';
        ui.treeSearchInput.focus();
        syncSearchUI();
        renderLiveTree(false);
      });
    }
  }

  function renderLiveTree(autoScroll = false) {
    const prevScrollTop = ui.treeList.scrollTop;
    if (!state.running && state.folders.length === 0) treeUserScrolled = false;
    let doneArtCount = 0;
    let totalArtCount = 0;
    let errCount = 0;
    let stDone = 0, stPass1 = 0, stSkip = 0, stActive = 0, stPend = 0, stErr = 0;
    for (const f of state.folders) {
      if (f.status === 'error') errCount++;
      if (f.treeArticles && f.treeArticles.length) {
        totalArtCount += f.treeArticles.length;
        for (const a of f.treeArticles) {
          if (a.status === 'done') { stDone++; doneArtCount++; }
          else if (a.status === 'pass1') stPass1++;
          else if (a.status === 'skipped') { stSkip++; doneArtCount++; }
          else if (a.status === 'error') { stErr++; errCount++; doneArtCount++; }
          else if (a.status === 'active') stActive++;
          else stPend++;
        }
      } else {
        doneArtCount += f.articleCount || 0;
        totalArtCount += f.articleTotal || f.articleCount || 0;
      }
    }
    const artDoneNum = doneArtCount;
    const artTotalNum = Math.max(totalArtCount, artDoneNum);
    ui.treeCount.innerHTML = `<span style="display:inline-flex;align-items:center;gap:3px;" title="Folders">${TR_SVG.folder}${state.stats.foldersDone}/${state.stats.foldersTotal}</span><span style="color:#cbd5e1;margin:0 4px;">·</span><span style="display:inline-flex;align-items:center;gap:3px;" title="Articles">${TR_SVG.doc}${artDoneNum}/${artTotalNum}</span>`;
    ui.tabTree.textContent = state.stats.foldersTotal > 0 ? `Tree ${state.stats.foldersDone}/${state.stats.foldersTotal}` : 'Tree';
    if (ui.treeFilterErr) ui.treeFilterErr.textContent = errCount > 0 ? `Errors (${errCount})` : 'Errors';
    if (ui.treeLegend && totalArtCount > 0) {
      const parts = [];
      if (stDone > 0) parts.push(`<span style="display:inline-flex;align-items:center;gap:3px;color:#047857;font-weight:600;">${TR_SVG.done}${stDone} Done</span>`);
      if (stPass1 > 0) parts.push(`<span style="display:inline-flex;align-items:center;gap:3px;color:#2563eb;font-weight:600;">${TR_SVG.pass1}${stPass1} Pass 1</span>`);
      if (stActive > 0) parts.push(`<span style="display:inline-flex;align-items:center;gap:3px;color:#1d4ed8;font-weight:600;">${TR_SVG.spin}${stActive} Active</span>`);
      if (stSkip > 0) parts.push(`<span style="display:inline-flex;align-items:center;gap:3px;color:#475569;font-weight:600;">${TR_SVG.skip}${stSkip} Skipped</span>`);
      if (stErr > 0) parts.push(`<span style="display:inline-flex;align-items:center;gap:3px;color:#be123c;font-weight:600;">${TR_SVG.err}${stErr} Error</span>`);
      if (stPend > 0) parts.push(`<span style="display:inline-flex;align-items:center;gap:3px;color:#64748b;">${TR_SVG.pend}${stPend} Pending</span>`);
      if (parts.length) ui.treeLegend.innerHTML = parts.join('');
    }
    if (!state.folders.length) {
      ui.treeList.innerHTML = '<div style="color:#64748b;padding:18px 12px;text-align:center;">Start an import, scan, action, or update to watch live folder &amp; article progress.</div>';
      syncTreeJumpBtn();
      return;
    }

    // Determine which folders have subfolders and which are hidden by a collapsed ancestor
    const q = treeSearchQuery;
    const folderHasSub = state.folders.map((f, i) => i + 1 < state.folders.length && (state.folders[i + 1].relativeDepth || 0) > (f.relativeDepth || 0));
    const folderMatchesSearch = q ? new Array(state.folders.length).fill(false) : null;
    if (q) {
      for (let i = state.folders.length - 1; i >= 0; i--) {
        const f = state.folders[i];
        const selfHit = String(f.name || '').toLowerCase().includes(q) || (f.treeArticles || []).some((a) => String(a.title || '').toLowerCase().includes(q));
        if (selfHit) {
          folderMatchesSearch[i] = true;
          let curDepth = f.relativeDepth || 0;
          for (let p = i - 1; p >= 0; p--) {
            const pd = state.folders[p].relativeDepth || 0;
            if (pd < curDepth) {
              folderMatchesSearch[p] = true;
              curDepth = pd;
            }
          }
        }
      }
    }
    const hiddenByAncestor = new Array(state.folders.length).fill(false);
    if (treeFilterMode !== 'errors' && !q) {
      let collapsedDepth = null;
      for (let i = 0; i < state.folders.length; i++) {
        const d = state.folders[i].relativeDepth || 0;
        if (collapsedDepth !== null) {
          if (d > collapsedDepth) {
            hiddenByAncestor[i] = true;
            continue;
          }
          collapsedDepth = null;
        }
        if (folderHasSub[i] && state.folders[i]._expanded === false) {
          collapsedDepth = d;
        }
      }
    }

    const hasSiblingAfter = (rowIdx, targetDepth) => {
      for (let j = rowIdx + 1; j < state.folders.length; j++) {
        if (hiddenByAncestor[j]) continue;
        if (folderMatchesSearch && !folderMatchesSearch[j]) continue;
        const nd = Math.min(state.folders[j].relativeDepth || 0, 6);
        if (nd < targetDepth) return false;
        if (nd === targetDepth) return true;
      }
      return false;
    };

    const anyArtSpinning = state.folders.some((fl) => (fl.treeArticles || []).some((a) => a.status === 'active'));
    let usedFolderSpotlight = false;
    let usedArtSpinner = false;
    const rendered = state.folders.map((f, i) => {
      if (hiddenByAncestor[i]) return '';
      if (folderMatchesSearch && !folderMatchesSearch[i]) return '';
      const arts = f.treeArticles || [];
      const hasFolderErr = f.status === 'error' || arts.some((a) => a.status === 'error');
      if (treeFilterMode === 'errors' && !hasFolderErr) return '';

      const depth = Math.min(f.relativeDepth || 0, 6);
      const indent = depth * 16;
      const isLastFolder = !hasSiblingAfter(i, depth);
      let guidesHtml = '';
      for (let d = 0; d < depth; d++) {
        const x = 10 + d * 16;
        if (d === depth - 1) {
          guidesHtml += `<span style="position:absolute;top:0;height:${isLastFolder ? '14px' : '100%'};left:${x}px;width:1px;background:#cbd5e1;pointer-events:none;"></span>`;
          guidesHtml += `<span style="position:absolute;top:13.5px;left:${x}px;width:10px;height:1px;background:#cbd5e1;pointer-events:none;"></span>`;
        } else if (hasSiblingAfter(i, d + 1)) {
          guidesHtml += `<span style="position:absolute;top:0;bottom:0;left:${x}px;width:1px;background:#e2e8f0;pointer-events:none;"></span>`;
        }
      }
      const folderNameHit = q && String(f.name || '').toLowerCase().includes(q);
      let visibleArts = treeFilterMode === 'errors' ? arts.filter((a) => a.status === 'error') : arts;
      if (q && !folderNameHit) visibleArts = visibleArts.filter((a) => String(a.title || '').toLowerCase().includes(q));
      const showArts = visibleArts.length > 0 && (q ? true : f._expanded !== false);
      const doneInFolder = arts.length ? arts.filter((a) => a.status === 'done' || a.status === 'skipped').length : (f.articleCount || 0);
      const totalInFolder = Math.max(arts.length, f.articleTotal || 0);
      const isActive = f.status === 'scanning';
      const hasActiveArt = showArts && visibleArts.some((a) => a.status === 'active');
      const folderSpotlight = isActive && !hasActiveArt && !anyArtSpinning && !usedFolderSpotlight;
      if (folderSpotlight) usedFolderSpotlight = true;
      const folderCreatedDone = f.status === 'done' || Boolean(f._created);
      const allArtsDone = totalInFolder === 0 ? folderCreatedDone : doneInFolder >= totalInFolder;
      const icon = folderSpotlight
        ? TR_SVG.spin
        : f.status === 'error'
        ? TR_SVG.err
        : allArtsDone
        ? TR_SVG.done
        : folderCreatedDone
        ? TR_SVG.pass1
        : TR_SVG.pend;
      const bg = folderSpotlight ? '#dbeafe' : hasFolderErr ? '#fff1f2' : 'transparent';
      const border = 'none';
      const color = folderSpotlight ? '#1d4ed8' : hasFolderErr ? '#be123c' : (isActive || folderCreatedDone) ? '#0f172a' : '#475569';
      const badgeText = isActive && totalInFolder > 0
        ? `${doneInFolder}/${totalInFolder}`
        : doneInFolder > 0
        ? String(doneInFolder)
        : totalInFolder > 0
        ? `0/${totalInFolder}`
        : '';
      const pillStyle = hasFolderErr
        ? 'background:#ffe4e6;color:#be123c;'
        : isActive
        ? 'background:#dbeafe;color:#1d4ed8;'
        : (totalInFolder > 0 && doneInFolder >= totalInFolder)
        ? 'background:#dcfce7;color:#047857;'
        : 'background:#f1f5f9;color:#475569;';
      const badge = badgeText
        ? `<span style="font-size:10px;${pillStyle}padding:1px 7px;border-radius:999px;font-weight:700;flex-shrink:0;font-variant-numeric:tabular-nums;">${badgeText}</span>`
        : '';

      const hasKids = arts.length > 0 || folderHasSub[i];
      const isExpanded = f._expanded !== false;
      const chev = hasKids ? (isExpanded ? TR_SVG.chevDown : TR_SVG.chevRight) : '<span style="width:10px;flex-shrink:0;"></span>';

      let subHtml = '';
      if (showArts) {
        subHtml = `<div style="position:relative;padding-left:28px;display:flex;flex-direction:column;gap:0;">` +
          visibleArts.map((a, aIdx) => {
            const aActive = a.status === 'active' && !usedArtSpinner;
            if (aActive) usedArtSpinner = true;
            const isLastArt = aIdx === visibleArts.length - 1;
            const aIcon = aActive ? TR_SVG.spin : a.status === 'done' ? TR_SVG.done : a.status === 'pass1' ? TR_SVG.pass1 : a.status === 'skipped' ? TR_SVG.skip : a.status === 'error' ? TR_SVG.err : TR_SVG.pend;
            const aColor = aActive ? '#1d4ed8' : a.status === 'error' ? '#be123c' : a.status === 'pass1' ? '#2563eb' : a.status === 'done' ? '#334155' : '#64748b';
            const aBg = aActive ? '#dbeafe' : a.status === 'error' ? '#fff1f2' : 'transparent';
            return `<div ${aActive ? 'id="egs-tr-art-active"' : ''} class="egs-tr-art${aActive ? ' is-active' : ''}" title="${escapeHtml(a.title)}" style="position:relative;display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:11px;padding:2.5px 6px;background:${aBg};color:${aColor};font-weight:${aActive || a.status === 'error' ? '600' : '400'};min-width:0;">` +
              `<span style="position:absolute;top:0;height:${isLastArt ? '12px' : '100%'};left:-10px;width:1px;background:#cbd5e1;pointer-events:none;"></span>` +
              `<span style="position:absolute;top:11.5px;left:-10px;width:10px;height:1px;background:#cbd5e1;pointer-events:none;"></span>` +
              `<span style="display:flex;align-items:center;gap:5px;min-width:0;">${TR_SVG.doc}<span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(a.title)}</span></span>` +
              aIcon +
              `</div>`;
          }).join('') +
          `</div>`;
      } else if (isActive && f.currentArticle) {
        subHtml = `<div style="font-size:11px;color:#1d4ed8;margin-top:1px;padding-left:28px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">&#8627; ${escapeHtml(f.currentArticle)}</div>`;
      }
      const toggleHint = hasKids ? 'cursor:pointer;' : '';
      return `<div id="egs-tr-${i}" style="position:relative;padding:0 0 0 ${indent}px;">${guidesHtml}` +
        `<div data-tr-idx="${i}" class="egs-tr-head${isActive ? ' is-active' : ''}" title="${escapeHtml(f.name)}" style="display:flex;align-items:center;justify-content:space-between;gap:6px;padding:3.5px 6px;background:${bg};border-left:${border};color:${color};${toggleHint}">` +
          `<div style="display:flex;align-items:center;gap:5px;min-width:0;font-weight:${isActive ? '700' : '600'};">${chev}${treeFolderSvg(depth)}<span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(f.name)}</span></div>` +
          `<div style="display:flex;align-items:center;gap:5px;flex-shrink:0;">${badge}${icon}</div>` +
        `</div>${subHtml}</div>`;
    }).join('');

    ui.treeList.innerHTML = rendered || (q
      ? `<div style="color:#64748b;padding:18px 12px;text-align:center;">No folders or articles matching "${escapeHtml(treeSearchQuery)}".</div>`
      : '<div style="color:#047857;padding:18px 12px;text-align:center;font-weight:600;">No errors found!</div>');

    ui.treeList.querySelectorAll('[data-tr-idx]').forEach((el) => {
      el.addEventListener('click', () => {
        const idx = Number(el.getAttribute('data-tr-idx'));
        const f = state.folders[idx];
        const hasKids = f && ((f.treeArticles && f.treeArticles.length > 0) || folderHasSub[idx]);
        if (hasKids) {
          f._expanded = f._expanded === false ? true : false;
          renderLiveTree(false);
        }
      });
    });

    treeProgrammaticScroll = true;
    ui.treeList.scrollTop = prevScrollTop;
    if (autoScroll && state.running && !treeUserScrolled && !treeHovered && ui.paneTree.style.display !== 'none') {
      const activeArt = ui.treeList.querySelector('#egs-tr-art-active');
      if (activeArt) {
        activeArt.scrollIntoView({ block: 'nearest' });
      } else {
        const activeIdx = state.folders.findIndex((f) => f.status === 'scanning');
        if (activeIdx >= 0) {
          const el = ui.treeList.querySelector(`#egs-tr-${activeIdx}`);
          if (el) el.scrollIntoView({ block: 'nearest' });
        }
      }
    }
    syncTreeJumpBtn();
    requestAnimationFrame(() => { syncTreeJumpBtn(); });
    setTimeout(() => { treeProgrammaticScroll = false; }, 0);
  }

  function computeScanAccuracy() {
    const totalChecks = state.stats.foldersTotal + state.stats.articlesDone;
    if (totalChecks === 0) return { pct: 0, checksPassed: 0, totalChecks: 0, issues: [] };
    const issues = [];
    let deductions = 0;
    const unscanned = Math.max(0, state.stats.foldersTotal - state.stats.foldersDone);
    if (unscanned > 0) { deductions += unscanned; issues.push(`${unscanned} folder(s) not scanned`); }
    if (state.errors.length > 0) { deductions += state.errors.length; issues.push(`${state.errors.length} error(s)`); }
    const onlyArticles = state.articles.filter((r) => r.recordType === 'Article');
    const urlMismatches = onlyArticles.filter((a) => {
      const uFid = a.articleUrl ? (a.articleUrl.match(/\/folder\/(\d+)/) || [])[1] || '' : '';
      return uFid && a.folderId && uFid !== a.folderId;
    }).length;
    if (urlMismatches > 0) { deductions += urlMismatches; issues.push(`${urlMismatches} folder-ID mismatch(es)`); }
    const missingMeta = onlyArticles.filter((a) => !a.title || !a.numericId).length;
    if (missingMeta > 0) { deductions += missingMeta; issues.push(`${missingMeta} incomplete article(s)`); }
    // Verify no two distinct articles accidentally captured identical non-empty Body HTML
    const bodyMap = new Map();
    const dupPairs = [];
    for (const a of onlyArticles) {
      const bh = (a.bodyHtml || '').trim();
      if (bh.length <= 80) continue;
      if (bodyMap.has(bh)) {
        dupPairs.push(`${bodyMap.get(bh)}=${a.articleId || a.title}`);
      } else {
        bodyMap.set(bh, a.articleId || a.title);
      }
    }
    if (dupPairs.length > 0) {
      deductions += dupPairs.length;
      issues.push(`${dupPairs.length} duplicate body(ies): ${dupPairs.slice(0, 3).join(', ')}`);
    }
    const checksPassed = Math.max(0, totalChecks - deductions);
    const pct = Math.round((checksPassed / totalChecks) * 1000) / 10;
    return { pct, checksPassed, totalChecks, issues };
  }

  function updateAccuracyUI(opts = {}) {
    if (state.stats.foldersTotal === 0) {
      ui.accuracy.style.display = 'none';
      return;
    }
    const acc = computeScanAccuracy();
    const missed = Number(opts.missedPending || 0);
    const ok = acc.pct === 100 && missed === 0;
    const warn = !ok && acc.pct >= 80;
    ui.accuracy.style.display = 'block';
    ui.accuracy.style.background = ok ? '#ecfdf5' : warn ? '#fffbeb' : '#fff1f2';
    ui.accuracy.style.borderColor = ok ? '#6ee7b7' : warn ? '#fcd34d' : '#fda4af';
    ui.accuracy.style.color = ok ? '#047857' : warn ? '#b45309' : '#be123c';
    ui.accuracy.style.borderRadius = '10px';
    ui.accuracy.style.padding = '8px 10px';
    const icon = ok ? SVG.okCircle : SVG.warnTri;
    const apiTag = opts.viaApi ? ' (API)' : '';
    const titleTxt = (opts.elapsed && !opts.stopped)
      ? `Done in ${opts.elapsed}${apiTag} · ${acc.pct}% Accuracy`
      : `Scan Accuracy: ${acc.pct}%`;
    const missSuffix = missed > 0 ? ` · ${missed} missed` : '';
    const detail = ok
      ? `All ${state.stats.foldersDone} folders & ${state.stats.articlesDone} articles verified (0 errors, 0 mismatches)`
      : `${acc.issues.join(' · ') || `${state.stats.foldersDone}/${state.stats.foldersTotal} folders · ${state.stats.articlesDone} articles`}${missSuffix}`;
    ui.accuracy.innerHTML = `<div style="display:flex;align-items:flex-start;gap:7px;"><span style="display:inline-flex;margin-top:1px;flex-shrink:0;">${icon}</span><div style="min-width:0;"><div style="font-weight:700;line-height:1.3;">${escapeHtml(titleTxt)}</div><div style="font-size:11px;margin-top:2px;opacity:0.9;line-height:1.35;">${escapeHtml(detail)}</div></div></div>`;
  }

  function setStatus(msg, isError = false) {
    ui.status.style.display = msg ? 'block' : 'none';
    ui.status.style.color = isError ? '#be123c' : '#334155';
    ui.status.textContent = msg;
  }

  function updateStatsUI() {
    ui.sFolders.textContent = `${state.stats.foldersDone}/${state.stats.foldersTotal}`;
    ui.sArticles.textContent = String(state.stats.articlesDone);
    ui.sLocked.textContent = String(state.stats.checkedOutArticles);
    ui.sEmpty.textContent = String(state.stats.emptyArticles);
    if (ui.rvClean) ui.rvClean.textContent = String(reviewState.counts.clean);
    if (ui.rvIssues) ui.rvIssues.textContent = String(reviewState.counts.comments);
    if (ui.rvLinks) ui.rvLinks.textContent = String(reviewState.counts.linkIssues);
    if (ui.revExportZip) ui.revExportZip.style.display = reviewState.results.length > 0 ? 'inline-flex' : 'none';
    const pct = state.stats.foldersTotal > 0 ? Math.round((state.stats.foldersDone / state.stats.foldersTotal) * 100) : 0;
    setTabProgress('overview', pct);
    ui.exports.style.display = (!state.running && state.articles.length > 0) ? 'flex' : 'none';
  }

  function updateButtons() {
    const canResume = !state.running && state.stoppedMidScan && state.resumeIndex < state.folders.length;
    if (ui.liveDot) ui.liveDot.style.display = state.running ? 'inline-block' : 'none';
    const runningHere = state.running && activeRunTab === 'overview';
    ui.btnStart.disabled = state.running;
    ui.btnStart.style.opacity = runningHere ? '0.94' : (state.running ? '0.45' : '1');
    ui.btnStart.style.boxShadow = runningHere ? '0 0 0 2.5px rgba(37,99,235,0.35)' : '';
    const startLabel = canResume
      ? 'Resume Scan & Review'
      : scanScopeState.scope === 'article'
      ? 'Scan This Article'
      : scanScopeState.scope === 'pick'
      ? `Scan & Review (${scanScopeState.selectedIds.size})`
      : 'Start Scan & Review';
    ui.btnStart.innerHTML = runningHere
      ? `${state.paused ? SVG.play : SVG.spinWhite}<span>${reviewState.autoFixing ? (state.paused ? 'Auto-Fix (Paused)' : 'Auto-Fixing...') : (state.paused ? 'Scan (Paused)' : 'Scanning & Reviewing...')}</span>`
      : `${SVG.play}<span>${startLabel}</span>`;
    if (ui.scanScopeAll) { ui.scanScopeAll.disabled = state.running; ui.scanScopeAll.classList.toggle('is-on', scanScopeState.scope === 'all'); }
    if (ui.scanScopeArticle) { ui.scanScopeArticle.disabled = state.running; ui.scanScopeArticle.classList.toggle('is-on', scanScopeState.scope === 'article'); }
    if (ui.scanScopePick) { ui.scanScopePick.disabled = state.running; ui.scanScopePick.classList.toggle('is-on', scanScopeState.scope === 'pick'); }
    if (ui.scanPicker) ui.scanPicker.style.display = scanScopeState.scope === 'pick' ? 'flex' : 'none';
    ui.btnStart.className = canResume ? 'egs-btn egs-btn-emerald' : 'egs-btn egs-btn-primary';
    ui.btnReset.style.display = canResume ? 'inline-flex' : 'none';
    ui.btnPause.disabled = !state.running;
    ui.btnPause.style.opacity = state.running ? '1' : '0.45';
    ui.btnPause.textContent = state.paused ? 'Resume' : 'Pause';
    ui.btnStop.disabled = !state.running;
    ui.btnStop.style.opacity = state.running ? '1' : '0.45';
    const showExports = !state.running && state.articles.length > 0;
    const wasExportsHidden = ui.exports.style.display === 'none';
    ui.exports.style.display = showExports ? 'flex' : 'none';
    if (ui.btnRevAutoFix) {
      const fixableCount = getAutoFixableScannedArticles().length;
      ui.btnRevAutoFix.style.display = (showExports && fixableCount > 0) ? 'inline-flex' : 'none';
      ui.btnRevAutoFix.disabled = state.running;
      ui.btnRevAutoFix.textContent = `✨ Auto-Fix Safe Issues (${fixableCount} article${fixableCount === 1 ? '' : 's'})`;
      if (ui.revMedWrap) {
        ui.revMedWrap.style.display = (showExports && fixableCount > 0) ? 'flex' : 'none';
        if (ui.revMedFolder && !cleanText(ui.revMedFolder.value)) {
          const detected = detectMediaFolderFromScannedArticles();
          if (detected) ui.revMedFolder.value = detected;
        }
      }
    }
    if (ui.btnRevAutoFixBak) {
      const hasBak = Boolean(reviewState.preFixBackup && reviewState.preFixBackup.articles && reviewState.preFixBackup.articles.length > 0);
      ui.btnRevAutoFixBak.style.display = (showExports && hasBak) ? 'inline-flex' : 'none';
    }
    if (showExports && wasExportsHidden && ui.paneOverview.style.display !== 'none') {
      ui.body.scrollTop = ui.body.scrollHeight;
    }
  }

  // Keep selected folder breadcrumb & live elapsed timer synced (+ active-run keep-alive while a job is running)
  let lastSelTxt = '';
  // Globally dismiss transient red eGain "Error Occurred" top banners by clicking their "×" button
  let lastErrorBannerDismissAt = 0;
  function dismissEgainErrorBanners() {
    const candidates = Array.from(document.querySelectorAll('[role="alert"], .alert, .toast, [class*="error" i], [class*="alert" i], [class*="banner" i], div')).filter((el) => {
      if (!isElVisible(el) || panel.contains(el)) return false;
      const r = el.getBoundingClientRect();
      if (r.height < 22 || r.height > 220 || r.width < 200 || r.top > 260) return false;
      const txt = el.textContent || '';
      return /Error Occurred/i.test(txt) && txt.length < 900;
    });
    if (!candidates.length) return '';
    // Pick the innermost matching banner container
    candidates.sort((a, b) => a.querySelectorAll('*').length - b.querySelectorAll('*').length);
    const banner = candidates[0];
    const br = banner.getBoundingClientRect();
    const msgTxt = cleanText(banner.textContent || '').replace(/^Error Occurred\s*/i, '').slice(0, 160);

    const clickTarget = (el) => {
      if (!el) return false;
      const host = el.closest ? (el.closest('button, [role="button"], a') || el) : el;
      try {
        host.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
        host.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
        host.click();
        return true;
      } catch (_) {
        try { host.click(); return true; } catch (__) { return false; }
      }
    };

    const controls = Array.from(banner.querySelectorAll('button, [role="button"], a, span, i, svg')).filter((b) => isElVisible(b) && !panel.contains(b));
    // Strategy 1: explicit close/dismiss label, title, testid, or class
    let xBtn = controls.find((b) => {
      const meta = `${b.getAttribute('aria-label') || ''} ${b.getAttribute('title') || ''} ${b.getAttribute('data-testid') || ''} ${typeof b.className === 'string' ? b.className : ''}`;
      return /\b(close|dismiss|cancel|clear)\b|icon-close|close-btn|closeIcon/i.test(meta);
    });
    // Strategy 2: literal × / x / ✕ character
    if (!xBtn) {
      xBtn = controls.find((b) => /^[×x✕✖]$/i.test(cleanText(b.textContent || '')));
    }
    // Strategy 3: small icon/button pinned to the right edge of the banner (top-right "×")
    if (!xBtn) {
      const rightIcons = controls.filter((b) => {
        const r = b.getBoundingClientRect();
        return r.width > 4 && r.width <= 48 && r.height > 4 && r.height <= 48 && r.right >= br.right - 72;
      });
      rightIcons.sort((a, b) => b.getBoundingClientRect().right - a.getBoundingClientRect().right);
      xBtn = rightIcons[0] || null;
    }
    if (xBtn && clickTarget(xBtn)) {
      lastErrorBannerDismissAt = Date.now();
      return msgTxt || 'eGain error banner dismissed';
    }
    return '';
  }

  let lastActiveKeepAliveAt = 0;
  let lastMediaBadgeTick = 0;
  const syncTimer = setInterval(() => {
    updateHeaderProgress();
    if (mediaState && mediaState.auth && Date.now() - lastMediaBadgeTick >= 1000) {
      lastMediaBadgeTick = Date.now();
      if (typeof updateMediaConnUI === 'function') updateMediaConnUI();
    }
    if (state.running) {
      if (!state.paused && Date.now() - lastErrorBannerDismissAt >= 1200) {
        try { dismissEgainErrorBanners(); } catch (_) {}
      }
      if (Date.now() - lastActiveKeepAliveAt >= 45000) {
        lastActiveKeepAliveAt = Date.now();
        try {
          document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 10, clientY: 10 }));
        } catch (_) {}
      }
      return;
    }
    const sel = getSelectedFolderRow();
    const txt = sel ? (computeFolderPath(sel) || getFolderInfo(sel).name) : '(Click a folder in eGain)';
    if (txt !== lastSelTxt) {
      lastSelTxt = txt;
      ui.selected.title = txt;
      if (sel && txt.includes(' > ')) {
        const parts = txt.split(' > ');
        const leaf = parts.pop();
        const prefix = parts.join(' › ');
        ui.selected.innerHTML = `<span style="color:#64748b;">${escapeHtml(prefix)} › </span><b style="color:#0f172a;font-weight:600;">${escapeHtml(leaf)}</b>`;
      } else {
        ui.selected.innerHTML = sel ? `<b style="color:#0f172a;font-weight:600;">${escapeHtml(txt)}</b>` : escapeHtml(txt);
      }
      if (typeof syncPublishModeNotes === 'function') syncPublishModeNotes();
    }
    if (Date.now() - lastMediaBadgeTick >= 15000) {
      lastMediaBadgeTick = Date.now();
      if (typeof updateMediaConnUI === 'function') updateMediaConnUI();
    }
  }, 600);

  // Restore saved panel drag position (clamped safely inside viewport)
  try {
    const savedPos = JSON.parse(localStorage.getItem(PANEL_POS_STORAGE_KEY) || 'null');
    if (savedPos && typeof savedPos.left === 'number' && typeof savedPos.top === 'number') {
      const rect = panel.getBoundingClientRect();
      const maxX = Math.max(0, window.innerWidth - (rect.width || 400));
      const maxY = Math.max(0, window.innerHeight - 60);
      panel.style.left = `${Math.max(0, Math.min(maxX, savedPos.left))}px`;
      panel.style.top = `${Math.max(0, Math.min(maxY, savedPos.top))}px`;
      panel.style.right = 'auto';
    }
  } catch (_) {}

  // Draggable header with Pointer Capture + rock-solid double-click minimize/restore (5px drag threshold, never drops over iframes)
  let dragPointerId = null;
  let dragStart = null;
  let dragOffset = null;
  let didDragPanel = false;
  let lastHeaderTapAt = 0;
  let lastHeaderTapPos = null;
  const togglePanelMinimize = () => {
    const collapsed = ui.body.style.display === 'none';
    ui.body.style.display = collapsed ? 'flex' : 'none';
    if (collapsed) {
      const rect = panel.getBoundingClientRect();
      const maxX = Math.max(0, window.innerWidth - rect.width);
      const maxY = Math.max(0, window.innerHeight - rect.height);
      if (rect.left > maxX) panel.style.left = `${maxX}px`;
      if (rect.top > maxY) panel.style.top = `${maxY}px`;
    }
    updateHeaderProgress();
  };
  ui.header.style.touchAction = 'none';
  ui.header.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('button')) return;
    e.preventDefault();
    const rect = panel.getBoundingClientRect();
    dragPointerId = e.pointerId;
    dragStart = { x: e.clientX, y: e.clientY };
    dragOffset = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    didDragPanel = false;
    try { ui.header.setPointerCapture(e.pointerId); } catch (_) {}
  });
  ui.header.addEventListener('pointermove', (e) => {
    if (dragPointerId === null || e.pointerId !== dragPointerId || !dragOffset) return;
    if (!didDragPanel && Math.hypot(e.clientX - dragStart.x, e.clientY - dragStart.y) < 5) return;
    didDragPanel = true;
    const rect = panel.getBoundingClientRect();
    const maxX = Math.max(0, window.innerWidth - rect.width);
    const maxY = Math.max(0, window.innerHeight - rect.height);
    panel.style.left = `${Math.max(0, Math.min(maxX, e.clientX - dragOffset.x))}px`;
    panel.style.top = `${Math.max(0, Math.min(maxY, e.clientY - dragOffset.y))}px`;
    panel.style.right = 'auto';
  });
  const finishHeaderPointer = (e, cancelled) => {
    if (dragPointerId === null || e.pointerId !== dragPointerId) return;
    try { if (ui.header.hasPointerCapture(e.pointerId)) ui.header.releasePointerCapture(e.pointerId); } catch (_) {}
    dragPointerId = null;
    if (didDragPanel) {
      try {
        const rect = panel.getBoundingClientRect();
        localStorage.setItem(PANEL_POS_STORAGE_KEY, JSON.stringify({ left: Math.round(rect.left), top: Math.round(rect.top) }));
      } catch (_) {}
      lastHeaderTapAt = 0;
      lastHeaderTapPos = null;
    } else if (!cancelled && !e.target.closest('button')) {
      const now = Date.now();
      const closeEnough = lastHeaderTapPos && Math.hypot(e.clientX - lastHeaderTapPos.x, e.clientY - lastHeaderTapPos.y) <= 14;
      if (now - lastHeaderTapAt <= 380 && closeEnough) {
        lastHeaderTapAt = 0;
        lastHeaderTapPos = null;
        togglePanelMinimize();
      } else {
        lastHeaderTapAt = now;
        lastHeaderTapPos = { x: e.clientX, y: e.clientY };
      }
    }
    dragStart = null;
    dragOffset = null;
    didDragPanel = false;
  };
  ui.header.addEventListener('pointerup', (e) => finishHeaderPointer(e, false));
  ui.header.addEventListener('pointercancel', (e) => finishHeaderPointer(e, true));
  const onVisChangeTitle = () => {
    if (!state.running && titleDoneShown && !document.hidden) {
      titleDoneShown = false;
      document.title = origDocTitle;
    }
  };
  document.addEventListener('visibilitychange', onVisChangeTitle);
  window.addEventListener('focus', onVisChangeTitle);

  // Scan & Review Scope Selector + Article Picker
  function renderScanPickerList() {
    if (!ui.scanPickList) return;
    const q = cleanText(ui.scanPickQ ? ui.scanPickQ.value : '').toLowerCase();
    const filtered = scanScopeState.items.filter((it) => {
      if (!q) return true;
      return `${it.title} ${it.altId} ${it.folderName}`.toLowerCase().includes(q);
    });
    if (ui.scanPickCnt) ui.scanPickCnt.textContent = `${scanScopeState.selectedIds.size} selected`;
    if (scanScopeState.loading) {
      ui.scanPickList.innerHTML = '<div style="color:#64748b;text-align:center;padding:12px;">Loading articles...</div>';
      return;
    }
    if (!filtered.length) {
      ui.scanPickList.innerHTML = `<div style="color:#64748b;text-align:center;padding:12px;">${scanScopeState.items.length ? 'No matching articles.' : 'Select a folder in eGain and click ↻.'}</div>`;
      return;
    }
    ui.scanPickList.innerHTML = '';
    for (const it of filtered) {
      const row = document.createElement('label');
      row.style.cssText = 'display:flex;align-items:flex-start;gap:6px;padding:3px 4px;border-radius:5px;cursor:pointer;line-height:1.3;';
      row.onmouseenter = () => { row.style.background = '#f1f5f9'; };
      row.onmouseleave = () => { row.style.background = ''; };
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = scanScopeState.selectedIds.has(it.key);
      cb.style.cssText = 'margin-top:2px;flex-shrink:0;';
      cb.addEventListener('change', () => {
        if (cb.checked) scanScopeState.selectedIds.add(it.key);
        else scanScopeState.selectedIds.delete(it.key);
        if (ui.scanPickCnt) ui.scanPickCnt.textContent = `${scanScopeState.selectedIds.size} selected`;
        updateButtons();
      });
      const txt = document.createElement('div');
      txt.style.cssText = 'min-width:0;flex:1;';
      txt.innerHTML = `<div style="color:#0f172a;font-weight:500;word-break:break-word;">${escapeHtml(it.title)}</div><div style="font-size:10px;color:#64748b;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml([it.altId, it.folderName].filter(Boolean).join(' · '))}</div>`;
      row.appendChild(cb);
      row.appendChild(txt);
      ui.scanPickList.appendChild(row);
    }
    updateButtons();
  }

  async function loadScanPickerArticles(force = false) {
    const rootTr = getSelectedFolderRow();
    const rootFolderId = (rootTr && getFolderInfo(rootTr).folderId) || parseFolderIdFromUrl() || '';
    if (!rootFolderId) {
      scanScopeState.items = [];
      scanScopeState.selectedIds.clear();
      if (ui.scanPickInfo) ui.scanPickInfo.textContent = 'Select a folder in eGain first';
      renderScanPickerList();
      return;
    }
    if (!force && scanScopeState.loadedFolderId === rootFolderId && scanScopeState.items.length > 0) {
      renderScanPickerList();
      return;
    }
    scanScopeState.loading = true;
    scanScopeState.items = [];
    scanScopeState.selectedIds.clear();
    if (ui.scanPickInfo) ui.scanPickInfo.textContent = 'Loading folder articles...';
    renderScanPickerList();
    try {
      const apiOk = await probeEgainApi(rootFolderId, rootTr);
      if (!apiOk) throw new Error('eGain API unavailable');
      const rInfo = rootTr ? getFolderInfo(rootTr) : { name: 'Folder', level: 0 };
      const rPath = rootTr ? computeFolderPath(rootTr) : rInfo.name;
      const fList = await apiBuildFolderTree(rootFolderId, rInfo.name, rPath, rInfo.level || 0);
      const collected = [];
      const BATCH = 5;
      for (let i = 0; i < fList.length; i += BATCH) {
        const chunk = fList.slice(i, i + BATCH);
        const resArr = await Promise.all(chunk.map(async (f) => {
          try {
            const arts = await apiListArticlesInFolder(f.folderId);
            return arts.map((a) => {
              const v0 = a.versions && Array.isArray(a.versions.version) ? a.versions.version[0] : {};
              const altId = extractAltIdFromApiArticle(a);
              const key = String(a.id || altId);
              const title = cleanText((v0 && v0.name) || a.name || altId || 'Untitled');
              return { key, altId, title, folderId: f.folderId, folderName: f.name };
            });
          } catch (_) { return []; }
        }));
        for (const list of resArr) collected.push(...list);
      }
      scanScopeState.loadedFolderId = rootFolderId;
      scanScopeState.items = collected;
      if (ui.scanPickInfo) ui.scanPickInfo.textContent = `${collected.length} article(s) in ${fList.length} folder(s)`;
    } catch (err) {
      if (ui.scanPickInfo) ui.scanPickInfo.textContent = `Could not load articles: ${err.message || err}`;
    } finally {
      scanScopeState.loading = false;
      renderScanPickerList();
    }
  }

  const setScanScope = (nextScope) => {
    if (state.running) return;
    scanScopeState.scope = nextScope;
    updateButtons();
    if (nextScope === 'pick') loadScanPickerArticles(false);
  };
  if (ui.scanScopeAll) ui.scanScopeAll.addEventListener('click', () => setScanScope('all'));
  if (ui.scanScopeArticle) ui.scanScopeArticle.addEventListener('click', () => setScanScope('article'));
  if (ui.scanScopePick) ui.scanScopePick.addEventListener('click', () => setScanScope('pick'));
  if (ui.scanPickQ) ui.scanPickQ.addEventListener('input', () => renderScanPickerList());
  if (ui.scanPickReload) ui.scanPickReload.addEventListener('click', () => loadScanPickerArticles(true));
  if (ui.scanPickAll) {
    ui.scanPickAll.addEventListener('click', () => {
      const q = cleanText(ui.scanPickQ ? ui.scanPickQ.value : '').toLowerCase();
      for (const it of scanScopeState.items) {
        if (!q || `${it.title} ${it.altId} ${it.folderName}`.toLowerCase().includes(q)) scanScopeState.selectedIds.add(it.key);
      }
      renderScanPickerList();
    });
  }
  if (ui.scanPickNone) {
    ui.scanPickNone.addEventListener('click', () => {
      scanScopeState.selectedIds.clear();
      renderScanPickerList();
    });
  }

  // Button listeners
  ui.btnStart.addEventListener('click', () => runScan(state.stoppedMidScan));
  ui.btnReset.addEventListener('click', () => {
    state.stoppedMidScan = false;
    state.resumeIndex = 0;
    state.seenArticleKeys = new Set();
    state.folders = [];
    state.articles = [];
    state.errors = [];
    reviewState.results = [];
    reviewState.counts = { reviewed: 0, clean: 0, comments: 0, linkIssues: 0 };
    if (ui.revLog) ui.revLog.innerHTML = '<div style="color:#64748b;text-align:center;padding:8px;">Live peer review results will appear here.</div>';
    state.stats = { foldersTotal: 0, foldersDone: 0, articlesDone: 0, emptyArticles: 0, checkedOutArticles: 0 };
    ui.exports.style.display = 'none';
    ui.accuracy.style.display = 'none';
    updateStatsUI();
    updateButtons();
    renderLiveTree(false);
    setStatus('Progress cleared. Select any folder in eGain and click Start Scan.');
  });
  ui.btnPause.addEventListener('click', () => {
    setRunPaused(!state.paused);
    updateButtons();
    setStatus(state.paused ? 'Paused. Click Resume to continue.' : 'Resuming scan...');
  });
  ui.btnStop.addEventListener('click', () => {
    state.stopRequested = true;
    setRunPaused(false);
    setStatus('Stopping after current step...');
  });
  let pendingAutoPreviewUrl = '';
  let pendingAutoPreviewArtId = '';
  async function openProtectedMediaUrl(url, preOpenedTab = null, articleId = '') {
    if (!url) { if (preOpenedTab && !preOpenedTab.closed) preOpenedTab.close(); return; }
    const showInTab = (targetUrl) => {
      if (preOpenedTab && !preOpenedTab.closed) {
        preOpenedTab.location.href = targetUrl;
      } else {
        window.open(targetUrl, '_blank');
      }
    };
    const showTabError = (msg) => {
      if (preOpenedTab && !preOpenedTab.closed) {
        try {
          preOpenedTab.document.body.innerHTML = `<div style="font-family:system-ui,sans-serif;padding:28px;color:#334155;font-size:14px;line-height:1.5;"><b style="color:#be123c;">Protected eGain Portal File</b><p style="margin:8px 0 0;">${escapeHtml(msg)}</p></div>`;
        } catch (_) {}
      }
    };
    // First check if we already have a public URL for this assetId in mediaState.map
    const idM = url.match(/\/media-server\/v1\/asset\/([^/?#]+)/i);
    if (idM && idM[1] && mediaState.map && mediaState.map.files) {
      for (const f of Object.values(mediaState.map.files)) {
        if (f && f.url && f.url.includes('/media-server/public/') && f.url.includes(idM[1])) {
          showInTab(f.url);
          return;
        }
      }
    }
    if (hasValidMediaAuth() && idM && idM[1]) {
      const tok = mediaState.auth.token;
      const deptId = mediaState.auth.deptId || '';
      const tenantId = mediaState.auth.tenantId || '';
      const serviceHost = mediaState.auth.serviceHost || (new URL(url, window.location.origin)).origin;
      try {
        if (deptId) {
          const metaResp = await fetch(`${serviceHost}/media-server/v1/assets?departmentId=${encodeURIComponent(deptId)}&assetId=${encodeURIComponent(idM[1])}`, {
            headers: { Authorization: `Bearer ${tok}`, Accept: 'application/json' },
          });
          if (metaResp.ok) {
            const md = await metaResp.json();
            const item = Array.isArray(md) ? md[0] : (md && (md.asset || (md.assets && md.assets[0]) || (md.items && md.items[0]) || md.data || md));
            const directUrl = item && (item.url || item.signedUrl || item.downloadUrl || item.presignedUrl || (item.location && tenantId ? `${serviceHost}/media-server/public/inline/${tenantId}/${item.location}` : ''));
            if (directUrl) { showInTab(directUrl); return; }
          }
        }
      } catch (_) {}
    }
    showTabError('This legacy /media-server/v1/asset/ link requires eGain Portal runtime authentication and cannot be opened directly outside eGain Portal. Public /media-server/public/ links open directly in a new tab.');
  }
  window.__epilotOpenProtectedMedia = openProtectedMediaUrl;

  async function navigateToArticleInEgain(expectedNumericId, expectedArticleId, expectedTitle, expectedFolderPath) {
    const isTargetOpen = () => {
      const liveId = parseArticleIdFromUrl() || '';
      if (expectedNumericId && liveId === expectedNumericId) return true;
      if (!expectedNumericId && expectedTitle) {
        const tEl = document.querySelector('.article-name-component_input-span');
        const shown = cleanText(tEl ? (tEl.getAttribute('title') || tEl.textContent) : '');
        return Boolean(shown && shown.toLowerCase() === expectedTitle.toLowerCase());
      }
      return false;
    };
    if (isTargetOpen()) return true;

    const findMatchingRow = () => {
      const rows = getArticleRows();
      const wantAlt = cleanText(expectedArticleId || '').toLowerCase();
      const wantTitle = cleanText(expectedTitle || '').toLowerCase();
      return rows.find((tr) => {
        const m = parseArticleRowMetadata(tr);
        if (wantAlt && m.articleId && m.articleId.toLowerCase() === wantAlt) return true;
        if (expectedNumericId && (tr.innerHTML || '').includes(expectedNumericId)) return true;
        if (wantTitle && m.title && m.title.toLowerCase() === wantTitle) return true;
        return false;
      }) || null;
    };

    let targetRow = findMatchingRow();
    if (!targetRow && expectedFolderPath) {
      const segs = expectedFolderPath.split(/\s*>\s*/).map((s) => cleanText(s)).filter(Boolean);
      let targetFolder = null;
      for (let i = 0; i < segs.length; i++) {
        const prefix = segs.slice(0, i + 1).join(' > ').toLowerCase();
        const findFolderByPrefix = () => getFolderRows().find((tr) => cleanText(computeFolderPath(tr) || '').toLowerCase() === prefix) || null;
        let fRow = findFolderByPrefix();
        if (!fRow) {
          // Wait briefly in case parent expansion is still rendering children
          fRow = await waitFor(findFolderByPrefix, 4500, 100);
        }
        if (!fRow) break;
        fRow.scrollIntoView({ block: 'nearest' });
        if (i < segs.length - 1) {
          const expBtn = fRow.querySelector('[role="button"].expand-icon');
          if (expBtn && /expand/i.test(expBtn.getAttribute('title') || '')) {
            expBtn.click();
            await sleep(250);
          }
        } else {
          targetFolder = fRow;
        }
      }
      if (targetFolder) {
        const clickTarget = targetFolder.querySelector('.listViewForTree .common-ellipses') || targetFolder;
        targetFolder.scrollIntoView({ block: 'nearest' });
        clickTarget.click();
        await handleModifiedFormDialog(1200);
        await waitFor(() => Boolean(findMatchingRow()), 7000, 100);
        await sleep(250);
        targetRow = findMatchingRow();
      }
    }
    if (!targetRow) return false;

    const meta = parseArticleRowMetadata(targetRow);
    const prevBody = readOpenArticleBodyHtml();
    targetRow.scrollIntoView({ block: 'nearest' });
    (meta.clickEl || targetRow).click();
    await handleModifiedFormDialog(1200);
    const switched = await waitFor(() => isTargetOpen() && Boolean(document.querySelector('iframe.cke_wysiwyg_frame, textarea.cke_source')), 10000, 100);
    if (!switched) return false;
    await waitFor(() => {
      const cur = readOpenArticleBodyHtml();
      return Boolean(cur && cur !== prevBody);
    }, 4000, 80);
    await sleep(300);
    return isTargetOpen();
  }

  window.__epilotApplyPreviewHtml = async (expectedNumericId, newHtml, afterAction = 'checkin', expectedFolderPath = '', expectedArticleId = '', expectedTitle = '') => {
    try {
      const selTr = getSelectedFolderRow();
      const liveFolderPath = selTr ? (computeFolderPath(selTr) || (getFolderInfo(selTr) && getFolderInfo(selTr).name) || '') : '';
      if (afterAction === 'publish' && (/\bZzz Archive\b/i.test(liveFolderPath) || /\bZzz Archive\b/i.test(expectedFolderPath || ''))) {
        return { ok: false, reason: 'SAFETY STOP: Publishing inside Zzz Archive is permanently blocked. Switch to Check-In.' };
      }
      const liveId = parseArticleIdFromUrl() || '';
      if (expectedNumericId && liveId !== expectedNumericId) {
        const navigated = await navigateToArticleInEgain(expectedNumericId, expectedArticleId, expectedTitle, expectedFolderPath);
        if (!navigated) {
          return { ok: false, reason: 'Could not auto-open this article in eGain. Click Open in eGain \u2197 first, then click Apply to eGain.' };
        }
        // Re-check Zzz Archive after navigating to the target folder
        const newSelTr = getSelectedFolderRow();
        const newLivePath = newSelTr ? (computeFolderPath(newSelTr) || (getFolderInfo(newSelTr) && getFolderInfo(newSelTr).name) || '') : '';
        if (afterAction === 'publish' && /\bZzz Archive\b/i.test(newLivePath)) {
          return { ok: false, reason: 'SAFETY STOP: Publishing inside Zzz Archive is permanently blocked. Switch to Check-In.' };
        }
      }
      const isEditableNow = () => {
        const f = document.querySelector('iframe.cke_wysiwyg_frame');
        if (f && f.contentDocument && f.contentDocument.body && f.contentDocument.body.getAttribute('contenteditable') === 'true') return true;
        return Boolean(document.querySelector('textarea.cke_source'));
      };
      if (!isEditableNow()) {
        const editBtn = findVisibleButton('Edit');
        if (!editBtn) {
          return { ok: false, reason: 'Article is not editable (no Edit button found — it may be locked by another user).' };
        }
        editBtn.click();
        const unlocked = await waitFor(isEditableNow, 12000, 100);
        if (!unlocked) {
          return { ok: false, reason: 'Clicked Edit in eGain, but editor did not unlock in time. Try clicking Apply again.' };
        }
        await sleep(300);
      }
      await setEditorBodyHtml(String(newHtml || ''));
      if (afterAction === 'save') {
        await performSave();
        showPanelToast('Applied & Saved in eGain', 'ok');
        return { ok: true, msg: '\u2713 Applied & Saved in eGain!' };
      }
      if (afterAction === 'checkin') {
        await performSave();
        const ci = await performCheckIn();
        if (ci === 'done') {
          showPanelToast('Applied, Saved & Checked-In in eGain', 'ok');
          return { ok: true, msg: '\u2713 Applied, Saved & Checked-In in eGain!' };
        }
        showPanelToast('Applied & Saved (Check-In button not available)', 'warn');
        return { ok: true, msg: '\u2713 Applied & Saved in eGain (Check-In not available).' };
      }
      if (afterAction === 'publish') {
        await performSave();
        const pub = await performPublish();
        if (pub === 'done') {
          showPanelToast('Applied, Saved & Published in eGain', 'ok');
          return { ok: true, msg: '\u2713 Applied, Saved & Published in eGain!' };
        }
        showPanelToast('Applied & Saved (Publish button not available)', 'warn');
        return { ok: true, msg: '\u2713 Applied & Saved in eGain (Publish not available).' };
      }
      showPanelToast('Applied edited HTML from Preview — click Save in eGain', 'ok');
      return { ok: true, msg: '\u2713 Applied to eGain editor! Switch to eGain to review & Save.' };
    } catch (err) {
      return { ok: false, reason: (err && err.message) ? err.message : 'Failed to apply HTML to eGain.' };
    }
  };

  function openCurrentArticlePreview() {
    let bodyHtml = readOpenArticleBodyHtml();
    if (!bodyHtml) {
      const ro = document.querySelector('#custom-article-div');
      if (ro && !panel.contains(ro)) bodyHtml = ro.outerHTML;
    }
    if (!bodyHtml) {
      showPanelToast('Open or select an article in eGain first to preview.', 'warn');
      return;
    }
    const titleEl = document.querySelector('.article-name-component_input-span') || document.querySelector('input[name="articleName"], input[data-testid*="article-name" i]');
    const artTitle = cleanText(titleEl ? (titleEl.getAttribute('title') || titleEl.value || titleEl.textContent) : '') || 'Article Preview';
    const selFolder = getSelectedFolderRow();
    const folderPath = selFolder ? (computeFolderPath(selFolder) || getFolderInfo(selFolder).name || '') : '';
    const inZzzArchive = /\bZzz Archive\b/i.test(folderPath);
    const numericId = parseArticleIdFromUrl() || '';
    const artRows = getArticleRows();
    let selArtRow = artRows.find((tr) => tr.matches('.selected, .active, .selected-row, [aria-selected="true"]') || tr.querySelector('.selected, .active, [aria-selected="true"]'))
      || document.querySelector('tr.selected, tr[aria-selected="true"], .article-list-item.selected, [data-testid*="article-list" i] .selected');
    if (!selArtRow && artRows.length) {
      const lowTitle = artTitle.toLowerCase();
      selArtRow = artRows.find((tr) => {
        const m = parseArticleRowMetadata(tr);
        return (m.title && m.title.toLowerCase() === lowTitle) || (numericId && (tr.innerHTML || '').includes(numericId));
      }) || null;
    }
    const rowMeta = selArtRow ? parseArticleRowMetadata(selArtRow) : {};
    const propAltIdEl = document.querySelector('#summary-article-id, [data-testid="label-article-properties-additional-details-article-id-value"], [data-testid*="article-alternate-id" i]');
    const propAltId = cleanText(propAltIdEl ? propAltIdEl.textContent : '');
    const artId = rowMeta.articleId || propAltId || numericId || '';
    const stageEl = document.querySelector('[data-testid="button-article-stage"] #article-workflow-stage .article_stage');
    const stage = cleanText((stageEl && (stageEl.getAttribute('title') || stageEl.textContent)) || rowMeta.stage || '');
    const modByEl = document.querySelector('#summary-last-modified-by, [data-testid="label-article-properties-additional-details-last-modified-by-value"]');
    const modOnEl = document.querySelector('#summary-last-modified-on, [data-testid="label-article-properties-additional-details-last-modified-on-value"]');
    const modBy = cleanText((modByEl && modByEl.textContent) || rowMeta.lastModifiedBy || '');
    const modOn = cleanText((modOnEl && modOnEl.textContent) || rowMeta.lastModifiedOn || '');
    const attrTitles = Array.from(document.querySelectorAll('[data-testid="label-article-custom-attribute-title"]'));
    const attrValues = Array.from(document.querySelectorAll('[data-testid="label-article-custom-attribute-value"]'));
    const customAttrs = [];
    for (let i = 0; i < Math.max(attrTitles.length, attrValues.length); i++) {
      const k = cleanText(attrTitles[i] ? attrTitles[i].textContent : '');
      const v = cleanText(attrValues[i] ? attrValues[i].textContent : '');
      if (k && v) customAttrs.push({ k, v });
    }
    const tmpDoc = new DOMParser().parseFromString(bodyHtml, 'text/html');
    const plainText = (tmpDoc.body ? tmpDoc.body.innerText || tmpDoc.body.textContent || '' : '').replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    const plainWords = (cleanText(tmpDoc.body ? tmpDoc.body.textContent : '') || '').split(/\s+/).filter(Boolean).length;
    const imgCount = tmpDoc.querySelectorAll('img').length;
    const linkCount = tmpDoc.querySelectorAll('a[href]').length;
    const tblCount = tmpDoc.querySelectorAll('table').length;
    const modLine = (modOn || modBy) ? `Modified: ${modOn || '-'} by ${modBy || '-'}` : '';
    const detailsHtml = `<div id="pv-details" class="pv-details" style="display:none;">` +
      `<div><b>Article ID</b><span>${escapeHtml(artId || '-')}</span></div>` +
      (numericId && numericId !== artId ? `<div><b>System ID</b><span>${escapeHtml(numericId)}</span></div>` : '') +
      `<div><b>Stage</b><span>${escapeHtml(stage || '-')}</span></div>` +
      `<div><b>Modified By</b><span>${escapeHtml(modBy || '-')}</span></div>` +
      `<div><b>Modified On</b><span>${escapeHtml(modOn || '-')}</span></div>` +
      `<div><b>Media</b><span>${imgCount} imgs · ${linkCount} links · ${tblCount} tables</span></div>` +
      customAttrs.map((a) => `<div><b>${escapeHtml(a.k)}</b><span>${escapeHtml(a.v)}</span></div>`).join('') +
      `</div>`;
    const articleUrl = window.location.href || '';
    const mediaTok = (hasValidMediaAuth() && mediaState.auth && mediaState.auth.token) ? mediaState.auth.token : '';
    const baseTag = `<base href="${escapeHtml(window.location.origin)}/" target="_blank" />`;
    const previewHtml = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
${baseTag}
<title>${escapeHtml(artId ? `${artId} · ${artTitle}` : artTitle)} — ePilot Preview</title>
<style>
  *,*::before,*::after{box-sizing:border-box;}
  html,body{margin:0;padding:0;min-height:100%;background:#eef0f4;color:#111827;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif;-webkit-font-smoothing:antialiased;}
  body.is-split-body{height:100vh;overflow:hidden;display:flex;flex-direction:column;}
  .pv-sticky{position:sticky;top:0;z-index:20;background:#ffffff;box-shadow:0 1px 3px rgba(15,23,42,0.05);flex-shrink:0;}
  .pv-head{padding:5px 20px 6px;background:#ffffff;border-bottom:1px solid #e2e8f0;display:flex;flex-direction:column;gap:2px;min-width:0;}
  .pv-bc{font-size:10.5px;color:#64748b;line-height:1.3;word-break:break-word;cursor:pointer;transition:color 0.12s;}
  .pv-bc:hover{color:#1d4ed8;}
  .pv-title-wrap{display:flex;align-items:center;gap:7px;min-width:0;}
  .pv-title-txt{margin:0;font-size:14.5px;font-weight:700;line-height:1.22;color:#0f172a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0;}
  .pv-pill{font-size:10px;font-weight:600;padding:1.5px 6.5px;border-radius:999px;white-space:nowrap;flex-shrink:0;}
  .pv-pill-id{background:#dbeafe;color:#1d4ed8;}
  .pv-pill-stage{background:#dcfce7;color:#15803d;}
  .pv-bar{padding:4px 20px;background:#ffffff;border-bottom:1px solid #cbd5e1;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;}
  .pv-vtabs{display:flex;gap:2px;background:#f1f5f9;padding:2px;border-radius:6px;}
  .pv-vtab{border:none;background:transparent;color:#64748b;padding:3px 9px;border-radius:4px;font-size:11px;font-weight:600;cursor:pointer;transition:background 0.12s,color 0.12s;}
  .pv-vtab.active{background:#ffffff;color:#0f172a;box-shadow:0 1px 2px rgba(0,0,0,0.14);}
  .pv-acts{display:flex;align-items:center;gap:5px;flex-wrap:wrap;}
  .pv-btn{background:#ffffff;color:#0f172a;border:1px solid #cbd5e1;border-radius:6px;padding:3.5px 9px;font-size:11px;font-weight:600;cursor:pointer;white-space:nowrap;}
  .pv-btn:hover{background:#f1f5f9;}
  .pv-btn.is-on{background:#eff6ff;color:#1d4ed8;border-color:#93c5fd;}
  .pv-card.is-editing{outline:none;border-color:#93c5fd;box-shadow:0 0 0 2px rgba(37,99,235,0.14),0 8px 28px rgba(15,23,42,0.09);}
  .pv-card:not(.is-editing) img{cursor:zoom-in;}
  .pv-pdf{background:#b91c1c;color:#ffffff;border:1px solid #b91c1c;border-radius:6px;padding:3.5px 10px;font-size:11px;font-weight:700;cursor:pointer;flex-shrink:0;white-space:nowrap;}
  .pv-pdf:hover{background:#991b1b;border-color:#991b1b;}
  .pv-open{background:#2563eb;color:#ffffff;border:1px solid #2563eb;border-radius:6px;padding:3.5px 10px;font-size:11px;font-weight:600;cursor:pointer;flex-shrink:0;white-space:nowrap;text-decoration:none;display:inline-flex;align-items:center;gap:4px;}
  .pv-open:hover{background:#1d4ed8;border-color:#1d4ed8;}
  .pv-apply-group{display:none;align-items:center;border-radius:6px;overflow:hidden;border:1px solid #059669;}
  .pv-apply-sel{background:#ecfdf5;color:#065f46;border:none;border-right:1px solid #a7f3d0;padding:3.5px 4px 3.5px 7px;font-size:11px;font-weight:600;cursor:pointer;outline:none;width:auto;}
  .pv-apply{background:#059669;color:#ffffff;border:none;padding:3.5px 10px;font-size:11px;font-weight:700;cursor:pointer;flex-shrink:0;white-space:nowrap;}
  .pv-apply:hover{background:#047857;}
  .pv-apply:disabled{opacity:0.6;cursor:wait;}
  .pv-reset{display:none;}
  .pv-msg{display:none;padding:6px 20px;font-size:11.5px;font-weight:600;border-bottom:1px solid #cbd5e1;}
  .pv-msg.is-ok{display:block;background:#ecfdf5;color:#065f46;border-color:#a7f3d0;}
  .pv-msg.is-warn{display:block;background:#fffbeb;color:#92400e;border-color:#fde68a;}
  .pv-msg.is-err{display:block;background:#fef2f2;color:#991b1b;border-color:#fecaca;}
  .pv-details{background:#f8fafc;border-bottom:1px solid #e2e8f0;padding:10px 20px;display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:8px 14px;font-size:11.5px;color:#0f172a;}
  .pv-details b{display:block;font-size:10px;font-weight:600;text-transform:uppercase;letter-spacing:0.03em;color:#64748b;margin-bottom:2px;}
  .pv-wrap{padding:18px 22px 44px;}
  .pv-wrap.is-split{--split-l:50%;padding:0;display:grid;grid-template-columns:var(--split-l) 6px minmax(0,1fr);flex:1;min-height:0;overflow:hidden;}
  .pv-wrap.is-split .pv-code-wrap{display:flex;flex-direction:column;max-width:none;margin:0;border-radius:0;border:none;box-shadow:none;height:100%;}
  .pv-wrap.is-split .pv-code-body{flex:1;min-height:0;max-height:none;}
  .pv-wrap.is-split .pv-rend-pane{overflow-y:auto;padding:16px 20px 44px;background:#eef0f4;min-width:0;height:100%;}
  .pv-wrap.is-split .pv-card{display:block !important;max-width:none;padding:24px 28px;}
  .pv-split-bar{display:none;width:6px;cursor:col-resize;background:linear-gradient(to right,#252526 0,#252526 2px,#475569 2px,#475569 4px,#eef0f4 4px);user-select:none;touch-action:none;}
  .pv-split-bar:hover,.pv-split-bar.dragging{background:linear-gradient(to right,transparent 1px,#3b82f6 1px,#3b82f6 5px,transparent 5px);}
  .pv-wrap.is-split .pv-split-bar{display:block;}
  .pv-rend-pane{min-width:0;}
  .pv-card{max-width:960px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:10px;box-shadow:0 8px 28px rgba(15,23,42,0.09);padding:32px 40px;font-size:14.5px;line-height:1.65;overflow:hidden;}
  .pv-raw{max-width:960px;margin:0 auto;background:#ffffff;color:#0f172a;border:1px solid #e2e8f0;border-radius:10px;box-shadow:0 4px 16px rgba(15,23,42,0.06);padding:16px 20px;overflow-x:auto;font-size:12px;line-height:1.55;white-space:pre;tab-size:2;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;display:none;}
  .pv-raw.wrap{white-space:pre-wrap;word-break:break-word;}
  .pv-code-wrap{display:none;max-width:1060px;margin:0 auto;background:#1e1e1e;border:1px solid #334155;border-radius:10px;box-shadow:0 12px 32px rgba(15,23,42,0.22);overflow:hidden;}
  .pv-code-top{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;row-gap:4px;column-gap:8px;background:#252526;border-bottom:1px solid #333333;padding:5px 12px;font-size:11px;color:#94a3b8;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;}
  .pv-code-tab{display:inline-flex;align-items:center;gap:6px;color:#e2e8f0;font-weight:600;flex-shrink:0;}
  .pv-ro-pill{font-size:10px;font-weight:700;padding:1.5px 7px;border-radius:999px;background:#334155;color:#cbd5e1;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;white-space:nowrap;flex-shrink:0;}
  .pv-ro-pill.is-edit{background:rgba(37,99,235,0.34);color:#93c5fd;}
  .pv-code-r{display:inline-flex;align-items:center;gap:6px;flex-shrink:0;white-space:nowrap;}
  .pv-code-btn{background:transparent;color:#cbd5e1;border:1px solid #3f3f46;border-radius:4px;padding:1.5px 7px;font-size:10px;font-weight:600;cursor:pointer;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;white-space:nowrap;display:inline-flex;align-items:center;justify-content:center;}
  .pv-code-btn:hover{background:#334155;color:#ffffff;border-color:#64748b;}
  .pv-copy-icon{width:22px;height:20px;padding:0;}
  .pv-fmt-btn{display:none;}
  .pv-code-wrap.is-editing .pv-fmt-btn{display:inline-block;}
  .pv-code-wrap:not(.is-editing) .pv-editor{caret-color:transparent;}
  .pv-code-body{position:relative;display:flex;min-height:calc(100vh - 170px);max-height:calc(100vh - 145px);overflow:hidden;background:#1e1e1e;}
  .pv-code-stage{position:relative;flex:1;min-width:0;overflow:hidden;}
  .pv-code-hl,.pv-editor{position:absolute;inset:0;width:100%;height:100%;margin:0;padding:14px 18px;border:none;font-size:12.5px;line-height:1.6;tab-size:2;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;white-space:pre-wrap;overflow-wrap:anywhere;word-break:break-word;overflow-y:auto;overflow-x:hidden;letter-spacing:0;scrollbar-width:thin;scrollbar-color:#424242 #1e1e1e;}
  .pv-code-hl::-webkit-scrollbar,.pv-editor::-webkit-scrollbar{width:10px;height:10px;}
  .pv-code-hl::-webkit-scrollbar-track,.pv-editor::-webkit-scrollbar-track{background:#1e1e1e;}
  .pv-code-hl::-webkit-scrollbar-thumb,.pv-editor::-webkit-scrollbar-thumb{background:#424242;border:2px solid #1e1e1e;border-radius:6px;}
  .pv-code-hl::-webkit-scrollbar-thumb:hover,.pv-editor::-webkit-scrollbar-thumb:hover{background:#5a5a5a;}
  .pv-code-hl{pointer-events:none;color:#d4d4d4;background:#1e1e1e;z-index:1;}
  .pv-editor{background:transparent;color:transparent;caret-color:#ffffff;resize:none;outline:none;z-index:2;}
  .pv-editor::selection{background:rgba(38,79,120,0.72);color:transparent;}
  .hl-tag{color:#569cd6;}.hl-br{color:#808080;}.hl-attr{color:#9cdcfe;}.hl-val{color:#ce9178;}.hl-com{color:#6a9955;font-style:italic;}
  .pv-card{font-family:"Calibre",sans-serif;font-size:18px;line-height:22px;color:#000000;}
  #custom-article-div{max-width:100%;}
  .pv-card div{margin-top:16px;margin-bottom:16px;}
  .pv-card .intro{margin-top:30px;}
  .pv-card .intro::first-letter{font-size:25px;font-weight:700;color:#333333;background-color:transparent;}
  .pv-card h1{font-size:20px;font-weight:700;text-transform:uppercase;color:#333333;margin:0 0 14px;}
  .pv-card h2{background-color:transparent;border-top:2px dotted #333333;color:#333333;font-size:20px;font-weight:700;padding-top:10px;text-transform:uppercase;margin-top:40px;margin-bottom:16px;}
  .pv-card h3{background-color:transparent;color:#333333;font-size:17px;font-weight:700;margin-top:30px;margin-bottom:12px;text-transform:uppercase;}
  .pv-card h4{background-color:transparent;color:#333333;font-size:17px;font-weight:700;margin-top:16px;margin-bottom:8px;}
  .pv-card p{margin:12px 0;}
  .pv-card ol,.pv-card ul{margin:12px 0;padding-left:32px;}
  .pv-card ol ol,.pv-card ul ol{list-style:lower-alpha;}.pv-card ol ol ol{list-style:lower-roman;}
  .pv-card li{margin-bottom:6px;margin-top:6px;}
  .pv-card em,.pv-card i{font-style:italic;}
  .pv-card img{max-width:100%;height:auto;}
  .pv-card a:link,.pv-card a:visited{background-color:transparent;color:#333333;text-decoration:underline;}
  .pv-card a:hover{color:#c8a040;background-color:transparent;}
  .pv-card a[class~="pdf"]{padding-left:20px;padding-top:10px;background:transparent url("data:image/gif;base64,R0lGODdhEAAQAPcAAAAAAIAAAACAAICAAAAAgIAAgACAgICAgAAAAISEBISEhMTExP///wQE/Pz8BNzc3AwMDPw0BLS0tMzMzAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAMDAwP8AAAD/AP//AAAA//8A/wD//////ywAAAAAEAAQAEAIcwAZCERAsKBBBAITQnjA8IEEBRIaPiAYoaJFiwgkIhzoEKLEhgdDZkRQcSODhQ3xRdSosOGEiA8lyDQJQYGCjyw54nwAIQJCkhcvZoSAAAJRkQUfMGBIU+KEmzlPSlTwNCrKBRBV4rOpwCSCh1Bx0kRqMCAAOw==") no-repeat center left;}
  .pv-card a[class~="dwg"]{padding-left:20px;padding-top:10px;background:transparent url("data:image/gif;base64,R0lGODlhEAAQAPcAAAAAAIAAAACAAICAAAAAgIAAgACAgICAgAQEBMQEBAQExMTExEQE/PwEBAQE/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAMDAwP8AAAD/AP//AAAA//8A/wD//////ywAAAAAEAAQAEAIXwAXCBxI0MECgwQJKnDAkCGDgwIRClwoUWCDBQoSUmSYEGJHiAYRXhy4UWJFkg0dktTI8WODhi9THnQwcuTEkx4rbiy4oIHPnylb2lQYFMHPhTGDtpzIcunABCw/LggIADs=") no-repeat center left;}
  .pv-card a[class~="doc"]{padding-left:20px;padding-top:10px;background:transparent url("data:image/gif;base64,R0lGODdhEAAQAPcAAAAAAIAAAACAAICAAAAAgIAAgACAgICAgAAAAISEBISEhMTExP///wQE/Pz8BNzc3AwMDPw0BLS0tMzMzAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAMDAwP8AAAD/AP//AAAA//8A/wD//////ywAAAAAEAAQAEAIdAAZCFRAsKBBgQwaJESwAEGDBQwYToA4waHFBhclUkSAUAFCgRMnMqiIsWTGgRETqsQYsSHElw4/ftTIoGHHBThz6rSJUuZAjil9qoyIoKjFiApLgqxZFOnFhBSZcozJcqjAhhlNKkTIk4FHoVeBejVKtmxAADs=") no-repeat center left;}
  .pv-card a[class~="xls"],.pv-card a[class~="xlsx"]{padding-left:20px;padding-top:10px;background:transparent url("data:image/gif;base64,R0lGODdhEAAQAPcAAAAAAIAAAACAAICAAAAAgIAAgACAgICAgAQEBISEhMTExASEBPz8/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAMDAwP8AAAD/AP//AAAA//8A/wD//////ywAAAAAEAAQAEAIbwAZCExAsKBBgQwWJFC4IOHCBAoiMlCAoCHDhwojKpiIAGGCiRpBbqR40aPCgQw6CrT4UKNEkhgXOmw4UiUDiC5zUvSIsOdNlTFvMhSIoGhHlhc3TuQ4c6bMpRRjIu25E+XKh1BtfvRJVavRr2ADAgA7") no-repeat center left;}
  .pv-card .tko-tbl-wrap{width:100%;max-width:100%;overflow-x:auto;margin:14px 0;}
  .pv-card table{border-collapse:separate;border-spacing:2px;max-width:100%;margin:0;font-size:18px;}
  .pv-card td{color:#000000;background-color:#eeeeee;border:none;font-size:18px;padding:2px 10px;vertical-align:middle;overflow-wrap:break-word;}
  .pv-card th{text-align:center;vertical-align:middle;color:#ffffff;background-color:#3c3c3c;border:none;font-size:18px;font-weight:700;padding:2px 5px;}
  .pv-card th.head{padding:5px 10px;}
  .pv-card td[align="center"],.pv-card th[align="center"],.pv-card .cm{text-align:center;}
  .pv-card table.nb,.pv-card table.nb td,.pv-card table.nb th,.pv-card table.nb tr{border:none;background-color:transparent;color:#000000;padding:0.2em 0.5em;font-size:1em;vertical-align:text-top;}
  .pv-card .quick-box>:first-child{background-color:#eeeeee;font-weight:700;margin:5px 0;padding:5px 5px 0 5px;text-transform:uppercase;}
  .pv-card .ref-target{display:none;}
  .pv-card .ref-target.is-open{display:block;margin:10px 0 14px;}
  .pv-card .ref-modal,.pv-card .ref-modeless,.pv-card .ref-overlay{background:transparent url("data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAwAAAALCAYAAABLcGxfAAAAGXRFWHRTb2Z0d2FyZQBBZG9iZSBJbWFnZVJlYWR5ccllPAAAAyBpVFh0WE1MOmNvbS5hZG9iZS54bXAAAAAAADw/eHBhY2tldCBiZWdpbj0i77u/IiBpZD0iVzVNME1wQ2VoaUh6cmVTek5UY3prYzlkIj8+IDx4OnhtcG1ldGEgeG1sbnM6eD0iYWRvYmU6bnM6bWV0YS8iIHg6eG1wdGs9IkFkb2JlIFhNUCBDb3JlIDUuMC1jMDYwIDYxLjEzNDc3NywgMjAxMC8wMi8xMi0xNzozMjowMCAgICAgICAgIj4gPHJkZjpSREYgeG1sbnM6cmRmPSJodHRwOi8vd3d3LnczLm9yZy8xOTk5LzAyLzIyLXJkZi1zeW50YXgtbnMjIj4gPHJkZjpEZXNjcmlwdGlvbiByZGY6YWJvdXQ9IiIgeG1sbnM6eG1wPSJodHRwOi8vbnMuYWRvYmUuY29tL3hhcC8xLjAvIiB4bWxuczp4bXBNTT0iaHR0cDovL25zLmFkb2JlLmNvbS94YXAvMS4wL21tLyIgeG1sbnM6c3RSZWY9Imh0dHA6Ly9ucy5hZG9iZS5jb20veGFwLzEuMC9zVHlwZS9SZXNvdXJjZVJlZiMiIHhtcDpDcmVhdG9yVG9vbD0iQWRvYmUgUGhvdG9zaG9wIENTNSBXaW5kb3dzIiB4bXBNTTpJbnN0YW5jZUlEPSJ4bXAuaWlkOjJFMDNCOUNCMEI5QTExRTNBMEU2QjRFREM5RDI5NEQzIiB4bXBNTTpEb2N1bWVudElEPSJ4bXAuZGlkOjJFMDNCOUNDMEI5QTExRTNBMEU2QjRFREM5RDI5NEQzIj4gPHhtcE1NOkRlcml2ZWRGcm9tIHN0UmVmOmluc3RhbmNlSUQ9InhtcC5paWQ6MkUwM0I5QzkwQjlBMTFFM0EwRTZCNEVEQzlEMjk0RDMiIHN0UmVmOmRvY3VtZW50SUQ9InhtcC5kaWQ6MkUwM0I5Q0EwQjlBMTFFM0EwRTZCNEVEQzlEMjk0RDMiLz4gPC9yZGY6RGVzY3JpcHRpb24+IDwvcmRmOlJERj4gPC94OnhtcG1ldGE+IDw/eHBhY2tldCBlbmQ9InIiPz71eb3CAAAAYElEQVR42mL8//8/AwiYm5tDGHjAyZMnGVnQxBjxqAcbyIJmMi5b4AaxIAn8x2EDiiFMDCQCdD8w/DU4hcJnvmDGQJENFDvpP7oT0D3Oghwp0AjEphgjWP9jUYgVAAQYAJIAGHHmf8XkAAAAAElFTkSuQmCC") no-repeat center right;display:inline;padding-right:15px;padding-top:5px;color:#333333;text-decoration:none;border-bottom:1px dotted;white-space:nowrap;cursor:pointer;}
  .pv-card .ref-dynamic{background:transparent url("data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAwAAAALCAYAAABLcGxfAAAAGXRFWHRTb2Z0d2FyZQBBZG9iZSBJbWFnZVJlYWR5ccllPAAAAyBpVFh0WE1MOmNvbS5hZG9iZS54bXAAAAAAADw/eHBhY2tldCBiZWdpbj0i77u/IiBpZD0iVzVNME1wQ2VoaUh6cmVTek5UY3prYzlkIj8+IDx4OnhtcG1ldGEgeG1sbnM6eD0iYWRvYmU6bnM6bWV0YS8iIHg6eG1wdGs9IkFkb2JlIFhNUCBDb3JlIDUuMC1jMDYwIDYxLjEzNDc3NywgMjAxMC8wMi8xMi0xNzozMjowMCAgICAgICAgIj4gPHJkZjpSREYgeG1sbnM6cmRmPSJodHRwOi8vd3d3LnczLm9yZy8xOTk5LzAyLzIyLXJkZi1zeW50YXgtbnMjIj4gPHJkZjpEZXNjcmlwdGlvbiByZGY6YWJvdXQ9IiIgeG1sbnM6eG1wPSJodHRwOi8vbnMuYWRvYmUuY29tL3hhcC8xLjAvIiB4bWxuczp4bXBNTT0iaHR0cDovL25zLmFkb2JlLmNvbS94YXAvMS4wL21tLyIgeG1sbnM6c3RSZWY9Imh0dHA6Ly9ucy5hZG9iZS5jb20veGFwLzEuMC9zVHlwZS9SZXNvdXJjZVJlZiMiIHhtcDpDcmVhdG9yVG9vbD0iQWRvYmUgUGhvdG9zaG9wIENTNSBXaW5kb3dzIiB4bXBNTTpJbnN0YW5jZUlEPSJ4bXAuaWlkOjgwRTkxNTgzMEI5QzExRTM4MzMxOEE3NjZBNjE1QzdEIiB4bXBNTTpEb2N1bWVudElEPSJ4bXAuZGlkOjgwRTkxNTg0MEI5QzExRTM4MzMxOEE3NjZBNjE1QzdEIj4gPHhtcE1NOkRlcml2ZWRGcm9tIHN0UmVmOmluc3RhbmNlSUQ9InhtcC5paWQ6ODBFOTE1ODEwQjlDMTFFMzgzMzE4QTc2NkE2MTVDN0QiIHN0UmVmOmRvY3VtZW50SUQ9InhtcC5kaWQ6ODBFOTE1ODIwQjlDMTFFMzgzMzE4QTc2NkE2MTVDN0QiLz4gPC9yZGY6RGVzY3JpcHRpb24+IDwvcmRmOlJERj4gPC94OnhtcG1ldGE+IDw/eHBhY2tldCBlbmQ9InIiPz6oXZJRAAAAfklEQVR42pRRwQ2AMAiE6kA+DH12HDfoEN2svrqQwWrgUaU1kjRpgDs4DomI4Tsw53x/Zk0MmhtCBz9DJ8Cx7GbDVMgGSLGnh733b4Bo4ZSSiYox2hqugpWrRNgARAcO7zvyQVdT9hACuGoICuvz2ROYGfQCPdOUfd0QTgEGANTfJxes3ahnAAAAAElFTkSuQmCC") no-repeat center right;display:inline;padding-right:15px;padding-top:5px;color:#333333;text-decoration:none;border-bottom:1px dotted;white-space:nowrap;cursor:pointer;}
  .pv-card .ref-modal:hover,.pv-card .ref-dynamic:hover{color:#c8a040;background-color:transparent;}
  .pv-card .tko-box{border:2px solid #3c3c3c;display:block;width:fit-content;max-width:100%;margin:16px 0;background:#ffffff;}
  .pv-card .tko-box-hdr{background-color:#3c3c3c;color:#ffffff;font-weight:700;margin:0;padding:4px 4px 1px 4px;}
  .pv-card .tko-box-body{margin:0;padding:4px;width:auto;color:#000000;}
  .pv-card .tko-box.is-caution{border-color:#eea337;}.pv-card .tko-box.is-caution .tko-box-hdr{background-color:#eea337;}
  .pv-card .tko-box.is-warning,.pv-card .tko-box.is-danger{border-color:#d31145;}.pv-card .tko-box.is-warning .tko-box-hdr,.pv-card .tko-box.is-danger .tko-box-hdr{background-color:#d31145;}
  .pv-card .tko-box.is-important{border-color:#1d4ed8;}.pv-card .tko-box.is-important .tko-box-hdr{background-color:#2563eb;}
  .pv-card div.product_info2{margin-top:40px;}.pv-card div.lit_name{font-weight:400;margin-top:40px;margin-bottom:5px;}.pv-card div.lit_info{font-weight:400;margin:5px 0;}.pv-card div.lit_info2{color:#64a539;font-weight:400;margin:5px 0;}
  .pv-card .tc-loc,.pv-card .tc-term,.pv-card .tc-value{font-style:italic;}.pv-card .tc-part,.pv-card .tc-ui{font-weight:700;}.pv-card .tc-topic{color:#333333;font-variant:small-caps;}.pv-card .tc-ui-sec{text-transform:uppercase;}.pv-card .critical{color:red;font-weight:700;}.pv-card code{display:inline;background-color:#bcbcbc;padding:0 5px;}
  .pv-lb{position:fixed;inset:0;background:rgba(15,23,42,0.68);backdrop-filter:blur(2px);display:none;align-items:center;justify-content:center;padding:24px;z-index:99999;}
  .pv-lb.open{display:flex;}
  .pv-lb-card{background:#ffffff;border-radius:12px;max-width:min(92vw,960px);max-height:88vh;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 24px 60px rgba(15,23,42,0.35);border:1px solid #cbd5e1;}
  .pv-lb-top{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:10px 14px;border-bottom:1px solid #e2e8f0;background:#f8fafc;font-weight:700;font-size:13px;color:#0f172a;}
  .pv-lb-x{border:1px solid #cbd5e1;background:#ffffff;color:#334155;border-radius:7px;width:28px;height:28px;cursor:pointer;font-size:16px;line-height:1;}
  .pv-lb-body{padding:16px;overflow:auto;text-align:center;background:#ffffff;}
  .pv-lb-body img{max-width:100%;max-height:74vh;height:auto;border-radius:6px;}
  @media print{html,body,body.is-split-body{display:block !important;height:auto !important;overflow:visible !important;background:#ffffff !important;}.pv-sticky,.pv-lb,.pv-raw,.pv-code-wrap,.pv-split-bar{display:none !important;}.pv-wrap,.pv-wrap.is-split{display:block !important;height:auto !important;padding:0 !important;overflow:visible !important;background:#ffffff !important;}.pv-rend-pane{padding:0 !important;overflow:visible !important;height:auto !important;background:#ffffff !important;}.pv-card{display:block !important;border:none !important;border-radius:0 !important;box-shadow:none !important;padding:12px 16px !important;max-width:none !important;background:#ffffff !important;}}
</style>
</head>
<body class="is-split-body">
<div class="pv-sticky">
  <div class="pv-head">
    ${[folderPath, artTitle].filter(Boolean).length ? `<div class="pv-bc" id="pv-bc" title="Click to copy article path">${escapeHtml([folderPath, artTitle].filter(Boolean).join(' > ').replace(/\s*>\s*/g, ' › '))}</div>` : ''}
    <div class="pv-title-wrap">
      <h2 class="pv-title-txt" title="${escapeHtml(artTitle)}">${escapeHtml(artTitle)}</h2>
      ${artId ? `<span class="pv-pill pv-pill-id">${escapeHtml(artId)}</span>` : ''}
      ${stage ? `<span class="pv-pill pv-pill-stage">${escapeHtml(stage)}</span>` : ''}
    </div>
  </div>
  ${detailsHtml}
  <div class="pv-bar">
    <div class="pv-vtabs">
      <button type="button" class="pv-vtab active" id="pv-btn-mode" title="Click to toggle code pane">Live Editor</button>
    </div>
    <div class="pv-acts">
      <button type="button" class="pv-btn" id="pv-btn-edit" title="Unlock HTML &amp; Rendered panes for editing">Edit</button>
      <button type="button" class="pv-btn pv-reset" id="pv-btn-reset" title="Revert unsaved HTML edits">Reset</button>
      <span class="pv-apply-group" id="pv-apply-group">
        <select class="pv-apply-sel" id="pv-apply-mode" title="Action after applying HTML to eGain">
          <option value="checkin">Check-In</option>
          ${inZzzArchive ? '<option value="publish" disabled>Publish</option>' : '<option value="publish">Publish</option>'}
        </select>
        <button type="button" class="pv-apply" id="pv-btn-apply" title="Apply changes to eGain (Ctrl+S)">Apply to eGain</button>
      </span>
      <button type="button" class="pv-btn" id="pv-btn-props">Properties</button>
      <button type="button" class="pv-pdf" id="pv-btn-pdf">Download PDF</button>
      ${articleUrl ? `<a class="pv-open" href="${escapeHtml(articleUrl)}" target="_blank" rel="noopener">Open in eGain &#8599;</a>` : ''}
    </div>
  </div>
  <div id="pv-edit-msg" class="pv-msg"></div>
</div>
<div class="pv-wrap is-split" id="pv-wrap">
  <div class="pv-code-wrap" id="pv-code-wrap">
    <div class="pv-code-top">
      <div class="pv-code-tab"><span class="pv-ro-pill" id="pv-ro-pill">Read-Only</span></div>
      <div class="pv-code-r">
        <button type="button" class="pv-code-btn pv-fmt-btn" id="pv-btn-fmt" title="Auto-indent &amp; format HTML">Format</button>
        <button type="button" class="pv-code-btn pv-copy-icon" id="pv-btn-copy-html" title="Copy HTML" aria-label="Copy HTML"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg></button>
        <span id="pv-code-meta">HTML · UTF-8</span>
      </div>
    </div>
    <div class="pv-code-body">
      <div class="pv-code-stage">
        <pre class="pv-code-hl" id="pv-code-hl" aria-hidden="true"></pre>
        <textarea class="pv-editor" id="pv-view-html" readonly spellcheck="false" autocomplete="off" autocorrect="off" autocapitalize="off" aria-label="Raw HTML"></textarea>
      </div>
    </div>
  </div>
  <div class="pv-split-bar" id="pv-split-bar" title="Drag to resize · Double-click to reset"></div>
  <div class="pv-rend-pane" id="pv-rend-pane">
    <div class="pv-card" id="pv-view-rendered" contenteditable="false" spellcheck="true">${bodyHtml}</div>
  </div>
</div>
<div id="pv-lb" class="pv-lb"><div class="pv-lb-card"><div class="pv-lb-top"><span id="pv-lb-t"></span><button type="button" class="pv-lb-x" aria-label="Close">&times;</button></div><div class="pv-lb-body" id="pv-lb-b"></div></div></div>
<${'script'}>
(function(){
  var rawTextFallback=${JSON.stringify(plainText || '(empty)').replace(/</g, '\\u003c')};
  var origHtml=${JSON.stringify(bodyHtml || '').replace(/</g, '\\u003c')};
  var currentHtml=origHtml;
  var pvWrap=document.getElementById('pv-wrap');
  var pvSplitBar=document.getElementById('pv-split-bar');
  var pvRendPane=document.getElementById('pv-rend-pane');
  var pvTxtEl=document.getElementById('pv-view-text');
  var pvCodeWrap=document.getElementById('pv-code-wrap');
  var pvHtmlEl=document.getElementById('pv-view-html');
  var pvCodeHl=document.getElementById('pv-code-hl');
  var pvGutter=document.getElementById('pv-gutter');
  var pvCodeMeta=document.getElementById('pv-code-meta');
  var pvRendEl=document.getElementById('pv-view-rendered');
  var curViewMode='split';
  var liveRenderTimer=null;
  var escHl=function(s){return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');};
  var highlightHtml=function(src){
    var out='',i=0,n=src.length;
    while(i<n){
      if(src.indexOf('<'+'!--',i)===i){
        var ce=src.indexOf('--'+'>',i+4);
        var end=ce>=0?ce+3:n;
        out+='<span class="hl-com">'+escHl(src.slice(i,end))+'</span>';
        i=end;continue;
      }
      if(src.charAt(i)==='<'){
        var gt=src.indexOf('>',i+1);
        if(gt<0){out+=escHl(src.slice(i));break;}
        var tagStr=src.slice(i,gt+1);
        var m=tagStr.match(/^(<\\/?)([a-zA-Z0-9:-]+)([\\s\\S]*?)(\\/?>)$/);
        if(m){
          var attrs=m[3].replace(/([a-zA-Z0-9:-]+)(\\s*=\\s*)("[^"]*"|'[^']*'|[^\\s"'>]+)/g,function(_,k,eq,v){
            return '<span class="hl-attr">'+escHl(k)+'</span>'+escHl(eq)+'<span class="hl-val">'+escHl(v)+'</span>';
          });
          out+='<span class="hl-br">'+escHl(m[1])+'</span><span class="hl-tag">'+escHl(m[2])+'</span>'+attrs+'<span class="hl-br">'+escHl(m[4])+'</span>';
        }else{
          out+=escHl(tagStr);
        }
        i=gt+1;continue;
      }
      var nx=src.indexOf('<',i);
      if(nx<0){out+=escHl(src.slice(i));break;}
      out+=escHl(src.slice(i,nx));
      i=nx;
    }
    return out+'\\n';
  };
  var syncCodeEditor=function(){
    if(!pvHtmlEl)return;
    var val=pvHtmlEl.value||'';
    if(pvCodeHl)pvCodeHl.innerHTML=highlightHtml(val);
    var lines=val.split('\\n').length;
    if(pvGutter){
      var nums='';
      for(var ln=1;ln<=lines;ln++)nums+=ln+'\\n';
      pvGutter.textContent=nums;
    }
    if(pvCodeMeta)pvCodeMeta.textContent=lines+' lines';
  };
  var editBtn=document.getElementById('pv-btn-edit');
  var roPill=document.getElementById('pv-ro-pill');
  var fmtBtn=document.getElementById('pv-btn-fmt');
  var bcEl=document.getElementById('pv-bc');
  var isEditMode=false;
  var resetBtn=document.getElementById('pv-btn-reset');
  var applyGroup=document.getElementById('pv-apply-group');
  var applyModeEl=document.getElementById('pv-apply-mode');
  var applyBtn=document.getElementById('pv-btn-apply');
  var inZzzArchive=${inZzzArchive ? 'true' : 'false'};
  var previewFolderPath=${JSON.stringify(folderPath || '').replace(/</g, '\\u003c')};
  var previewFullPath=${JSON.stringify([folderPath, artTitle].filter(Boolean).join(' > ')).replace(/</g, '\\u003c')};
  if(applyModeEl){
    try{var sm=localStorage.getItem('epilot_pv_apply_mode');if(sm&&['checkin','publish'].indexOf(sm)>=0&&!(inZzzArchive&&sm==='publish'))applyModeEl.value=sm;}catch(_){}
    applyModeEl.addEventListener('change',function(){if(inZzzArchive&&applyModeEl.value==='publish'){applyModeEl.value='checkin';return;}try{localStorage.setItem('epilot_pv_apply_mode',applyModeEl.value);}catch(_){}});
  }
  var setEditMode=function(on){
    isEditMode=Boolean(on);
    if(pvHtmlEl)pvHtmlEl.readOnly=!isEditMode;
    if(pvCodeWrap)pvCodeWrap.classList.toggle('is-editing',isEditMode);
    if(pvRendEl){
      pvRendEl.contentEditable=isEditMode?'true':'false';
      pvRendEl.classList.toggle('is-editing',isEditMode);
    }
    if(editBtn){
      editBtn.classList.toggle('is-on',isEditMode);
      editBtn.textContent=isEditMode?'Editing \u2713':'Edit';
    }
    if(roPill){
      roPill.textContent=isEditMode?'Editing':'Read-Only';
      roPill.classList.toggle('is-edit',isEditMode);
    }
  };
  if(editBtn)editBtn.addEventListener('click',function(){setEditMode(!isEditMode);});
  window.addEventListener('beforeunload',function(e){if(isDirty){e.preventDefault();e.returnValue='';}});
  document.addEventListener('keydown',function(e){
    if((e.ctrlKey||e.metaKey)&&(e.key==='s'||e.key==='S')){
      e.preventDefault();
      if(isDirty&&applyBtn&&!applyBtn.disabled)applyBtn.click();
    }
  });
  var editMsgEl=document.getElementById('pv-edit-msg');
  var editMsgTimer=null;
  var showEditMsg=function(msg,kind){
    if(!editMsgEl)return;
    editMsgEl.className='pv-msg '+(kind==='ok'?'is-ok':kind==='err'?'is-err':'is-warn');
    editMsgEl.textContent=msg;
    clearTimeout(editMsgTimer);
    if(kind==='ok')editMsgTimer=setTimeout(function(){editMsgEl.className='pv-msg';editMsgEl.textContent='';},3500);
  };
  var formatHtml=function(html){
    if(!html||!String(html).trim())return '';
    var voidTags={area:1,base:1,br:1,col:1,embed:1,hr:1,img:1,input:1,link:1,meta:1,param:1,source:1,track:1,wbr:1};
    var inlineTags={a:1,abbr:1,b:1,bdi:1,bdo:1,cite:1,code:1,em:1,i:1,kbd:1,mark:1,q:1,s:1,small:1,span:1,strong:1,sub:1,sup:1,u:1,var:1};
    var tokens=String(html).replace(/\\r\\n?/g,'\\n').match(/(?:<[^>]+>|[^<]+)/g)||[];
    var indent=0,out=[],pad=function(n){return '  '.repeat(Math.max(0,n));};
    var prevWasInline=false;
    for(var i=0;i<tokens.length;i++){
      var tk=tokens[i];
      if(tk.indexOf('<'+'!--')===0){out.push(pad(indent)+tk);prevWasInline=false;}
      else if(tk.indexOf('<'+'/')===0){
        var m=tk.match(/^<\\/([a-zA-Z0-9-]+)/);var tag=m?m[1].toLowerCase():'';
        if(inlineTags[tag]&&out.length){out[out.length-1]+=tk;prevWasInline=true;}
        else{indent=Math.max(0,indent-1);out.push(pad(indent)+tk);prevWasInline=false;}
      }else if(tk.charAt(0)==='<'){
        var m2=tk.match(/^<([a-zA-Z0-9-]+)/);var tag2=m2?m2[1].toLowerCase():'';
        var selfClose=/\\/>$/.test(tk)||!!voidTags[tag2];
        if(inlineTags[tag2]&&out.length){out[out.length-1]+=tk;prevWasInline=true;}
        else{out.push(pad(indent)+tk);if(!selfClose)indent++;prevWasInline=false;}
      }else{
        var collapsed=tk.replace(/[ \\t\\n]+/g,' ');
        if(!collapsed.trim())continue;
        if(prevWasInline&&out.length){out[out.length-1]+=collapsed;}
        else if(out.length&&/<(p|li|td|th|h[1-6]|div|span|a|b|em|i|strong|sub|sup|u|code|small)\\b[^>]*>$/i.test(out[out.length-1])&&tokens[i+1]&&/^<(a|b|em|i|span|strong|sub|sup|u|code|small)\\b/i.test(tokens[i+1])){
          out.push(pad(indent)+collapsed.replace(/^ /,''));
          prevWasInline=true;
        }else{
          out.push(pad(indent)+collapsed.trim());
          prevWasInline=Boolean(tokens[i+1]&&/^<(a|b|em|i|span|strong|sub|sup|u|code|small)\\b/i.test(tokens[i+1]));
        }
      }
    }
    return out.join('\\n');
  };
  var origFormatted=formatHtml(origHtml);
  var isDirty=false;
  if(bcEl){
    bcEl.addEventListener('click',function(){
      var origBc=bcEl.textContent;
      var done=function(){bcEl.textContent='\u2713 Copied path: '+previewFullPath;setTimeout(function(){bcEl.textContent=origBc;},1400);};
      if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(previewFullPath).then(done,function(){});}
    });
  }
  if(fmtBtn){
    fmtBtn.addEventListener('click',function(){
      if(!pvHtmlEl||!isEditMode)return;
      pvHtmlEl.value=formatHtml(pvHtmlEl.value);
      currentHtml=pvHtmlEl.value;
      syncCodeEditor();
      rerenderFromCurrentHtml();
      isDirty=(currentHtml!==origFormatted&&currentHtml!==origHtml);
      syncDirtyUI();
    });
  }
  var syncDirtyUI=function(){
    if(resetBtn)resetBtn.style.display=isDirty?'inline-block':'none';
    if(applyGroup)applyGroup.style.display=isDirty?'inline-flex':'none';
  };
  if(pvHtmlEl){
    pvHtmlEl.value=origFormatted;
    syncCodeEditor();
    pvHtmlEl.addEventListener('scroll',function(){
      if(pvCodeHl){pvCodeHl.scrollTop=pvHtmlEl.scrollTop;pvCodeHl.scrollLeft=pvHtmlEl.scrollLeft;}
      if(pvGutter)pvGutter.scrollTop=pvHtmlEl.scrollTop;
    });
    pvHtmlEl.addEventListener('input',function(){
      currentHtml=pvHtmlEl.value;
      isDirty=(currentHtml!==origFormatted&&currentHtml!==origHtml);
      syncCodeEditor();
      syncDirtyUI();
      if(curViewMode==='split'){
        clearTimeout(liveRenderTimer);
        liveRenderTimer=setTimeout(function(){rerenderFromCurrentHtml();},120);
      }
    });
    pvHtmlEl.addEventListener('keydown',function(e){
      if(e.key==='Tab'&&isEditMode){
        e.preventDefault();
        var s=pvHtmlEl.selectionStart,en=pvHtmlEl.selectionEnd;
        pvHtmlEl.value=pvHtmlEl.value.slice(0,s)+'  '+pvHtmlEl.value.slice(en);
        pvHtmlEl.selectionStart=pvHtmlEl.selectionEnd=s+2;
        pvHtmlEl.dispatchEvent(new Event('input'));
      }
    });
  }
  var lb=document.getElementById('pv-lb');
  var closeLb=function(){lb.classList.remove('open');};
  lb.addEventListener('click',function(e){if(e.target===lb||e.target.classList.contains('pv-lb-x'))closeLb();});
  document.addEventListener('keydown',function(e){if(e.key==='Escape')closeLb();});
  var openLb=function(t,h){document.getElementById('pv-lb-t').textContent=t||'Figure';document.getElementById('pv-lb-b').innerHTML=h||'';lb.classList.add('open');};
  var mediaTok=${JSON.stringify(mediaTok).replace(/</g, '\\u003c')};
  var previewArtId=${JSON.stringify(artId || '').replace(/</g, '\\u003c')};
  var previewArtTitle=${JSON.stringify(artTitle || '').replace(/</g, '\\u003c')};
  var previewNumericId=${JSON.stringify(numericId || '').replace(/</g, '\\u003c')};
  var hydrateRenderedCard=function(){
    if(!pvRendEl)return;
    pvRendEl.querySelectorAll('.note,.caution,.warning,.danger,.important').forEach(function(el){
      if(el.classList.contains('tko-box'))return;
      var cls=el.classList.contains('warning')?'warning':el.classList.contains('danger')?'danger':el.classList.contains('caution')?'caution':el.classList.contains('important')?'important':'note';
      var defTitle=cls.charAt(0).toUpperCase()+cls.slice(1)+':';
      var html=el.innerHTML.trim();
      var m=html.match(/^\\s*(?:<(?:strong|b)[^>]*>)?\\s*(Note|Caution|Warning|Danger|Important)\\s*:?\\s*(?:<\\/(?:strong|b)>)?\\s*:?\\s*/i);
      var title=m?(m[1].charAt(0).toUpperCase()+m[1].slice(1).toLowerCase()+':'):defTitle;
      var rest=m?html.slice(m[0].length):html;
      el.classList.add('tko-box','is-'+cls);
      el.innerHTML='<div class="tko-box-hdr">'+title+'</div><div class="tko-box-body">'+rest+'</div>';
    });
    pvRendEl.querySelectorAll('table').forEach(function(tb){if(tb.parentElement&&tb.parentElement.classList.contains('tko-tbl-wrap'))return;var w=document.createElement('div');w.className='tko-tbl-wrap';tb.parentNode.insertBefore(w,tb);w.appendChild(tb);});
    var targets=Array.from(pvRendEl.querySelectorAll('.ref-target'));
    var findTarget=function(el,idx){
      var sib=el.nextElementSibling;while(sib){if(sib.classList&&sib.classList.contains('ref-target'))return sib;if(sib.classList&&(sib.classList.contains('ref-modal')||sib.classList.contains('ref-dynamic')))break;sib=sib.nextElementSibling;}
      var cur=el.parentElement;
      if(cur){var ps=cur.nextElementSibling;while(ps){if(ps.classList&&ps.classList.contains('ref-target'))return ps;if(ps.querySelector&&ps.querySelector('.ref-modal,.ref-dynamic'))break;ps=ps.nextElementSibling;}}
      return targets[idx]||targets[0]||null;
    };
    Array.from(pvRendEl.querySelectorAll('.ref-modal,.ref-dynamic')).forEach(function(m,idx){
      if(m.classList.contains('ref-dynamic')){
        m.setAttribute('data-pv-orig-title',m.getAttribute('title')||'');
        m.title='Click to expand/collapse figure';
        m.addEventListener('click',function(){if(isEditMode)return;var t=findTarget(m,idx);if(!t)return;var open=t.classList.toggle('is-open');m.classList.toggle('is-open',open);});
      }else{
        m.setAttribute('data-pv-orig-title',m.getAttribute('title')||'');
        m.title='Click to view figure';
        m.addEventListener('click',function(){if(isEditMode)return;var t=findTarget(m,idx);if(t)openLb(m.textContent.trim()||'Figure',t.innerHTML);});
      }
    });
    pvRendEl.querySelectorAll('img').forEach(function(im){
      if(im.closest('.ref-target'))return;
      im.addEventListener('click',function(){if(isEditMode)return;openLb(im.alt||'Figure',im.outerHTML);});
    });
    pvRendEl.querySelectorAll('a[href]').forEach(function(a){
      var href=a.getAttribute('href')||'';
      if(!href||href.startsWith('#')||href.startsWith('javascript:'))return;
      if(!a.hasAttribute('data-pv-orig-target'))a.setAttribute('data-pv-orig-target',a.getAttribute('target')||'');
      a.setAttribute('target','_blank');
      a.setAttribute('rel','noopener');
      a.addEventListener('click',function(e){
        if(isEditMode){e.preventDefault();return;}
        if(/\\/media-server\\/v1\\/asset\\//i.test(href)){
          e.preventDefault();
          var newTab=window.open('','_blank');
          if(newTab){try{newTab.document.write('<div style="font-family:system-ui,sans-serif;padding:28px;color:#334155;font-size:14px;">Opening Media Server file...</div>');}catch(_){}}
          if(window.opener&&!window.opener.closed&&typeof window.opener.__epilotOpenProtectedMedia==='function'){
            window.opener.__epilotOpenProtectedMedia(a.href,newTab,previewArtId);
            return;
          }
          var liveTok=mediaTok;
          try{var sa=JSON.parse(sessionStorage.getItem('epilot_media_auth_v1')||'null');if(sa&&sa.token)liveTok=sa.token;}catch(_){}
          if(!liveTok){
            if(newTab&&!newTab.closed)newTab.close();
            alert('Connect Media Server in ePilot (Media Linker tab) to open this protected file.');
          }
        }
      });
    });
  };
  var extractCleanHtmlFromCard=function(){
    if(!pvRendEl)return currentHtml;
    var cl=pvRendEl.cloneNode(true);
    cl.querySelectorAll('.tko-tbl-wrap').forEach(function(w){
      while(w.firstChild)w.parentNode.insertBefore(w.firstChild,w);
      w.remove();
    });
    cl.querySelectorAll('.tko-box').forEach(function(box){
      var hdr=box.querySelector('.tko-box-hdr');
      var body=box.querySelector('.tko-box-body');
      var titleTxt=hdr?hdr.textContent.trim():'';
      var bodyHtmlInner=body?body.innerHTML.trim():box.innerHTML.trim();
      box.classList.remove('tko-box','is-note','is-caution','is-warning','is-danger','is-important');
      box.innerHTML=titleTxt?(titleTxt+' '+bodyHtmlInner):bodyHtmlInner;
    });
    cl.querySelectorAll('.ref-target.is-open,.ref-dynamic.is-open').forEach(function(el){el.classList.remove('is-open');});
    cl.querySelectorAll('[data-pv-orig-title]').forEach(function(el){
      var ot=el.getAttribute('data-pv-orig-title');
      if(ot)el.setAttribute('title',ot);else el.removeAttribute('title');
      el.removeAttribute('data-pv-orig-title');
    });
    cl.querySelectorAll('[data-pv-orig-target]').forEach(function(a){
      var ot=a.getAttribute('data-pv-orig-target');
      if(ot)a.setAttribute('target',ot);else a.removeAttribute('target');
      if(!ot)a.removeAttribute('rel');
      a.removeAttribute('data-pv-orig-target');
    });
    return cl.innerHTML.trim();
  };
  if(pvRendEl)pvRendEl.addEventListener('input',function(){
    if(!isEditMode)return;
    currentHtml=extractCleanHtmlFromCard();
    if(pvHtmlEl)pvHtmlEl.value=formatHtml(currentHtml);
    syncCodeEditor();
    isDirty=(currentHtml!==origHtml);
    syncDirtyUI();
  });
  var rerenderFromCurrentHtml=function(){
    if(!pvRendEl)return;
    pvRendEl.innerHTML=currentHtml;
    hydrateRenderedCard();
  };
  var getLivePlainText=function(){
    var wasHidden=pvRendEl&&pvRendEl.style.display==='none';
    if(wasHidden)pvRendEl.style.display='block';
    var t=pvRendEl?(pvRendEl.innerText||''):'';
    if(wasHidden)pvRendEl.style.display='none';
    return t.replace(/\\r\\n/g,'\\n').replace(/\\n{3,}/g,'\\n\\n').trim()||rawTextFallback;
  };
  hydrateRenderedCard();
  if(pvTxtEl)pvTxtEl.textContent=getLivePlainText();
  if(pvSplitBar&&pvWrap){
    var SP_KEY='epilot_pv_split_pct';
    var setSplitPct=function(pct){
      var c=Math.max(25,Math.min(75,Math.round(pct*10)/10));
      pvWrap.style.setProperty('--split-l',c+'%');
      return c;
    };
    try{var spSaved=parseFloat(localStorage.getItem(SP_KEY)||'');if(spSaved>=25&&spSaved<=75)setSplitPct(spSaved);}catch(_){}
    var spDrag=false;
    pvSplitBar.addEventListener('mousedown',function(e){
      e.preventDefault();spDrag=true;pvSplitBar.classList.add('dragging');
      document.body.style.cursor='col-resize';document.body.style.userSelect='none';
    });
    window.addEventListener('mousemove',function(e){
      if(!spDrag)return;
      setSplitPct((e.clientX/Math.max(1,window.innerWidth))*100);
    });
    window.addEventListener('mouseup',function(){
      if(!spDrag)return;
      spDrag=false;pvSplitBar.classList.remove('dragging');
      document.body.style.cursor='';document.body.style.userSelect='';
      try{var v=parseFloat(getComputedStyle(pvWrap).getPropertyValue('--split-l'));if(v>=25&&v<=75)localStorage.setItem(SP_KEY,String(v));}catch(_){}
    });
    pvSplitBar.addEventListener('dblclick',function(){
      setSplitPct(50);try{localStorage.setItem(SP_KEY,'50');}catch(_){}
    });
  }
  var modeBtn=document.getElementById('pv-btn-mode');
  if(modeBtn){
    modeBtn.addEventListener('click',function(){
      var nextSplit=curViewMode!=='split';
      curViewMode=nextSplit?'split':'rendered';
      document.body.classList.toggle('is-split-body',nextSplit);
      if(pvWrap)pvWrap.classList.toggle('is-split',nextSplit);
      modeBtn.classList.toggle('active',nextSplit);
      modeBtn.textContent=nextSplit?'Live Editor':'Preview Only';
      if(pvCodeWrap)pvCodeWrap.style.display=nextSplit?'flex':'none';
      if(pvRendPane)pvRendPane.style.display='block';
      if(pvRendEl)pvRendEl.style.display='block';
      if(nextSplit)syncCodeEditor();
      else if(isDirty)rerenderFromCurrentHtml();
    });
  }
  if(resetBtn)resetBtn.addEventListener('click',function(){
    currentHtml=origHtml;
    isDirty=false;
    if(pvHtmlEl)pvHtmlEl.value=origFormatted;
    syncCodeEditor();
    rerenderFromCurrentHtml();
    if(pvTxtEl)pvTxtEl.textContent=getLivePlainText();
    syncDirtyUI();
    showEditMsg('Reverted to original HTML.','ok');
  });
  if(applyBtn)applyBtn.addEventListener('click',async function(){
    if(!window.opener||window.opener.closed||typeof window.opener.__epilotApplyPreviewHtml!=='function'){
      showEditMsg('eGain tab with ePilot is no longer connected. Use Copy HTML and paste into eGain instead.','err');
      return;
    }
    applyBtn.disabled=true;
    var origLbl=applyBtn.textContent;
    applyBtn.textContent='Applying\u2026';
    try{
      var mode=applyModeEl?applyModeEl.value:'checkin';
      if(inZzzArchive&&mode==='publish'){
        showEditMsg('SAFETY STOP: Publishing inside Zzz Archive is permanently blocked. Switch to Check-In.','err');
        return;
      }
      var res=await window.opener.__epilotApplyPreviewHtml(previewNumericId,currentHtml,mode,previewFolderPath,previewArtId,previewArtTitle);
      if(res&&res.ok){
        setEditMode(false);
        origHtml=currentHtml;
        origFormatted=pvHtmlEl?pvHtmlEl.value:formatHtml(currentHtml);
        isDirty=false;
        rerenderFromCurrentHtml();
        syncDirtyUI();
        showEditMsg(res.msg||'\u2713 Applied to eGain!','ok');
      }else{
        showEditMsg((res&&res.reason)||'Could not apply HTML to eGain.','warn');
      }
    }catch(err){
      showEditMsg('Could not apply HTML: '+((err&&err.message)||'unknown error'),'err');
    }finally{
      applyBtn.disabled=false;
      applyBtn.textContent=origLbl;
    }
  });
  var propsBtn=document.getElementById('pv-btn-props');
  if(propsBtn)propsBtn.addEventListener('click',function(){
    var d=document.getElementById('pv-details');
    if(!d)return;
    var o=d.style.display==='none';
    d.style.display=o?'grid':'none';
    propsBtn.textContent=o?'Hide Props':'Properties';
  });
  var copyWithFlash=function(str,btn){
    var origHtml=btn.getAttribute('data-orig-html')||btn.innerHTML;
    btn.setAttribute('data-orig-html',origHtml);
    var ok=function(){
      btn.innerHTML='<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';
      btn.style.background='rgba(16,185,129,0.22)';
      btn.style.color='#6ee7b7';
      btn.style.borderColor='#10b981';
      clearTimeout(btn._ct);
      btn._ct=setTimeout(function(){btn.innerHTML=origHtml;btn.style.background='';btn.style.color='';btn.style.borderColor='';},1400);
    };
    var fb=function(){
      var ta=document.createElement('textarea');
      ta.value=str||'';
      ta.style.cssText='position:fixed;opacity:0;left:-9999px;top:0;';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      try{if(document.execCommand('copy'))ok();}catch(e){}
      ta.remove();
    };
    if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(str||'').then(ok,fb);}
    else{fb();}
  };
  var cHtml=document.getElementById('pv-btn-copy-html');
  if(cHtml)cHtml.addEventListener('click',function(){copyWithFlash(pvHtmlEl?pvHtmlEl.value:formatHtml(currentHtml),cHtml);});
  var pdfBtn=document.getElementById('pv-btn-pdf');
  if(pdfBtn)pdfBtn.addEventListener('click',function(){if(isDirty)rerenderFromCurrentHtml();window.print();});
})();
</${'script'}>
</body>
</html>`;
    const blob = new Blob([previewHtml], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const win = window.open(url, '_blank');
    if (!win) {
      showPanelToast('Popup blocked — allow popups for eGain to open Article Preview.', 'warn');
      URL.revokeObjectURL(url);
      return;
    }
    setTimeout(() => { try { URL.revokeObjectURL(url); } catch (_) {} }, 60000);
  }

  if (ui.btnPreview) {
    ui.btnPreview.addEventListener('click', openCurrentArticlePreview);
  }

  ui.btnRefresh.addEventListener('click', async () => {
    if (state.running && !window.confirm('ePilot is currently running. Stop and check for updates?')) return;
    const verTxt = ui.btnRefresh.querySelector('#egs-ver-txt');
    const resetVerBtn = () => {
      ui.btnRefresh.disabled = false;
      ui.btnRefresh.classList.remove('is-checking', 'is-ok', 'is-pulling');
      if (verTxt) verTxt.textContent = `v${VERSION}`;
    };
    ui.btnRefresh.disabled = true;
    ui.btnRefresh.classList.remove('is-ok', 'is-pulling');
    ui.btnRefresh.classList.add('is-checking');
    if (verTxt) verTxt.textContent = 'Checking…';
    try {
      const resp = await fetch(`${LIVE_VERSION_URL}?t=${Date.now()}`, { cache: 'no-store' });
      if (resp.ok) {
        const info = await resp.json();
        if (info && info.version === VERSION) {
          ui.btnRefresh.disabled = false;
          ui.btnRefresh.classList.remove('is-checking');
          ui.btnRefresh.classList.add('is-ok');
          if (verTxt) verTxt.textContent = `✓ v${VERSION}`;
          showPanelToast(`Already on latest (v${VERSION})`, 'ok');
          clearTimeout(ui.btnRefresh._verTimer);
          ui.btnRefresh._verTimer = setTimeout(resetVerBtn, 1800);
          return;
        }
        ui.btnRefresh.classList.add('is-pulling');
        if (verTxt) verTxt.textContent = `↓ v${info.version || 'latest'}`;
        showPanelToast(`Pulling update v${VERSION} → v${info.version || 'latest'}...`, 'warn');
      }
    } catch (_) {}
    state.stopRequested = true;
    window.__epilotJustUpdatedFrom = VERSION;
    const sc = document.createElement('script');
    sc.src = `${LIVE_SCRIPT_URL}?t=${Date.now()}`;
    sc.onerror = () => {
      delete window.__epilotJustUpdatedFrom;
      resetVerBtn();
      showPanelToast('Could not reach GitHub Pages (network/firewall blocked)', 'error');
    };
    document.head.appendChild(sc);
  });
  const onDocMouseDownTabMenu = (e) => {
    if (tabMenuOpen && ui.tabWrap && !ui.tabWrap.contains(e.target)) setTabMenuOpen(false);
  };
  const onDocKeyDownTabMenu = (e) => {
    if (!tabMenuOpen) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      setTabMenuOpen(false);
      ui.tabTrigger?.focus();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const idx = Math.max(0, TOOL_TABS.findIndex((t) => t.key === tabHoveredKey));
      const next = Math.max(0, Math.min(TOOL_TABS.length - 1, idx + (e.key === 'ArrowDown' ? 1 : -1)));
      renderTabPreview(TOOL_TABS[next].key);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      switchTab(tabHoveredKey);
      setTabMenuOpen(false);
    }
  };
  document.addEventListener('mousedown', onDocMouseDownTabMenu);
  document.addEventListener('keydown', onDocKeyDownTabMenu);

  const KEEPALIVE_STORAGE_KEY = 'epilot_keepalive_v1';
  let keepAliveOn = false;
  let keepAliveWorker = null;
  let keepAliveInterval = null;
  let keepAliveLockRelease = null;
  let keepAliveLastPingAt = 0;
  let keepAliveTickCount = 0;

  function updateKeepAliveBtnUI() {
    if (!ui.btnKeepAlive) return;
    ui.btnKeepAlive.classList.toggle('is-on', keepAliveOn);
    ui.btnKeepAlive.setAttribute('aria-pressed', keepAliveOn ? 'true' : 'false');
    ui.btnKeepAlive.title = keepAliveOn ? 'Keep-Alive (On)' : 'Keep-Alive (Off)';
  }

  function tryDismissIdleSessionModal() {
    try {
      const modals = Array.from(document.querySelectorAll('[role="dialog"], [role="alertdialog"], [aria-modal="true"], .modal-dialog, .modal-content, [class*="modal" i], [class*="dialog" i]'));
      for (const m of modals) {
        if (!isElVisible(m) || panel.contains(m)) continue;
        const txt = cleanText(m.textContent || '');
        if (!txt) continue;
        if (!/session.*expir|inactiv|timed?\s*out|still\s+there|stay\s+signed\s+in|continue\s+session|extend.*session/i.test(txt)) continue;
        const btns = Array.from(m.querySelectorAll('button, [role="button"], a, input[type="button"]')).filter((b) => isElVisible(b) && !panel.contains(b));
        const stayBtn = btns.find((b) => /^(continue|stay\s*signed\s*in|keep\s*working|extend|yes|ok|resume)$/i.test(cleanText(b.textContent || b.value || '')));
        if (stayBtn) {
          stayBtn.click();
          return true;
        }
      }
    } catch (_) {}
    return false;
  }

  async function sendKeepAlivePing() {
    if (!keepAliveOn) return;
    keepAliveLastPingAt = Date.now();
    try {
      // Harmless client activity signals to reset eGain SPA idle timers
      const x = 1 + (keepAliveLastPingAt % 5);
      document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: x, clientY: x }));
      window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: x, clientY: x }));
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', bubbles: true }));
    } catch (_) {}
    try {
      // Real authenticated eGain ws/v20 API ping to keep the server session alive
      const hdrs = getEgainApiHeaders();
      const fId = parseFolderIdFromUrl();
      const pingUrl = fId
        ? `/system/ws/v20/internal/kb/folder?fetchChildrenCount&parent=${encodeURIComponent(fId)}&$pagesize=1&$pagenum=1&$lang=en-us`
        : '/system/ws/v20/internal/kb/folder?$pagesize=1&$pagenum=1&$lang=en-us';
      rawFetch(pingUrl, { method: 'GET', credentials: 'include', headers: hdrs, cache: 'no-store' }).catch(() => {});
      rawFetch('/system/web/apps/kb/work/', { method: 'HEAD', credentials: 'include', cache: 'no-store' }).catch(() => {});
    } catch (_) {}
    updateKeepAliveBtnUI();
  }

  function stopKeepAliveLoop() {
    if (keepAliveWorker) {
      try { keepAliveWorker.terminate(); } catch (_) {}
      keepAliveWorker = null;
    }
    if (keepAliveInterval) {
      clearInterval(keepAliveInterval);
      keepAliveInterval = null;
    }
    if (keepAliveLockRelease) {
      try { keepAliveLockRelease(); } catch (_) {}
      keepAliveLockRelease = null;
    }
  }

  function startKeepAliveLoop() {
    stopKeepAliveLoop();
    keepAliveTickCount = 0;
    // Hold a Web Lock so Chrome/Edge never freezes or puts the eGain tab to sleep while you're in another app
    try {
      if (navigator.locks && navigator.locks.request) {
        navigator.locks.request('epilot-keepalive-tab-lock', () => new Promise((resolve) => {
          keepAliveLockRelease = resolve;
        })).catch(() => {});
      }
    } catch (_) {}
    sendKeepAlivePing();
    const onTick = () => {
      if (!keepAliveOn) return;
      tryDismissIdleSessionModal();
      keepAliveTickCount++;
      // Every 4 ticks * 15s = 1 minute
      if (keepAliveTickCount >= 4) {
        keepAliveTickCount = 0;
        sendKeepAlivePing();
      }
    };
    try {
      const blob = new Blob(['setInterval(function(){postMessage(1);},15000);'], { type: 'application/javascript' });
      const wUrl = URL.createObjectURL(blob);
      const w = new Worker(wUrl);
      URL.revokeObjectURL(wUrl);
      w.onmessage = onTick;
      keepAliveWorker = w;
    } catch (_) {
      keepAliveInterval = setInterval(onTick, 15000);
    }
  }

  function setKeepAlive(enabled, notify = true) {
    keepAliveOn = Boolean(enabled);
    try { localStorage.setItem(KEEPALIVE_STORAGE_KEY, keepAliveOn ? '1' : '0'); } catch (_) {}
    if (keepAliveOn) {
      startKeepAliveLoop();
      if (notify) showPanelToast('Keep-Alive: ON', 'ok');
    } else {
      stopKeepAliveLoop();
      if (notify) showPanelToast('Keep-Alive: OFF', 'warn');
    }
    updateKeepAliveBtnUI();
  }

  if (ui.btnKeepAlive) {
    ui.btnKeepAlive.addEventListener('click', () => setKeepAlive(!keepAliveOn, true));
    try {
      if (localStorage.getItem(KEEPALIVE_STORAGE_KEY) === '1') setKeepAlive(true, false);
      else updateKeepAliveBtnUI();
    } catch (_) {
      updateKeepAliveBtnUI();
    }
  }

  const cleanupPanel = () => {
    state.stopRequested = true;
    stopKeepAliveLoop();
    clearInterval(syncTimer);
    document.removeEventListener('mousedown', onDocMouseDownTabMenu);
    document.removeEventListener('keydown', onDocKeyDownTabMenu);
    document.removeEventListener('visibilitychange', onVisChangeTitle);
    window.removeEventListener('focus', onVisChangeTitle);
    document.title = origDocTitle;
  };
  window.__epilotCleanup = cleanupPanel;

  ui.btnClose.addEventListener('click', () => {
    cleanupPanel();
    panel.remove();
  });

  function flashButtonFeedback(btn, label = 'Saved!') {
    if (!btn) return;
    if (!btn.dataset.origHtml) btn.dataset.origHtml = btn.innerHTML;
    if (btn._flashTimer) clearTimeout(btn._flashTimer);
    const origBg = btn.dataset.origBg != null ? btn.dataset.origBg : (btn.dataset.origBg = btn.style.background || '');
    const origColor = btn.dataset.origColor != null ? btn.dataset.origColor : (btn.dataset.origColor = btn.style.color || '');
    const origBorder = btn.dataset.origBorder != null ? btn.dataset.origBorder : (btn.dataset.origBorder = btn.style.borderColor || '');
    btn.innerHTML = `${SVG.apply}<span>${label}</span>`;
    if (btn.classList.contains('egs-btn-soft')) {
      btn.style.background = '#ecfdf5';
      btn.style.color = '#047857';
      btn.style.borderColor = '#34d399';
    }
    btn._flashTimer = setTimeout(() => {
      btn.innerHTML = btn.dataset.origHtml;
      btn.style.background = origBg;
      btn.style.color = origColor;
      btn.style.borderColor = origBorder;
      btn._flashTimer = null;
    }, 1400);
  }

  ui.btnXlsx.addEventListener('click', () => { exportExcel(); flashButtonFeedback(ui.btnXlsx, 'Saved!'); });
  function isSafeAutoFixableFinding(f) {
    const l = String((f && f.location) || '').toLowerCase();
    return l.includes('root wrapper') || l.includes('body paragraph') || l.includes('main section id') || l.includes('lists') || l.includes('notices') || l.includes('pdf link class') || l.includes('dwg link class') || l.includes('semantic markup') || l.includes('linked text formatting') || l.includes('image triggers') || l.includes('unit notation') || l.includes('broken image') || l.includes('unlinked image') || l.includes('linked pdf') || l.includes('broken article link') || l.includes('unlinked article');
  }

  function detectMediaFolderFromScannedArticles() {
    const counts = new Map();
    const re = /\/media-server\/public\/inline\/[^/]+\/[^/]+\/([^/?#]+)\//gi;
    for (const a of (state.articles || [])) {
      if (!a || !a.bodyHtml) continue;
      let m;
      while ((m = re.exec(a.bodyHtml)) !== null) {
        const fn = cleanText(m[1] || '');
        if (fn && !/^(graphic|pdf|dwg|doc|misc)$/i.test(fn)) {
          counts.set(fn, (counts.get(fn) || 0) + 1);
        }
      }
    }
    let best = '', bestN = 0;
    for (const [k, n] of counts.entries()) {
      if (n > bestN) { best = k; bestN = n; }
    }
    if (best) return best;
    if (ui.medFolder && cleanText(ui.medFolder.value)) return cleanText(ui.medFolder.value);
    if (mediaState.map && mediaState.map.folderName) return cleanText(mediaState.map.folderName);
    return '';
  }

  async function ensureReviewMediaMap() {
    const folderName = cleanText((ui.revMedFolder && ui.revMedFolder.value) || detectMediaFolderFromScannedArticles());
    if (!folderName) return { map: null, warn: 'No Media Server folder name specified.' };
    if (mediaState.map && mediaState.map.files && cleanText(mediaState.map.folderName).toLowerCase() === folderName.toLowerCase()) {
      return { map: mediaState.map, warn: '' };
    }
    if (!hasValidMediaAuth()) {
      return { map: null, warn: `Connect Media Server in ePilot to auto-fix media in "${folderName}".` };
    }
    try {
      const fetched = await fetchMediaMapDirectly(folderName, null);
      if (fetched && mediaState.map && mediaState.map.files) return { map: mediaState.map, warn: '' };
      return { map: null, warn: `Could not auto-select Media Server folder "${folderName}".` };
    } catch (err) {
      return { map: null, warn: `Media Server lookup failed for "${folderName}": ${err.message || err}` };
    }
  }

  async function autoFixMediaAndLinksInHtml(rawHtml, onlyLoc = '', aliasCache = new Map()) {
    const scope = String(onlyLoc || '').toLowerCase();
    const allowMedia = !scope || scope.includes('broken image') || scope.includes('unlinked image') || scope.includes('linked pdf');
    const allowArt = !scope || scope.includes('broken article link') || scope.includes('unlinked article');
    const wrap = document.createElement('div');
    wrap.innerHTML = String(rawHtml || '');
    const applied = [];
    let warn = '';

    // A. Media Server URL auto-fix (broken images & unlinked PDFs/DWGs/docs)
    if (allowMedia) {
      const mediaCheck = await ensureReviewMediaMap();
      const mapFiles = mediaCheck.map && mediaCheck.map.files ? mediaCheck.map.files : null;
      if (!mapFiles) {
        if (mediaCheck.warn) warn = mediaCheck.warn;
      } else {
        const lookupFile = (rawUrl) => {
          const clean = String(rawUrl || '').split(/[?#]/)[0].trim();
          const fname = clean.split('/').pop() || '';
          if (!fname) return null;
          let dec = fname;
          try { dec = decodeURIComponent(fname); } catch (_) {}
          return mapFiles[dec.toLowerCase()] || mapFiles[fname.toLowerCase()] || null;
        };
        let imgFixed = 0;
        wrap.querySelectorAll('img[src]').forEach((im) => {
          const curSrc = (im.getAttribute('src') || '').trim();
          if (!curSrc || curSrc.startsWith('data:')) return;
          const hit = lookupFile(curSrc);
          const realUrl = hit && (typeof hit === 'string' ? hit : hit.url);
          if (realUrl && curSrc !== realUrl) {
            im.setAttribute('src', realUrl);
            if (im.hasAttribute('data-cke-saved-src')) im.setAttribute('data-cke-saved-src', realUrl);
            imgFixed++;
          }
        });
        if (imgFixed) applied.push(`re-linked ${imgFixed} image(s)`);

        let fileFixed = 0;
        wrap.querySelectorAll('a[href]').forEach((lnk) => {
          const curHref = (lnk.getAttribute('href') || '').trim();
          if (!curHref || curHref.startsWith('#') || curHref.startsWith('javascript:') || /^void\(0\)$/i.test(curHref)) return;
          if (!/\.(pdf|dwg|docx?|xlsx?|pptx?|zip)(?:[?#]|$)/i.test(curHref)) return;
          const hit = lookupFile(curHref);
          const realUrl = hit && (typeof hit === 'string' ? hit : hit.url);
          if (realUrl && curHref !== realUrl) {
            lnk.setAttribute('href', realUrl);
            if (lnk.hasAttribute('data-cke-saved-href')) lnk.setAttribute('data-cke-saved-href', realUrl);
            if (/\.pdf(?:[?#]|$)/i.test(realUrl) && !lnk.classList.contains('pdf') && !lnk.classList.contains('dwg')) lnk.classList.add('pdf');
            else if (/\.dwg(?:[?#]|$)/i.test(realUrl) && !lnk.classList.contains('dwg')) lnk.classList.add('dwg');
            fileFixed++;
          }
        });
        if (fileFixed) applied.push(`re-linked ${fileFixed} file(s)`);
      }
    }

    // B. Broken article links (malformed eGainArticleLink or bare .htm) via exact unique title match in scanned articles
    if (allowArt) {
      const titleBuckets = new Map();
      for (const art of (state.articles || [])) {
        if (!art || art.recordType !== 'Article' || !art.title) continue;
        const k = cleanText(art.title).toLowerCase();
        if (!titleBuckets.has(k)) titleBuckets.set(k, []);
        titleBuckets.get(k).push(art);
      }
      const uniqueByTitle = new Map();
      for (const [k, arr] of titleBuckets.entries()) {
        if (arr.length === 1) uniqueByTitle.set(k, arr[0]);
      }
      const uuidRe = /^DO_NOT_MODIFY:ARTICLE_LINK_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      const sampleNumId = parseArticleIdFromUrl() || parseFolderIdFromUrl() || '';
      let artFixed = 0;
      const anchors = Array.from(wrap.querySelectorAll('a'));
      for (const lnk of anchors) {
        const durl = (lnk.getAttribute('data-url') || '').trim();
        const href = (lnk.getAttribute('href') || '').trim();
        const isMalformedNative = (lnk.classList.contains('eGainArticleLink') || /^DO_NOT_MODIFY:ARTICLE_LINK_/i.test(durl)) && !uuidRe.test(durl);
        const isLocalHtm = !isMalformedNative && /\.html?(?:[#?]|$)/i.test(href) && !/^https?:\/\//i.test(href);
        if (!isMalformedNative && !isLocalHtm) continue;

        let candKey = '';
        if (isLocalHtm) {
          let base = href.split(/[?#]/)[0].split('/').pop().replace(/\.html?$/i, '');
          try { base = decodeURIComponent(base); } catch (_) {}
          candKey = cleanText(base).toLowerCase();
        }
        if (!candKey || !uniqueByTitle.has(candKey)) {
          candKey = cleanText(lnk.textContent || '').toLowerCase();
        }
        const target = uniqueByTitle.get(candKey);
        if (!target) continue;
        try {
          const linkAlias = await fetchArticleLinkAlias(target, aliasCache, sampleNumId);
          if (linkAlias) {
            const token = `DO_NOT_MODIFY:ARTICLE_LINK_${linkAlias}`;
            lnk.classList.add('eGainArticleLink');
            lnk.setAttribute('data-url', token);
            lnk.setAttribute('href', 'void(0)');
            if (lnk.hasAttribute('data-cke-saved-href')) lnk.setAttribute('data-cke-saved-href', 'void(0)');
            artFixed++;
          }
        } catch (_) {}
      }
      if (artFixed) applied.push(`re-linked ${artFixed} article link(s)`);
    }

    const outHtml = wrap.innerHTML.trim();
    return { html: outHtml, changed: applied.length > 0 && outHtml !== String(rawHtml || '').trim(), applied, warn };
  }

  window.__epilotAutoFixMediaAndLinks = async (rawHtml, onlyLoc = '') => {
    return await autoFixMediaAndLinksInHtml(rawHtml, onlyLoc, new Map());
  };

  function autoFixArticleHtmlSafe(rawHtml) {
    const wrap = document.createElement('div');
    wrap.innerHTML = String(rawHtml || '');
    const applied = [];
    // 1. Root wrapper
    const root = wrap.querySelector('#custom-article-div');
    if (!root) {
      const d = document.createElement('div');
      d.id = 'custom-article-div';
      d.setAttribute('title', 'fLoadTKOTheme');
      while (wrap.firstChild) d.appendChild(wrap.firstChild);
      wrap.appendChild(d);
      applied.push('root wrapper');
    } else if ((root.getAttribute('title') || '').trim() !== 'fLoadTKOTheme') {
      root.setAttribute('title', 'fLoadTKOTheme');
      applied.push('title="fLoadTKOTheme"');
    }
    // 2. <p> -> <div>
    const ps = Array.from(wrap.querySelectorAll('p'));
    if (ps.length) {
      ps.forEach((p) => {
        const d = document.createElement('div');
        Array.from(p.attributes).forEach((at) => d.setAttribute(at.name, at.value));
        while (p.firstChild) d.appendChild(p.firstChild);
        p.replaceWith(d);
      });
      applied.push(`${ps.length} <p>→<div>`);
    }
    // 3. Main section IDs (a, b, c...)
    const secs = Array.from(wrap.querySelectorAll('.section')).filter((el) => !el.parentElement || !el.parentElement.closest('.section'));
    const idMap = new Map();
    let changedIds = 0;
    secs.forEach((sec, i) => {
      const exp = String.fromCharCode(97 + i);
      const cur = (sec.getAttribute('id') || '').trim();
      if (cur !== exp) {
        if (cur) idMap.set(cur, exp);
        sec.setAttribute('id', exp);
        changedIds++;
      }
    });
    if (changedIds > 0) {
      if (idMap.size > 0) {
        wrap.querySelectorAll('a[href^="#"]').forEach((lnk) => {
          const h = (lnk.getAttribute('href') || '').slice(1);
          if (idMap.has(h)) lnk.setAttribute('href', '#' + idMap.get(h));
        });
      }
      applied.push(`${changedIds} section ID(s)`);
    }
    // 4. Single-item <ul>/<ol> -> <div>
    const singles = Array.from(wrap.querySelectorAll('ul, ol')).filter((l) => Array.from(l.children).filter((c) => c.tagName === 'LI').length === 1);
    if (singles.length) {
      singles.forEach((l) => {
        const li = Array.from(l.children).find((c) => c.tagName === 'LI');
        const d = document.createElement('div');
        if (li) while (li.firstChild) d.appendChild(li.firstChild);
        l.replaceWith(d);
      });
      applied.push(`${singles.length} single-item list`);
    }
    // 5. Notices
    let nFixed = 0;
    wrap.querySelectorAll('.note, .caution, .warning').forEach((el) => {
      const kind = el.classList.contains('warning') ? 'Warning:' : el.classList.contains('caution') ? 'Caution:' : 'Note:';
      let touched = false;
      el.querySelectorAll('.label').forEach((lb) => { while (lb.firstChild) lb.parentNode.insertBefore(lb.firstChild, lb); lb.remove(); touched = true; });
      Array.from(el.children).filter((c) => c.tagName === 'P').forEach((p) => {
        const d = document.createElement('div');
        while (p.firstChild) d.appendChild(p.firstChild);
        p.replaceWith(d);
        touched = true;
      });
      const h = el.innerHTML.trim();
      const mPlural = h.match(/^\s*(?:<(?:strong|b)[^>]*>)?\s*(Notes|Cautions|Warnings)\s*:?\s*(?:<\/(?:strong|b)>)?/i);
      if (mPlural) {
        el.innerHTML = kind + h.slice(mPlural[0].length);
        touched = true;
      } else if (!el.textContent.trim().toLowerCase().startsWith(kind.toLowerCase())) {
        el.innerHTML = kind + ' ' + h;
        touched = true;
      }
      if (touched) nFixed++;
    });
    if (nFixed) applied.push(`${nFixed} notice(s)`);
    // 6. Missing class="pdf" / class="dwg"
    let clsFixed = 0;
    wrap.querySelectorAll('a[href]').forEach((lnk) => {
      const h = (lnk.getAttribute('href') || '').trim();
      if (/\.pdf(?:[?#]|$)/i.test(h) && !lnk.classList.contains('pdf') && !lnk.classList.contains('dwg')) {
        lnk.classList.add('pdf'); clsFixed++;
      } else if (/\.dwg(?:[?#]|$)/i.test(h) && !lnk.classList.contains('dwg')) {
        lnk.classList.add('dwg'); clsFixed++;
      }
    });
    if (clsFixed) applied.push(`${clsFixed} pdf/dwg class`);
    // 7. <b>/<i> -> <strong>/<em>
    const leg = Array.from(wrap.querySelectorAll('b, i'));
    if (leg.length) {
      leg.forEach((el) => {
        const rep = document.createElement(el.tagName === 'B' ? 'strong' : 'em');
        Array.from(el.attributes).forEach((at) => rep.setAttribute(at.name, at.value));
        while (el.firstChild) rep.appendChild(el.firstChild);
        el.replaceWith(rep);
      });
      applied.push(`${leg.length} <b>/<i>`);
    }
    // 8. Remove emphasis inside links/triggers
    let unf = 0;
    wrap.querySelectorAll('a, .ref-modal, .ref-dynamic').forEach((el) => {
      el.querySelectorAll('em, strong, b, i').forEach((inEl) => {
        while (inEl.firstChild) inEl.parentNode.insertBefore(inEl.firstChild, inEl);
        inEl.remove();
        unf++;
      });
    });
    if (unf) applied.push(`${unf} link/trigger emphasis`);
    // 9. Unit notation (text nodes only)
    const uRe = /\b(\d+(?:\.\d+)?)(?:\s+|-)((?:V|VAC|VDC|A|Hz|kHz|MHz|W|kW|kVA|VA|mm|cm|m|g|kg|Pa|kPa|dB|°C|°F))\b/g;
    const wlk = document.createTreeWalker(wrap, NodeFilter.SHOW_TEXT, null);
    let uCnt = 0, tn;
    while ((tn = wlk.nextNode())) {
      const orig = tn.nodeValue || '';
      const next = orig.replace(uRe, (_, num, unit) => { uCnt++; return num + unit; });
      if (next !== orig) tn.nodeValue = next;
    }
    if (uCnt) applied.push(`${uCnt} unit(s)`);
    const outHtml = wrap.innerHTML.trim();
    return { html: outHtml, changed: applied.length > 0 && outHtml !== String(rawHtml || '').trim(), applied };
  }

  function getAutoFixableScannedArticles() {
    const out = [];
    const seen = new Set();
    for (const r of (reviewState.results || [])) {
      if (!r || !Array.isArray(r.findings) || !r.findings.some((f) => f && !f._applied && isSafeAutoFixableFinding(f))) continue;
      const art = (state.articles || []).find((a) =>
        a && a.recordType === 'Article' && (
          (r.articleId && a.articleId === r.articleId) ||
          (a.folderPath === r.folderPath && a.title === r.articleTitle)
        )
      );
      if (!art) continue;
      const k = art.numericId || art.articleId || `${art.folderPath}::${art.title}`;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ art, rev: r });
    }
    return out;
  }

  async function runBulkAutoFixSafeIssues() {
    if (state.running) return;
    const targets = getAutoFixableScannedArticles();
    if (!targets.length) {
      flashQuickToast('No safe auto-fixable issues found in the current scan.', 'info', 3000);
      return;
    }
    const medHint = cleanText((ui.revMedFolder && ui.revMedFolder.value) || detectMediaFolderFromScannedArticles());
    if (!window.confirm(
      `ePilot: Auto-Fix Safe Issues on ${targets.length} article(s)?\n\n` +
      `• Fixes deterministic HTML & Style Guide issues (title="fLoadTKOTheme", <p>→<div>, section IDs, single-item lists, notice labels, pdf/dwg class, <b>/<i>, link emphasis, unit spacing).\n` +
      `• Re-links broken images & unlinked PDFs/DWGs via Media Server${medHint ? ` (folder: "${medHint}")` : ' (if connected)'}.\n` +
      `• Re-links broken article links only when there is an exact unique title match in this scan (never guesses).\n` +
      `• Save & Check-In ONLY (never auto-publishes) + Pre-Fix Backup (.json).\n\nClick OK to proceed.`
    )) return;

    state.running = true;
    state.paused = false;
    state.stopRequested = false;
    reviewState.autoFixing = true;
    activeRunTab = 'overview';
    if (ui.accuracy) ui.accuracy.style.display = 'none';
    startRunTimer('overview', false);
    renderTabRunIndicators();
    updateButtons();

    // Mark only targeted articles as pending in Live Tree so user sees live Auto-Fix progress
    const targetKeySet = new Set(targets.map(({ art }) => String(art.numericId || art.articleId || art.title || '')));
    for (const fl of (state.folders || [])) {
      let hasTarget = false;
      for (const ta of (fl.treeArticles || [])) {
        if (targetKeySet.has(String(ta.key || '')) || targets.some(({ art }) => art.folderPath === fl.path && cleanText(art.title) === cleanText(ta.title))) {
          ta.status = 'pending';
          hasTarget = true;
        }
      }
      if (hasTarget) fl.status = 'pending';
    }
    renderLiveTree(true);

    reviewState.preFixBackup = { savedAt: new Date().toISOString(), mode: 'scan-autofix-safe', rootPath: state.rootPath, articles: [] };
    const aliasCache = new Map();
    let fixedCount = 0, skippedCount = 0, errCount = 0;
    addReviewLog('✨', `Starting Auto-Fix Safe Issues on ${targets.length} article(s)...`, '#0369a1');
    if (ui.revLog) ui.revLog.scrollTop = ui.revLog.scrollHeight;

    const recomputeReviewCounts = () => {
      let clean = 0, comments = 0, linkIssues = 0;
      for (const r of (reviewState.results || [])) {
        if (!r || !Array.isArray(r.findings)) continue;
        const open = r.findings.filter((f) => f && !f._applied);
        if (open.length === 0) clean++;
        else {
          comments += open.length;
          linkIssues += open.filter((f) => f.isLinkIssue).length;
        }
      }
      reviewState.counts.clean = clean;
      reviewState.counts.comments = comments;
      reviewState.counts.linkIssues = linkIssues;
      updateStatsUI();
    };

    try {
      for (let i = 0; i < targets.length; i++) {
        if (state.stopRequested) break;
        await waitWhilePaused();
        if (state.stopRequested) break;
        const { art, rev } = targets[i];
        const label = `${art.articleId || art.numericId || ''} ${art.title}`.trim();
        const treeFolder = (state.folders || []).find((fl) => fl.path === art.folderPath || (art.folderId && fl.folderId === art.folderId));
        const treeKey = String(art.numericId || art.articleId || art.title || '');
        if (treeFolder) {
          for (const fl of (state.folders || [])) { if (fl !== treeFolder && fl.status === 'scanning') { fl.status = 'done'; fl.currentArticle = ''; } }
          treeFolder.status = 'scanning';
          treeFolder.currentArticle = art.title;
          setTreeArticleStatus(treeFolder, treeKey, art.title, 'active');
          renderLiveTree(true);
        }
        setStatus(`Auto-Fixing ${i + 1}/${targets.length}: ${art.title}`);
        setTabProgress('overview', Math.min(99, Math.round(((i + 0.5) / targets.length) * 100)));

        try {
          if (art.isCheckedOut === 'Yes' && art.checkedOutBy) {
            skippedCount++;
            if (treeFolder) setTreeArticleStatus(treeFolder, treeKey, art.title, 'skipped');
            addReviewLog('⏭️', `Skipped (checked out by ${art.checkedOutBy}): ${label}`, '#64748b');
            continue;
          }
          let liveHtml = art.bodyHtml || '';
          if (art.numericId || art.articleId) {
            try {
              const d = await egainApiGet(`/system/ws/v20/internal/kb/article/${encodeURIComponent(art.numericId || art.articleId)}/latest?$attribute=all&$lang=en-us&expandMacros=no`);
              const dArt = Array.isArray(d.article) ? d.article[0] : (d.article || {});
              const dVer = dArt && dArt.versions && Array.isArray(dArt.versions.version) ? dArt.versions.version[0] : {};
              if (dArt && dArt.checkedOutBy) {
                const who = extractUserDisplay(dArt.checkedOutBy);
                skippedCount++;
                if (treeFolder) setTreeArticleStatus(treeFolder, treeKey, art.title, 'skipped');
                addReviewLog('⏭️', `Skipped (checked out by ${who || 'another user'}): ${label}`, '#64748b');
                continue;
              }
              if (dVer && dVer.content) liveHtml = String(dVer.content).trim();
            } catch (_) {}
          }
          const fixRes = autoFixArticleHtmlSafe(liveHtml);
          const mlRes = await autoFixMediaAndLinksInHtml(fixRes.changed ? fixRes.html : liveHtml, '', aliasCache);
          const finalFixHtml = mlRes.changed ? mlRes.html : fixRes.html;
          const allApplied = [...(fixRes.applied || []), ...(mlRes.applied || [])];
          if (!fixRes.changed && !mlRes.changed) {
            skippedCount++;
            if (treeFolder) setTreeArticleStatus(treeFolder, treeKey, art.title, 'done');
            addReviewLog('⏭️', `No safe changes needed: ${label}`, '#64748b');
            continue;
          }
          reviewState.preFixBackup.articles.push({
            articleId: art.articleId,
            numericId: art.numericId,
            title: art.title,
            folderPath: art.folderPath,
            preHtml: liveHtml,
          });
          const fObj = { path: art.folderPath, folderId: art.folderId, name: art.folderName };
          await ensureAncestorChainExpanded(art.folderPath);
          await selectFolderAndWait(fObj);
          await sleep(300);
          const rowTr = await waitFor(() => getArticleRows().find((tr) => {
            const m = parseArticleRowMetadata(tr);
            return (art.articleId && m.articleId === art.articleId) || cleanText(m.title) === cleanText(art.title);
          }), 6000, 100);
          if (!rowTr) throw new Error('Article row not found in folder');
          await openArticleForAction(parseArticleRowMetadata(rowTr));
          const editReady = await ensureEditModeFor('Check-In');
          if (!editReady) throw new Error('Could not enter Edit mode');
          await setEditorBodyHtml(finalFixHtml);
          await performSave();
          let ci = await performCheckIn();
          for (let t = 0; ci !== 'done' && t < 2; t++) { await sleep(1000 + t * 600); ci = await performCheckIn(); }
          if (ci !== 'done') throw new Error('Saved, but Check-In failed');
          await sleep(250);
          art.bodyHtml = finalFixHtml;
          if (rev && Array.isArray(rev.findings)) {
            try {
              const postTmp = document.createElement('div');
              postTmp.innerHTML = finalFixHtml;
              const postText = (postTmp.innerText || postTmp.textContent || '').replace(/\u00a0/g, ' ').trim();
              const postRev = await reviewArticleForPeerCsv({
                articleId: art.articleId || art.numericId || '',
                title: art.title || 'Untitled',
                folderPath: art.folderPath || '',
                bodyHtml: finalFixHtml,
                bodyText: postText,
                testMedia: false,
              });
              const stillOpenLocs = new Set(((postRev && postRev.findings) || []).map((f) => String(f.location || '').toLowerCase()));
              for (const f of rev.findings) {
                if (f && isSafeAutoFixableFinding(f) && !stillOpenLocs.has(String(f.location || '').toLowerCase())) {
                  f._fixed = true;
                  f._applied = true;
                }
              }
            } catch (_) {
              for (const f of rev.findings) {
                if (f && isSafeAutoFixableFinding(f)) { f._fixed = true; f._applied = true; }
              }
            }
            recomputeReviewCounts();
          }
          fixedCount++;
          if (treeFolder) setTreeArticleStatus(treeFolder, treeKey, art.title, 'done');
          addReviewLog('✨', `Fixed & Checked In: ${label} (${allApplied.join(', ')})`, '#047857');
        } catch (err) {
          errCount++;
          if (treeFolder) setTreeArticleStatus(treeFolder, treeKey, art.title, 'error');
          addReviewLog('⚠️', `Auto-Fix error (${label}): ${err.message || err}`, '#be123c');
        }
        if (treeFolder) {
          const allSettled = (treeFolder.treeArticles || []).every((a) => a.status !== 'pending' && a.status !== 'active');
          if (allSettled) { treeFolder.status = 'done'; treeFolder.currentArticle = ''; }
          renderLiveTree(false);
        }
      }
      setTabProgress('overview', 100);
      const elapsed = formatDuration(getRunElapsedMs('overview'));
      const summary = `Auto-Fix done in ${elapsed}: ${fixedCount} fixed · ${skippedCount} skipped · ${errCount} error(s)`;
      setStatus('');
      if (ui.accuracy) {
        ui.accuracy.style.display = 'block';
        ui.accuracy.style.border = errCount > 0 ? '1px solid #f59e0b' : '1px solid #34d399';
        ui.accuracy.style.background = errCount > 0 ? '#fffbeb' : '#ecfdf5';
        ui.accuracy.style.color = errCount > 0 ? '#b45309' : '#047857';
        ui.accuracy.innerHTML = `<div style="font-weight:700;">${errCount > 0 ? '⚠️' : '✓'} ${escapeHtml(summary)}</div>`;
      }
      flashQuickToast(summary, errCount > 0 ? 'warn' : 'ok', 4200);
    } finally {
      state.running = false;
      state.paused = false;
      reviewState.autoFixing = false;
      pauseRunTimer('overview');
      activeRunTab = '';
      renderTabRunIndicators();
      updateButtons();
      renderLiveTree(false);
    }
  }

  ui.btnHtml.addEventListener('click', () => { exportHTMLReport(false); flashButtonFeedback(ui.btnHtml, 'Opened!'); });
  if (ui.btnHtmlDl) {
    const closeHtmlDlMenu = () => { if (ui.btnHtmlMenu) ui.btnHtmlMenu.classList.remove('open'); };
    ui.btnHtmlDl.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (!ui.btnHtmlMenu) { exportHTMLReport(true); flashButtonFeedback(ui.btnHtmlDl, 'Saved!'); return; }
      ui.btnHtmlMenu.classList.toggle('open');
    });
    if (ui.btnHtmlDlFull) {
      ui.btnHtmlDlFull.addEventListener('click', (ev) => {
        ev.stopPropagation();
        closeHtmlDlMenu();
        exportHTMLReport(true, { hideFix: false });
        flashButtonFeedback(ui.btnHtmlDl, 'Saved!');
      });
    }
    if (ui.btnHtmlDlNoFix) {
      ui.btnHtmlDlNoFix.addEventListener('click', (ev) => {
        ev.stopPropagation();
        closeHtmlDlMenu();
        exportHTMLReport(true, { hideFix: true });
        flashButtonFeedback(ui.btnHtmlDl, 'Saved!');
      });
    }
    document.addEventListener('click', (ev) => {
      if (ui.btnHtmlMenu && ui.btnHtmlMenu.classList.contains('open') && !ui.btnHtmlMenu.contains(ev.target) && ev.target !== ui.btnHtmlDl && !ui.btnHtmlDl.contains(ev.target)) {
        closeHtmlDlMenu();
      }
    });
    document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') closeHtmlDlMenu(); });
  }
  if (ui.btnRevAutoFix) {
    ui.btnRevAutoFix.addEventListener('click', () => runBulkAutoFixSafeIssues());
  }
  if (ui.btnRevAutoFixBak) {
    ui.btnRevAutoFixBak.addEventListener('click', () => {
      if (reviewState.preFixBackup && reviewState.preFixBackup.articles && reviewState.preFixBackup.articles.length) {
        downloadPreLinkBackup(reviewState.preFixBackup, 'ePilot_AutoFix_PreChange_Backup');
        flashButtonFeedback(ui.btnRevAutoFixBak, 'Saved!');
      }
    });
  }
  ui.btnJson.addEventListener('click', () => { exportJSON(); flashButtonFeedback(ui.btnJson, 'Saved!'); });
  ui.btnMd.addEventListener('click', () => { copyMarkdownSummary(); flashButtonFeedback(ui.btnMd, 'Copied!'); });
  ui.tabTrigger.addEventListener('click', () => setTabMenuOpen(!tabMenuOpen));
  for (const opt of ui.tabOptions) {
    opt.addEventListener('mouseenter', () => renderTabPreview(opt.dataset.tab));
    opt.addEventListener('focus', () => renderTabPreview(opt.dataset.tab));
    opt.addEventListener('click', () => {
      switchTab(opt.dataset.tab);
      setTabMenuOpen(false);
    });
  }
  renderTabPreview(lastToolTab);
  let tabWheelAt = 0;
  ui.tabTrigger.addEventListener('wheel', (e) => {
    if (!e.deltaY) return;
    e.preventDefault();
    const now = Date.now();
    if (now - tabWheelAt < 80) return;
    tabWheelAt = now;
    const curIdx = Math.max(0, TOOL_TABS.findIndex((t) => t.key === lastToolTab));
    const dir = e.deltaY > 0 ? 1 : -1;
    const nextIdx = Math.max(0, Math.min(TOOL_TABS.length - 1, curIdx + dir));
    if (nextIdx !== curIdx || currentTab === 'tree') {
      switchTab(TOOL_TABS[nextIdx].key);
      if (tabMenuOpen) renderTabPreview(TOOL_TABS[nextIdx].key);
    }
  }, { passive: false });
  ui.tabTree.addEventListener('click', () => {
    setTabMenuOpen(false);
    switchTab(currentTab === 'tree' ? lastToolTab : 'tree');
  });
  ui.upPick.addEventListener('click', () => ui.upFile.click());
  ui.upFile.addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    try {
      setUploadStatus(`Reading ${file.name}...`, 'info');
      const buf = await file.arrayBuffer();
      const rows = await parseXlsxBuffer(buf);
      uploadState.fileName = file.name;
      uploadState.rows = rows;
      uploadState.byId = new Map();
      uploadState.byFolderTitle = new Map();
      uploadState.mismatches = [];
      uploadState.stoppedMidRun = false;
      uploadState.resumeIndex = 0;
      uploadState.doneKeys = new Set();

      for (const r of rows) {
        if (r.articleId) uploadState.byId.set(r.articleId.toLowerCase(), r);
        if (r.title) uploadState.byFolderTitle.set(`${cleanText(r.folderPath).toLowerCase()}::${cleanText(r.title).toLowerCase()}`, r);
        if (r.bodyHtml && r.bodyText) {
          const fromHtml = htmlToPlainNormalized(r.bodyHtml);
          const plainCol = cleanText(r.bodyText);
          if (fromHtml !== plainCol) {
            uploadState.mismatches.push(r.articleId || r.title);
          }
        }
      }

      ui.upFileInfo.style.display = 'block';
      if (uploadState.mismatches.length === 0) {
        ui.upFileInfo.style.background = 'rgba(16,185,129,0.14)';
        ui.upFileInfo.style.borderColor = 'rgba(52,211,153,0.35)';
        ui.upFileInfo.style.color = '#047857';
        ui.upFileInfo.innerHTML = `<div style="font-weight:700;">&#9989; ${escapeHtml(file.name)}</div><div style="font-size:11px;margin-top:2px;opacity:0.9;">Loaded ${rows.length} articles · Body HTML &amp; Body Text 100% matched (${rows.length}/${rows.length})</div>`;
      } else {
        ui.upFileInfo.style.background = 'rgba(245,158,11,0.14)';
        ui.upFileInfo.style.borderColor = 'rgba(251,191,36,0.35)';
        ui.upFileInfo.style.color = '#b45309';
        const sample = uploadState.mismatches.slice(0, 5).join(', ') + (uploadState.mismatches.length > 5 ? ` +${uploadState.mismatches.length - 5} more` : '');
        ui.upFileInfo.innerHTML = `<div style="font-weight:700;">&#9888;&#65039; ${escapeHtml(file.name)} (${rows.length} articles)</div><div style="font-size:11px;margin-top:2px;opacity:0.9;">${uploadState.mismatches.length} article(s) have Body HTML &ne; Body Text: ${escapeHtml(sample)}. ePilot applies Body HTML.</div>`;
      }
      setUploadStatus(`Ready to apply ${rows.length} articles to the selected eGain folder.`, 'info');
      updateUploadButtons();
    } catch (err) {
      uploadState.rows = [];
      ui.upFileInfo.style.display = 'none';
      setUploadStatus(`⚠️ Could not read Excel: ${err.message || err}`, 'error');
      updateUploadButtons();
    }
    e.target.value = '';
  });
  ui.upApply.addEventListener('click', () => runUploadApply(uploadState.stoppedMidRun, false));
  ui.upExportLog.addEventListener('click', () => exportCsvLog(uploadState.logEntries, 'ePilot_Update_Log'));
  ui.actExportLog.addEventListener('click', () => exportCsvLog(actionState.logEntries, 'ePilot_Actions_Log'));
  if (ui.actExportBackup) ui.actExportBackup.addEventListener('click', () => downloadJsonBackup(actionState.preChangeBackup, 'ePilot_PreLink_Backup'));
  if (ui.impExportBackup) ui.impExportBackup.addEventListener('click', () => downloadJsonBackup(importState.preChangeBackup, 'ePilot_Import_PreLink_Backup'));
  ui.upReset.addEventListener('click', () => {
    uploadState.stoppedMidRun = false;
    uploadState.folders = [];
    uploadState.resumeIndex = 0;
    uploadState.doneKeys = new Set();
    uploadState.logEntries = [];
    uploadState.counts = { updated: 0, unchanged: 0, notInExcel: 0, errors: 0 };
    updateUploadStatsUI();
    ui.upLog.innerHTML = '<div style="color:#64748b;text-align:center;padding:10px;">Update log will appear here.</div>';
    setUploadStatus('Progress cleared. Click Apply Excel to start fresh.', 'info');
    setTabProgress('upload', 0);
    updateUploadButtons();
  });
  ui.upPause.addEventListener('click', () => {
    setRunPaused(!state.paused);
    updateUploadButtons();
    setUploadStatus(state.paused ? 'Paused. Click Resume to continue.' : 'Resuming update...', 'info');
  });
  ui.upStop.addEventListener('click', () => {
    state.stopRequested = true;
    setRunPaused(false);
    setUploadStatus('Stopping after current article...', 'info');
  });
  updateActionButtons();
  ui.actCheckIn.addEventListener('click', () => runBulkAction('checkin', false));
  ui.actPublish.addEventListener('click', () => runBulkAction('publish', false));
  if (ui.actLinkArticles) ui.actLinkArticles.addEventListener('click', () => runLinkArticlesBulkAction(false));
  ui.actResume.addEventListener('click', () => {
    if (actionState.mode === 'link-articles') runLinkArticlesBulkAction(true);
    else runBulkAction(actionState.mode, true);
  });
  ui.actReset.addEventListener('click', () => {
    actionState.stoppedMidRun = false;
    actionState.folders = [];
    actionState.resumeIndex = 0;
    actionState.doneKeys = new Set();
    actionState.logEntries = [];
    actionState.counts = { checkedIn: 0, published: 0, skipped: 0, errors: 0 };
    updateActionStatsUI();
    ui.actLog.innerHTML = '<div style="color:#64748b;text-align:center;padding:10px;">Action log will appear here.</div>';
    setActionStatus('Progress cleared. Select a folder and choose an action above.', 'info');
    setTabProgress('actions', 0);
    updateActionButtons();
  });
  ui.actPause.addEventListener('click', () => {
    setRunPaused(!state.paused);
    updateActionButtons();
    ui.actStatus.textContent = state.paused ? 'Paused. Click Resume to continue.' : 'Resuming...';
  });
  ui.actStop.addEventListener('click', () => {
    state.stopRequested = true;
    setRunPaused(false);
    ui.actStatus.textContent = 'Stopping after current article...';
  });

  // ---------- Import Local Folder (.htm / .html) to eGain ----------
  const FIXED_JS_THEME = 'fLoadTKOTheme';
  const importState = {
    rootFolderName: '',
    items: [], // { relFolderParts: string[], fileName: string, file: File }
    folderOrder: [], // unique relative folder paths in parent-first order
    mediaRootName: '',
    mediaItems: [], // optional local media folder to upload to Media Server + auto-link in one go!
    mediaFolderOrder: [],
    capturedTemplate: null, // array of { name, value } captured from Article #1 after user fills Custom Attributes
    waitingForTemplateConfirm: false,
    continueResolver: null,
    stoppedMidRun: false,
    startedAt: 0,
    resumeIndex: 0,
    doneKeys: new Set(),
    logEntries: [],
    preflightErrors: [],
    preflightWarnings: [],
    counts: { folders: 0, created: 0, skipped: 0, errors: 0 },
  };


  function extractMediaStats(htmlStr) {
    const tmp = document.createElement('div');
    tmp.innerHTML = String(htmlStr || '');
    const imgEls = Array.from(tmp.querySelectorAll('img'));
    const imgs = imgEls.map((el) => extractMediaBasename(el.getAttribute('src') || '')).filter(Boolean);
    const pdfEls = Array.from(tmp.querySelectorAll('a[href]')).filter((el) => el.classList.contains('pdf') || /\.pdf(\?|$)/i.test(el.getAttribute('href') || ''));
    const pdfs = pdfEls.map((el) => extractMediaBasename(el.getAttribute('href') || '')).filter(Boolean);
    const isMediaUrl = (u) => /egain\.services\/media-server\//i.test(String(u || ''));
    const mediaServerImgCount = imgEls.filter((el) => isMediaUrl(el.getAttribute('src') || '')).length;
    const mediaServerPdfCount = pdfEls.filter((el) => isMediaUrl(el.getAttribute('href') || '')).length;
    return { imgCount: imgEls.length, imgs, pdfCount: pdfs.length, pdfs, mediaServerImgCount, mediaServerPdfCount };
  }

  function verifySavedBodyMatchesInput(expectedHtml, actualHtml) {
    const expTrim = String(expectedHtml || '').trim();
    const actTrim = String(actualHtml || '').trim();
    if (!expTrim) {
      return { ok: true, reason: 'intentionally empty article verified' };
    }
    if (!actTrim) {
      return { ok: false, reason: 'Saved body is BLANK after check-in/save' };
    }
    const expNorm = normalizeHtmlForCompare(expTrim);
    const actNorm = normalizeHtmlForCompare(actTrim);
    if (expNorm === actNorm) return { ok: true, reason: 'exact normalized HTML match' };

    const expText = htmlToPlainNormalized(expTrim);
    const actText = htmlToPlainNormalized(actTrim);
    const expMed = extractMediaStats(expTrim);
    const actMed = extractMediaStats(actTrim);
    const issues = [];
    if (expText && actText !== expText) {
      issues.push(`text mismatch (expected ${expText.length} chars, got ${actText.length} chars)`);
    }
    if (actMed.imgCount < expMed.imgCount) {
      issues.push(`images missing (expected ${expMed.imgCount}, got ${actMed.imgCount})`);
    }
    if (actMed.pdfCount < expMed.pdfCount) {
      issues.push(`PDF links missing (expected ${expMed.pdfCount}, got ${actMed.pdfCount})`);
    }
    if (expMed.mediaServerImgCount > 0 && actMed.mediaServerImgCount < expMed.mediaServerImgCount) {
      issues.push(`media-server image URLs not saved (expected ${expMed.mediaServerImgCount}, got ${actMed.mediaServerImgCount})`);
    }
    if (expMed.mediaServerPdfCount > 0 && actMed.mediaServerPdfCount < expMed.mediaServerPdfCount) {
      issues.push(`media-server PDF URLs not saved (expected ${expMed.mediaServerPdfCount}, got ${actMed.mediaServerPdfCount})`);
    }
    if (issues.length > 0) {
      return { ok: false, reason: issues.join('; ') };
    }
    return { ok: true, reason: `text & media verified (${actMed.imgCount} imgs, ${actMed.pdfCount} PDFs)` };
  }

  function setImportTemplateBanner(html, tone = 'info', showContinueBtn = false) {
    if (!ui.impTplBox || !ui.impTplText) return;
    ui.impTplText.innerHTML = html;
    if (ui.impContinue) ui.impContinue.style.display = showContinueBtn ? 'inline-flex' : 'none';
    if (tone === 'wait') {
      ui.impTplBox.style.background = '#fffbeb';
      ui.impTplBox.style.borderColor = '#f59e0b';
      ui.impTplBox.style.color = '#92400e';
    } else if (tone === 'done') {
      ui.impTplBox.style.background = '#ecfdf5';
      ui.impTplBox.style.borderColor = '#34d399';
      ui.impTplBox.style.color = '#047857';
    } else {
      ui.impTplBox.style.background = '#f8fafc';
      ui.impTplBox.style.borderColor = '#cbd5e1';
      ui.impTplBox.style.color = '#334155';
    }
  }

  function addImportLog(icon, text, color = '#334155') {
    const darkMap = { '#0369a1': '#0369a1', '#047857': '#047857', '#b91c1c': '#be123c', '#6b7280': '#475569', '#4f46e5': '#2563eb', '#374151': '#334155' };
    const row = document.createElement('div');
    row.style.cssText = `display:flex;gap:6px;align-items:flex-start;color:${darkMap[color] || color};line-height:1.35;word-break:break-word;`;
    row.innerHTML = `<span style="display:inline-flex;margin-top:1px;flex-shrink:0;">${logIconHtml(icon)}</span><span>${escapeHtml(text)}</span>`;
    enhanceLogRowWithArticleJump(row, text);
    ui.impLog.appendChild(row);
    if (ui.impLog.__smartScrollAfterAppend) ui.impLog.__smartScrollAfterAppend(); else ui.impLog.scrollTop = ui.impLog.scrollHeight;
    importState.logEntries.push({ time: new Date().toISOString(), status: icon, text });
  }

  function setImportStatus(msg, tone = 'info') {
    ui.impStatus.textContent = msg;
    if (tone === 'done') {
      ui.impStatus.style.cssText = 'font-size:12px;font-weight:700;line-height:1.4;padding:8px 10px;border-radius:9px;background:#ecfdf5;border:1px solid #34d399;color:#047857;';
    } else if (tone === 'warn') {
      ui.impStatus.style.cssText = 'font-size:12px;font-weight:700;line-height:1.4;padding:8px 10px;border-radius:9px;background:#fffbeb;border:1px solid #f59e0b;color:#b45309;';
    } else if (tone === 'error') {
      ui.impStatus.style.cssText = 'font-size:12px;font-weight:700;line-height:1.4;padding:8px 10px;border-radius:9px;background:#fff1f2;border:1px solid #fb7185;color:#be123c;';
    } else {
      ui.impStatus.style.cssText = 'font-size:11.5px;font-weight:400;line-height:1.4;padding:0;border:none;background:transparent;color:#334155;';
    }
  }

  function updateImportStatsUI() {
    const c = importState.counts;
    if (ui.iFold) ui.iFold.textContent = String(c.folders);
    if (ui.iCreated) ui.iCreated.textContent = String(c.created);
    if (ui.iSkip) ui.iSkip.textContent = String(c.skipped);
    if (ui.iErr) ui.iErr.textContent = String(c.errors);
  }

  function updateImportButtons() {
    const busy = state.running;
    const hasItems = importState.items.length > 0;
    const hasPreflightErrors = importState.preflightErrors && importState.preflightErrors.length > 0;
    const canResume = !busy && importState.stoppedMidRun && importState.resumeIndex < importState.items.length;
    if (ui.liveDot) ui.liveDot.style.display = busy ? 'inline-block' : 'none';
    ui.impPick.disabled = busy;
    ui.impPick.style.opacity = busy ? '0.45' : '1';
    if (ui.impZipPick) {
      ui.impZipPick.disabled = busy;
      ui.impZipPick.style.opacity = busy ? '0.45' : '1';
    }
    if (ui.impMedPick) {
      ui.impMedPick.disabled = busy;
      ui.impMedPick.style.opacity = busy ? '0.45' : '1';
    }
    if (ui.impMedClear) {
      ui.impMedClear.disabled = busy;
      ui.impMedClear.style.opacity = busy ? '0.45' : '1';
    }
    const runningHere = busy && activeRunTab === 'import';
    ui.impStart.disabled = busy || !hasItems || hasPreflightErrors;
    ui.impStart.style.opacity = runningHere ? '0.94' : ((busy || !hasItems || hasPreflightErrors) ? '0.45' : '1');
    ui.impStart.style.boxShadow = runningHere ? '0 0 0 2.5px rgba(37,99,235,0.35)' : '';
    ui.impStart.innerHTML = runningHere
      ? `${state.paused ? SVG.apply : SVG.spinWhite}<span>${state.paused ? 'Import (Paused)' : 'Importing to eGain...'}</span>`
      : `${SVG.apply}<span>${hasPreflightErrors ? 'Fix Preflight Errors' : (canResume ? 'Resume Import' : 'Import to eGain')}</span>`;
    ui.impStart.className = hasPreflightErrors ? 'egs-btn egs-btn-danger' : (canResume ? 'egs-btn egs-btn-emerald' : 'egs-btn egs-btn-primary');
    ui.impReset.style.display = canResume ? 'inline-flex' : 'none';
    ui.impPause.disabled = !busy;
    ui.impPause.style.opacity = busy ? '1' : '0.45';
    ui.impPause.textContent = state.paused ? 'Resume' : 'Pause';
    ui.impStop.disabled = !busy;
    ui.impStop.style.opacity = busy ? '1' : '0.45';
    if (ui.impExportLog) ui.impExportLog.style.display = (!busy && importState.logEntries.length > 0) ? 'inline-flex' : 'none';
    if (ui.impExportBackup) ui.impExportBackup.style.display = (!busy && importState.preChangeBackup && importState.preChangeBackup.articles && importState.preChangeBackup.articles.length > 0) ? 'inline-flex' : 'none';
  }

  function normalizeEgainFolderName(localName) {
    // OS filesystems & ZIPs forbid '/' in folder names, so local packages use '-' or '_' for known eGain slash folders
    return String(localName || '').replace(/Drawings[-_]Schematics/gi, 'Drawings/Schematics');
  }

  function parseHtmFileContent(rawText, fileName, titleSrc) {
    const baseName = fileName.replace(/\.(html?|xhtml)$/i, '').trim();
    const doc = new DOMParser().parseFromString(String(rawText || ''), 'text/html');
    const bodyHtml = doc && doc.body ? (doc.body.innerHTML || '').trim() : String(rawText || '').trim();
    let title = baseName;
    if (titleSrc === 'html' && doc) {
      const tTag = cleanText(doc.title || '');
      const h1El = doc.body && doc.body.querySelector('h1');
      const h1Txt = cleanText(h1El ? h1El.textContent : '');
      if (tTag) title = tTag;
      else if (h1Txt) title = h1Txt;
    }
    return { title: title || baseName, bodyHtml };
  }

  function findCreateFolderButton() {
    const sels = [
      '[data-testid*="create-folder" i]',
      '[data-testid*="add-folder" i]',
      '[data-testid*="new-folder" i]',
      '[data-testid*="folders-add" i]',
      '[data-testid*="folders-create" i]',
      'button[title*="New Folder" i]',
      'button[title*="Create Folder" i]',
      'button[title*="Add Folder" i]',
      '[role="button"][title*="New Folder" i]',
      '[role="button"][title*="Create Folder" i]',
      '[role="button"][title*="Add Folder" i]',
      '[aria-label*="New Folder" i]',
      '[aria-label*="Create Folder" i]',
      '[aria-label*="Add Folder" i]',
    ];
    for (const s of sels) {
      const el = document.querySelector(s);
      if (isElVisible(el)) return el;
    }
    const named = findVisibleButton('New Folder') || findVisibleButton('Create Folder') || findVisibleButton('Add Folder');
    if (named) return named;
    // Fallback: locate the circular "+" button inside the Folders pane header (left of Articles pane)
    const folderTable = document.querySelector('table[data-testid="grid-folders"]');
    let pane = folderTable ? folderTable.parentElement : null;
    for (let depth = 0; depth < 7 && pane; depth++, pane = pane.parentElement) {
      const btns = Array.from(pane.querySelectorAll('button, [role="button"]')).filter((b) => isElVisible(b) && !folderTable.contains(b));
      const plus = btns.find((b) => {
        const t = cleanText(b.textContent);
        const ti = cleanText(b.getAttribute('title') || b.getAttribute('aria-label') || '').toLowerCase();
        return t === '+' || ti.includes('add') || ti.includes('new') || ti.includes('create') || Boolean(b.querySelector('[class*="plus" i], [class*="add" i]'));
      });
      if (plus) return plus;
    }
    return null;
  }

  function findCreateArticleButton() {
    const sels = [
      '[data-testid*="create-article" i]',
      '[data-testid*="add-article" i]',
      '[data-testid*="new-article" i]',
      '[data-testid*="articles-add" i]',
      '[data-testid*="articles-create" i]',
      'button[title*="New Article" i]',
      'button[title*="Create Article" i]',
      'button[title*="Add Article" i]',
      '[role="button"][title*="New Article" i]',
      '[role="button"][title*="Create Article" i]',
      '[role="button"][title*="Add Article" i]',
      '[aria-label*="New Article" i]',
      '[aria-label*="Create Article" i]',
      '[aria-label*="Add Article" i]',
    ];
    for (const s of sels) {
      const el = document.querySelector(s);
      if (isElVisible(el) && !panel.contains(el)) return el;
    }
    const named = findVisibleButton('New Article') || findVisibleButton('Create Article') || findVisibleButton('Add Article') || findVisibleButton('+ Article') || findVisibleButton('Article');
    if (named && !panel.contains(named)) return named;

    const folderTable = document.querySelector('table[data-testid="grid-folders"]');
    const folderRect = folderTable ? folderTable.getBoundingClientRect() : null;
    const isPlusBtn = (b) => {
      if (!isElVisible(b) || panel.contains(b)) return false;
      if (folderTable && folderTable.contains(b)) return false;
      if (folderRect && b.getBoundingClientRect().left < folderRect.right - 12) return false;
      const t = cleanText(b.textContent);
      const ti = cleanText(b.getAttribute('title') || b.getAttribute('aria-label') || '').toLowerCase();
      return t === '+' || ti === 'article' || ti.includes('add') || ti.includes('new') || ti.includes('create') || Boolean(b.querySelector('[class*="plus" i], [class*="add" i]'));
    };

    // Anchor 1: Find the "Articles" pane heading (works even when the folder is completely empty!)
    const articlesHeading = Array.from(document.querySelectorAll('h1, h2, h3, h4, span, div')).find((el) => {
      if (!isElVisible(el) || panel.contains(el) || el.children.length > 0) return false;
      if (cleanText(el.textContent) !== 'Articles') return false;
      if (folderRect && el.getBoundingClientRect().left < folderRect.right - 20) return false;
      return true;
    });
    if (articlesHeading) {
      let pane = articlesHeading.parentElement;
      for (let depth = 0; depth < 6 && pane; depth++, pane = pane.parentElement) {
        if (folderTable && pane.contains(folderTable)) break;
        const btns = Array.from(pane.querySelectorAll('button, [role="button"]')).filter(isPlusBtn);
        if (btns.length) return btns[0];
      }
    }

    // Anchor 2: div.article_list_css or table#table-article_list (never crossing into Folders pane)
    const artAnchor = document.querySelector('div.article_list_css') || document.querySelector('table#table-article_list');
    let pane = artAnchor ? artAnchor.parentElement : null;
    for (let depth = 0; depth < 6 && pane; depth++, pane = pane.parentElement) {
      if (folderTable && pane.contains(folderTable)) break;
      const btns = Array.from(pane.querySelectorAll('button, [role="button"]')).filter((b) => isPlusBtn(b) && (!artAnchor || !artAnchor.contains(b)));
      if (btns.length) return btns[0];
    }
    return null;
  }

  function findDirectChildFolderRow(parentObj, childName) {
    const rows = getFolderRows();
    const pRow = findLiveFolderRow(parentObj);
    if (!pRow) return null;
    const pIdx = rows.indexOf(pRow);
    const pLevel = getLevel(pRow);
    const want = cleanText(childName).toLowerCase();
    for (let i = pIdx + 1; i < rows.length; i++) {
      const info = getFolderInfo(rows[i]);
      if (info.level <= pLevel) break;
      if (info.level === pLevel + 1 && cleanText(info.name).toLowerCase() === want) {
        return { tr: rows[i], info };
      }
    }
    return null;
  }

  async function ensureAncestorChainExpanded(fullPath) {
    if (!fullPath) return;
    const ancestors = fullPath.split(' > ');
    // Fast-path: if the deepest target row is already in the DOM, no need to wait on off-screen upper ancestors
    const targetName = ancestors[ancestors.length - 1];
    if (findLiveFolderRow({ name: targetName, path: fullPath, level: -1, folderId: '' })) return;

    // Start from the deepest ancestor already visible in the DOM so virtual-scrolled top ancestors never stall for 6s
    let startIdx = 0;
    for (let k = ancestors.length - 1; k >= 0; k--) {
      const subPath = ancestors.slice(0, k + 1).join(' > ');
      if (findLiveFolderRow({ name: ancestors[k], path: subPath, level: -1, folderId: '' })) {
        startIdx = k;
        break;
      }
    }
    for (let idx = startIdx; idx < ancestors.length; idx++) {
      const part = ancestors[idx];
      const accPath = ancestors.slice(0, idx + 1).join(' > ');
      // Wait for this ancestor row to appear in the DOM (0ms if already visible; waits if parent just expanded asynchronously!)
      const row = findLiveFolderRow({ name: part, path: accPath, level: -1, folderId: '' }) ||
        await waitFor(() => findLiveFolderRow({ name: part, path: accPath, level: -1, folderId: '' }), 6000, 80);
      if (row) {
        const info = getFolderInfo(row);
        if (info.expandBtn && info.expandState === 'Expand') {
          info.expandBtn.click();
          const nextPart = ancestors[idx + 1];
          const nextPath = nextPart ? `${accPath} > ${nextPart}` : '';
          await waitFor(() => {
            const cur = findLiveFolderRow({ name: part, path: accPath, level: -1, folderId: '' });
            const b = cur && cur.querySelector('[role="button"].expand-icon');
            const expanded = Boolean(b && b.getAttribute('title') === 'Collapse');
            if (!expanded) return false;
            return nextPath ? Boolean(findLiveFolderRow({ name: nextPart, path: nextPath, level: -1, folderId: '' })) : true;
          }, 8000, 80);
          await sleep(120);
        }
      }
    }
  }

  async function ensureSubfolderInEgain(parentObj, childName) {
    // 1. Expand ancestors & parent ONLY if currently collapsed (zero clicks / zero jumps if already expanded)
    await ensureAncestorChainExpanded(parentObj.path);
    const pRow0 = findLiveFolderRow(parentObj);
    if (pRow0) {
      const pInfo0 = getFolderInfo(pRow0);
      if (pInfo0.expandBtn && pInfo0.expandState === 'Expand') {
        pInfo0.expandBtn.click();
        await waitFor(() => {
          const cur = findLiveFolderRow(parentObj);
          const b = cur && cur.querySelector('[role="button"].expand-icon');
          return b && b.getAttribute('title') === 'Collapse';
        }, 6000, 70);
        await sleep(150);
      }
    }

    // 2. Fast-path: if child folder already exists in the tree, return immediately without clicking parentObj!
    const existingFast = findDirectChildFolderRow(parentObj, childName);
    if (existingFast) {
      return {
        created: false,
        folderObj: {
          name: existingFast.info.name,
          level: existingFast.info.level,
          path: computeFolderPath(existingFast.tr),
          folderId: existingFast.info.folderId || '',
        },
      };
    }

    // 3. Only select parentObj when we actually need to create the missing child folder
    const needForceSelect = !parentObj.folderId || parseFolderIdFromUrl() !== parentObj.folderId;
    await selectFolderAndWait(parentObj, needForceSelect);
    // Double-check parentObj is genuinely the active URL folder before clicking Create Folder (+)
    if (parentObj.folderId && parseFolderIdFromUrl() !== parentObj.folderId) {
      const pRowRetry = findLiveFolderRow(parentObj);
      if (pRowRetry) {
        const ct = pRowRetry.querySelector('.listViewForTree .common-ellipses') || pRowRetry.querySelector('td.listViewForTreeContainer') || pRowRetry;
        ct.click();
        await waitFor(() => parseFolderIdFromUrl() === parentObj.folderId, 4000, 60);
        await sleep(150);
      }
    }
    const pRow = findLiveFolderRow(parentObj);
    if (pRow) {
      const pInfo = getFolderInfo(pRow);
      if (pInfo.expandBtn && pInfo.expandState === 'Expand') {
        pInfo.expandBtn.click();
        await waitFor(() => {
          const cur = findLiveFolderRow(parentObj);
          const b = cur && cur.querySelector('[role="button"].expand-icon');
          return b && b.getAttribute('title') === 'Collapse';
        }, 6000, 70);
        await sleep(150);
      }
    }

    const existing = findDirectChildFolderRow(parentObj, childName);
    if (existing) {
      return {
        created: false,
        folderObj: {
          name: existing.info.name,
          level: existing.info.level,
          path: computeFolderPath(existing.tr),
          folderId: existing.info.folderId || '',
        },
      };
    }

    const createBtn = findCreateFolderButton();
    if (!createBtn) {
      throw new Error(`Create Folder button not found while creating "${childName}"`);
    }
    createBtn.click();
    await sleep(350);

    // eGain opens either a full-page "Create Folder / Edit Folder" view (hiding the tree) or a modal
    const modal = Array.from(document.querySelectorAll('[role="dialog"], [aria-modal="true"], .modal-dialog, .modal-content, [class*="modal" i]')).find(isElVisible);
    const scope = modal || document;
    const nameInput = await waitFor(() => {
      const inputs = Array.from(scope.querySelectorAll('input[type="text"], input:not([type]), input[data-testid*="folder" i], input[name*="name" i]'));
      return inputs.find((inp) => isElVisible(inp) && !panel.contains(inp) && !inp.disabled && !inp.readOnly);
    }, 6000, 80);
    if (!nameInput) {
      throw new Error(`Folder name input not found for "${childName}"`);
    }

    setReactInputValue(nameInput, childName);
    await sleep(200);

    const tSave = performance.now();
    const confirmBtn =
      findVisibleButton('Save', scope) ||
      findVisibleButton('Done', scope) ||
      findVisibleButton('Create', scope) ||
      findVisibleButton('OK', scope) ||
      findVisibleButton('Add', scope);
    if (confirmBtn) {
      confirmBtn.click();
    } else {
      nameInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));
    }

    // Wait for Save to complete (Save disables or URL becomes /folder/edit/<newId>)
    await waitFor(() => {
      const saveBtn = findVisibleButton('Save', scope);
      const onEditUrl = /\/folder\/edit\/\d+/i.test(window.location.pathname);
      return onEditUrl || !saveBtn || saveBtn.disabled;
    }, 8000, 80);
    await waitForApiSettle(tSave, [], 300, 3000);
    await sleep(250);
    const editIdMatch = window.location.pathname.match(/\/folder\/edit\/(\d+)/i);
    const newlyCreatedFolderId = editIdMatch ? editIdMatch[1] : '';

    // If eGain stayed on the full-page Edit Folder view (hiding the Folders tree), exit cleanly back to the tree!
    const isOnFolderEditPage = () => getFolderRows().length === 0 || /\/folder\/(edit|create)/i.test(window.location.pathname);
    const fireClick = (el) => {
      if (!el) return;
      try {
        el.scrollIntoView({ block: 'center' });
        el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
        el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
        el.click();
      } catch (_) {
        el.click();
      }
    };

    if (isOnFolderEditPage()) {
      // Attempt 1: Click the exact "Close" button in the bottom Edit Folder toolbar (next to Save / Workflows)
      const exactCloseBtns = Array.from(document.querySelectorAll('button, [role="button"], a, input[type="button"]')).filter((el) => {
        if (!isElVisible(el) || panel.contains(el)) return false;
        const txt = cleanText(el.textContent || el.value || '').toLowerCase();
        return txt === 'close';
      });
      // Prefer the Close button sitting next to Save / Workflows / Find and Replace
      const toolbarClose = exactCloseBtns.find((b) => {
        const pTxt = ((b.parentElement && b.parentElement.parentElement ? b.parentElement.parentElement.textContent : '') || '').toLowerCase();
        return pTxt.includes('save') || pTxt.includes('workflows');
      }) || exactCloseBtns[0];

  // Helper: dismiss leave/discard prompts when backing out of Create/Edit Folder without accidentally re-saving an errored form
  function tryDismissLeaveOrDiscardDialog() {
    const modals = Array.from(document.querySelectorAll('[role="dialog"], [role="alertdialog"], [aria-modal="true"], .modal-dialog, .modal-content, [class*="modal" i], [class*="dialog" i], [class*="popup" i]'));
    for (const m of modals) {
      if (!isElVisible(m) || panel.contains(m)) continue;
      const mTxt = cleanText(m.textContent || '').toLowerCase();
      if (!mTxt) continue;
      const btns = Array.from(m.querySelectorAll('button, [role="button"], a, input[type="button"], input[type="submit"]')).filter((b) => isElVisible(b) && !panel.contains(b));
      if (!btns.length) continue;
      // "Do you want to save your changes?" -> click No / Don't Save / Discard
      if (mTxt.includes('want to save') || mTxt.includes('save your changes') || (mTxt.includes('modified') && mTxt.includes('save'))) {
        const noBtn = btns.find((b) => /^(no|don'?t save|discard|leave)$/i.test(cleanText(b.textContent || b.value || '')));
        if (noBtn) { try { noBtn.click(); } catch (_) {} return true; }
      }
      // "Are you sure you want to cancel / leave?" -> click Yes / Leave / OK
      if (mTxt.includes('cancel') || mTxt.includes('leave') || mTxt.includes('discard') || mTxt.includes('unsaved')) {
        const yesBtn = btns.find((b) => /^(yes|leave|discard|ok|continue)$/i.test(cleanText(b.textContent || b.value || '')));
        if (yesBtn) { try { yesBtn.click(); } catch (_) {} return true; }
      }
    }
    return false;
  }

      if (toolbarClose) {
        // Dismiss any red eGain "Error Occurred" top banner so it never obscures toolbars
        try { dismissEgainErrorBanners(); } catch (_) {}
        fireClick(toolbarClose);
        await waitFor(() => {
          tryDismissLeaveOrDiscardDialog();
          return !isOnFolderEditPage();
        }, 5000, 100);
      }

      // Attempt 2: Click the "<" back icon next to "Edit Folder:"
      if (isOnFolderEditPage()) {
        const editHeading = Array.from(document.querySelectorAll('h1, h2, h3, div, span')).find((el) =>
          isElVisible(el) && !panel.contains(el) && /(?:Edit|Create) Folder/i.test(cleanText(el.textContent)) && cleanText(el.textContent).length < 120
        );
        const backHost = editHeading && editHeading.parentElement ? editHeading.parentElement : document;
        const backBtn = Array.from(backHost.querySelectorAll('button, [role="button"], a, svg, i, span')).find((el) => {
          if (!isElVisible(el) || panel.contains(el)) return false;
          const ti = cleanText(el.getAttribute('title') || el.getAttribute('aria-label') || '').toLowerCase();
          const cls = String(el.className || '').toLowerCase();
          return ti.includes('back') || ti.includes('close') || cls.includes('back') || cls.includes('arrow') || cls.includes('chevron');
        });
        if (backBtn) {
          fireClick(backBtn);
          await waitFor(() => {
            tryDismissLeaveOrDiscardDialog();
            return !isOnFolderEditPage();
          }, 4000, 100);
        }
      }

      // Attempt 3: Try history.go(-2) if #General hash was pushed, then history.back()
      if (isOnFolderEditPage()) {
        window.history.go(window.location.hash ? -2 : -1);
        await waitFor(() => {
          tryDismissLeaveOrDiscardDialog();
          return !isOnFolderEditPage();
        }, 6000, 100);
      }
      await sleep(400);
    }

    // Re-expand ancestor chain from root down to parentObj in case eGain collapsed the tree on returning from Edit Folder
    await ensureAncestorChainExpanded(parentObj && parentObj.path);

    let createdHit = await waitFor(() => findDirectChildFolderRow(parentObj, childName), 5000, 100);
    for (let retry = 0; !createdHit && retry < 2; retry++) {
      // Refresh Folders tree AND collapse/re-expand parent's own parent (forces eGain to re-fetch expand chevron on previously empty folders like eP5!)
      const refreshBtn = document.querySelector('[data-testid*="refresh-folder" i], [title="Refresh"], button[aria-label="Refresh"]');
      if (isElVisible(refreshBtn) && !panel.contains(refreshBtn)) {
        refreshBtn.click();
        await sleep(800);
      }
      if (parentObj && parentObj.path && parentObj.path.includes(' > ')) {
        const gpParts = parentObj.path.split(' > ');
        gpParts.pop();
        const gpPath = gpParts.join(' > ');
        const gpName = gpParts[gpParts.length - 1];
        // Ensure grandparent folder is visible first even if Refresh collapsed parent tree
        await ensureAncestorChainExpanded(gpPath);
        const gpRow = findLiveFolderRow({ name: gpName, path: gpPath, level: -1, folderId: '' });
        if (gpRow) {
          const gpInfo = getFolderInfo(gpRow);
          if (gpInfo.expandBtn && gpInfo.expandState === 'Collapse') {
            gpInfo.expandBtn.click();
            await sleep(500);
          }
        }
      }
      await ensureAncestorChainExpanded(parentObj && parentObj.path);
      createdHit = await waitFor(() => findDirectChildFolderRow(parentObj, childName), 6000 + retry * 2000, 120);
    }
    if (!createdHit) {
      if (newlyCreatedFolderId) {
        return {
          created: true,
          folderObj: {
            name: childName,
            level: (parentObj ? parentObj.level : 0) + 1,
            path: parentObj && parentObj.path ? `${parentObj.path} > ${childName}` : childName,
            folderId: newlyCreatedFolderId,
          },
        };
      }
      throw new Error(`New folder "${childName}" did not appear in tree`);
    }
    await sleep(250);
    return {
      created: true,
      folderObj: {
        name: createdHit.info.name,
        level: createdHit.info.level,
        path: computeFolderPath(createdHit.tr),
        folderId: newlyCreatedFolderId || createdHit.info.folderId || '',
      },
    };
  }

  async function openCustomAttributesModal() {
    // Check if the Custom Attributes modal is already open (always pick innermost dialog!)
    const findModal = () => {
      const matches = Array.from(document.querySelectorAll('[role="dialog"], [aria-modal="true"], .modal-dialog, .modal-content, [class*="modal" i]')).filter((m) => {
        if (!isElVisible(m) || panel.contains(m)) return false;
        const t = (m.textContent || '');
        return /Custom Attributes/i.test(t) && Boolean(findVisibleButton('Done', m) || findVisibleButton('Save', m) || findVisibleButton('OK', m));
      });
      matches.sort((a, b) => a.querySelectorAll('*').length - b.querySelectorAll('*').length);
      return matches[0] || null;
    };
    let modal = findModal();
    if (modal) return modal;

    // Wait for eGain's Properties pane to mount the exact Custom Attributes Edit control (up to 5s)
    const findTrigger = () => {
      // 1. Exact eGain testid verified from DOM: <div data-testid="button-article-custom-attribute-edit" class="... edit-summary">
      //    IMPORTANT: eGain hides .edit-summary via CSS (opacity:0 / display:none) until hover, so DO NOT require isElVisible()!
      const exactEdit = document.querySelector('[data-testid="button-article-custom-attribute-edit"], [data-testid="button-article-custom-attributes-edit"]');
      if (exactEdit && !panel.contains(exactEdit)) return exactEdit;

      // 2. Direct "N Custom Attributes" / "View All Custom Attributes" / "Edit Custom Attributes" link (when 3+ attributes exist)
      const candidates = Array.from(document.querySelectorAll('button, a, [role="button"], span, div'));
      const direct = candidates.find((el) => {
        if (!isElVisible(el) || panel.contains(el) || el.children.length > 2) return false;
        const txt = cleanText(el.textContent);
        const attrTxt = cleanText((el.getAttribute('title') || '') + ' ' + (el.getAttribute('aria-label') || ''));
        return /^\d+\s+Custom\s+Attrib/i.test(txt) ||
          /^(View All|Edit|Add)\s+Custom\s+Attrib/i.test(txt) ||
          /Edit\s+Custom\s+Attributes/i.test(attrTxt);
      });
      if (direct) return direct;

      // 3. Fallback: find .edit-summary inside the Custom Attributes card anchored by label-article-custom-attribute-title
      const anchor = document.querySelector('[data-testid="label-article-custom-attribute-title"], [data-testid="label-article-custom-attribute"]');
      if (anchor) {
        let card = anchor.parentElement;
        for (let d = 0; d < 7 && card && card !== document.body; d++) {
          const cardTxt = cleanText(card.textContent);
          if (/\b(PUBLISHING\s+DA|ARTICLE\s+TYPE|QUESTIONS)\b/i.test(cardTxt)) break;
          const editBtn = card.querySelector('.edit-summary, [data-testid*="edit" i]');
          if (editBtn && !panel.contains(editBtn)) return editBtn;
          card = card.parentElement;
        }
      }
      return null;
    };

    const clickTriggerWithHover = (el) => {
      if (!el) return;
      try { el.scrollIntoView({ block: 'center' }); } catch (_) {}
      // Hover card & element in case React/CSS reveals Edit on mouseenter
      let p = el;
      for (let d = 0; d < 4 && p && p !== document.body; d++, p = p.parentElement) {
        try { p.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true, view: window })); } catch (_) {}
        try { p.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, view: window })); } catch (_) {}
      }
      el.click();
    };

    const trigger = await waitFor(findTrigger, 5000, 120);
    if (trigger) {
      clickTriggerWithHover(trigger);
      modal = await waitFor(findModal, 3500, 80);
      if (!modal) {
        await sleep(250);
        const retryTrigger = findTrigger();
        if (retryTrigger) {
          clickTriggerWithHover(retryTrigger);
          modal = await waitFor(findModal, 3500, 80);
        }
      }
    }
    if (!modal) {
      const diagTids = Array.from(document.querySelectorAll('[data-testid*="custom" i], [data-testid*="attrib" i]'))
        .slice(0, 8)
        .map((e) => `${e.tagName.toLowerCase()}[${e.getAttribute('data-testid')}]`)
        .join(', ');
      addImportLog('🔎', `Custom Attributes auto-open diagnostic: trigger=${trigger ? `${trigger.tagName.toLowerCase()}[${trigger.getAttribute('data-testid') || cleanText(trigger.textContent).slice(0, 20)}]` : 'none'} · testids=[${diagTids || 'none'}]`, '#b45309');
    }
    return modal || null;
  }

  function readAllAttributesFromModal(modal) {
    if (!modal) return [];
    const results = [];
    const seen = new Set();
    const knownNames = ['Certification', 'Region', 'Content Type', 'Document Access', 'A', 'kVA', 'kW', 'V', 'JS Theme', 'Notification'];
    const skipPlaceholders = new Set(['', 'name', 'select an option', 'select', 'none selected', '+', 'add', 'remove', 'delete', 'clear']);

    // Find every attribute row inside the Custom Attributes modal
    const allLeafLabels = Array.from(modal.querySelectorAll('label, span, div, td, th')).filter((el) => {
      if (!isElVisible(el) || panel.contains(el) || el.children.length > 0) return false;
      const t = cleanText(el.textContent).replace(/:$/, '');
      if (!t || t.length > 40) return false;
      if (/^(Custom Attributes|Done|Cancel|Name|Select an Option|TKO Revised|TKO Filename|TKO Author)$/i.test(t)) return false;
      return knownNames.some((k) => k.toLowerCase() === t.toLowerCase()) || el.tagName === 'LABEL';
    });

    for (const labelEl of allLeafLabels) {
      const name = cleanText(labelEl.textContent).replace(/:$/, '');
      const key = name.toLowerCase();
      if (seen.has(key)) continue;

      let rowEl = labelEl.parentElement;
      for (let d = 0; d < 5 && rowEl && rowEl !== modal; d++) {
        if (rowEl.querySelector('select, input, textarea, [role="combobox"], button, [role="button"]')) break;
        rowEl = rowEl.parentElement;
      }
      if (!rowEl) continue;

      let val = '';
      // 1. Native <select>
      const sel = rowEl.querySelector('select');
      if (isElVisible(sel)) {
        const opt = sel.options[sel.selectedIndex];
        val = cleanText(opt ? opt.textContent : sel.value);
      } else {
        // 2. Editable <input> / <textarea>
        const inp = rowEl.querySelector('input[type="text"], input:not([type]), textarea');
        if (isElVisible(inp) && !inp.readOnly && !inp.disabled && inp.getAttribute('role') !== 'combobox') {
          val = cleanText(inp.value);
        } else if ((rowEl.textContent || '').toLowerCase().includes('name')) {
          // 3. Multi-select table (Region, Certification, A, kVA, kW, V)
          const cells = Array.from(rowEl.querySelectorAll('td, span, div'))
            .filter((el) => el !== labelEl && el.children.length === 0 && isElVisible(el))
            .map((el) => cleanText(el.textContent))
            .filter((t) => t && t.toLowerCase() !== key && !skipPlaceholders.has(t.toLowerCase()));
          const uniq = Array.from(new Set(cells));
          val = uniq.join(', ');
        } else {
          // 4. Custom dropdown button
          const dd = rowEl.querySelector('[role="combobox"], [aria-haspopup="listbox"], button, [role="button"]');
          if (isElVisible(dd)) val = cleanText(dd.textContent);
        }
      }

      if (val && !skipPlaceholders.has(val.toLowerCase())) {
        seen.add(key);
        results.push({ name, value: val });
      }
    }

    // Always guarantee JS Theme = fLoadTKOTheme
    const jsIdx = results.findIndex((r) => r.name.toLowerCase() === 'js theme');
    if (jsIdx >= 0) results[jsIdx].value = FIXED_JS_THEME;
    else results.push({ name: 'JS Theme', value: FIXED_JS_THEME });
    return results;
  }

  async function pauseForUserTemplateAttributes(suggestedContentType = 'General') {
    const preCtype = suggestedContentType || 'General';
    // Open Custom Attributes modal and pre-fill fixed JS Theme = fLoadTKOTheme, Document Access = Everyone & auto-detected Content Type
    const modal = await openCustomAttributesModal();
    if (modal) {
      await applyCustomAttributes([
        { name: 'JS Theme', value: FIXED_JS_THEME },
        { name: 'Document Access', value: 'Everyone' },
        { name: 'Content Type', value: preCtype },
      ], false);
    }

    setImportStatus('Fill Custom Attributes in eGain & click Done — import resumes automatically!', 'warn');
    setImportTemplateBanner(
      `<b>Step 1:</b> Fill out Custom Attributes in eGain (<b style="color:#2563eb;">JS Theme = ${FIXED_JS_THEME}</b>, <b style="color:#2563eb;">Document Access = Everyone</b> &amp; <b style="color:#2563eb;">Content Type = ${escapeHtml(preCtype)}</b> are already set) and click <b>Done</b> — ePilot will automatically capture them and continue hands-free!`,
      'wait',
      true
    );

    let preCaptured = [];
    let userClickedDone = false;
    let watchTimer = null;
    const onDocDown = (ev) => {
      const target = ev.target && ev.target.closest ? ev.target.closest('button, [role="button"]') : null;
      if (!target || !modal || !modal.contains(target)) return;
      const lbl = cleanText(target.textContent || target.getAttribute('title') || target.getAttribute('aria-label') || '').toLowerCase();
      if (lbl === 'done' || lbl === 'save' || lbl === 'ok') {
        userClickedDone = true;
        try { preCaptured = readAllAttributesFromModal(modal); } catch (_) {}
      }
    };
    document.addEventListener('pointerdown', onDocDown, true);
    document.addEventListener('click', onDocDown, true);

    importState.waitingForTemplateConfirm = true;
    await new Promise((resolve) => {
      const finish = () => {
        if (watchTimer) { clearInterval(watchTimer); watchTimer = null; }
        document.removeEventListener('pointerdown', onDocDown, true);
        document.removeEventListener('click', onDocDown, true);
        resolve();
      };
      importState.continueResolver = finish;
      if (modal) {
        watchTimer = setInterval(() => {
          if (state.stopRequested) { finish(); return; }
          if (userClickedDone && !isElVisible(modal)) {
            setTimeout(finish, 300);
            if (watchTimer) { clearInterval(watchTimer); watchTimer = null; }
          }
        }, 180);
      }
    });
    importState.waitingForTemplateConfirm = false;
    importState.continueResolver = null;
    if (state.stopRequested) return null;

    // Use attributes captured when user clicked Done (no redundant modal flash!); if user clicked Continue Import while modal was still open, read & close it cleanly
    let captured = preCaptured.slice();
    if (!userClickedDone) {
      let capModal = await openCustomAttributesModal();
      if (capModal) {
        captured = readAllAttributesFromModal(capModal);
        const doneBtn = findVisibleButton('Done', capModal) || findVisibleButton('Save', capModal) || findVisibleButton('OK', capModal);
        if (doneBtn) {
          doneBtn.click();
          await waitFor(() => !isElVisible(capModal), 5000, 80);
          await sleep(250);
        }
      }
    }
    // Merge any visible right-panel Custom Attributes as fallback so nothing is ever missed
    const panelTitles = Array.from(document.querySelectorAll('[data-testid="label-article-custom-attribute-title"]'));
    const panelVals = Array.from(document.querySelectorAll('[data-testid="label-article-custom-attribute-value"]'));
    for (let i = 0; i < panelTitles.length; i++) {
      const k = cleanText(panelTitles[i].textContent).replace(/:$/, '');
      const v = cleanText(panelVals[i] ? panelVals[i].textContent : '');
      if (k && v && !captured.some((c) => c.name.toLowerCase() === k.toLowerCase())) {
        captured.push({ name: k, value: v });
      }
    }
    if (!captured.some((c) => c.name.toLowerCase() === 'js theme')) {
      captured.push({ name: 'JS Theme', value: FIXED_JS_THEME });
    }
    importState.capturedTemplate = captured;
    const summary = captured.map((a) => `${a.name}: ${a.value}`).join(' · ');
    setImportTemplateBanner(`<b>&#9989; Template captured (${captured.length}):</b> ${escapeHtml(summary)}`, 'done', false);
    addImportLog('📋', `Captured template attributes: ${summary}`, '#0369a1');
    return captured;
  }

  async function applyCustomAttributes(attrs, closeModal = true) {
    const active = (attrs || []).filter((a) => cleanText(a.name) && cleanText(a.value));
    if (!active.length) return;

    const modal = await openCustomAttributesModal();
    const scope = modal || document;

    for (const attr of active) {
      const wantName = cleanText(attr.name).toLowerCase();
      const wantVals = String(attr.value).split(',').map((v) => cleanText(v)).filter(Boolean);
      if (!wantVals.length) continue;

      // Find the label element for this attribute inside the Custom Attributes modal
      const labelEls = Array.from(scope.querySelectorAll('label, span, div, td, th')).filter((el) => {
        if (!isElVisible(el) || panel.contains(el)) return false;
        if (el.children.length > 0) return false;
        return cleanText(el.textContent).replace(/:$/, '').toLowerCase() === wantName;
      });
      const labelEl = labelEls[0];
      if (!labelEl) continue;

      // Walk up to the row container holding the label + control (+ optional "+" button)
      let rowEl = labelEl.parentElement;
      for (let d = 0; d < 5 && rowEl && rowEl !== scope; d++) {
        const hasCtrl = rowEl.querySelector('select, input, textarea, [role="combobox"], button, [role="button"]');
        if (hasCtrl) break;
        rowEl = rowEl.parentElement;
      }
      if (!rowEl) continue;
      rowEl.scrollIntoView({ block: 'center' });
      await sleep(80);

      // 1. Native <select> (e.g. Content Type, Document Access, Notification)
      const sel = rowEl.querySelector('select');
      if (isElVisible(sel)) {
        const want = wantVals[0].toLowerCase();
        const opt = Array.from(sel.options).find((o) => cleanText(o.textContent).toLowerCase() === want || cleanText(o.value).toLowerCase() === want);
        if (opt) {
          sel.value = opt.value;
          sel.dispatchEvent(new Event('change', { bubbles: true }));
          await sleep(120);
        }
        continue;
      }

      // 2. Editable text <input> / <textarea> (e.g. JS Theme)
      const inp = rowEl.querySelector('input[type="text"], input:not([type]), textarea');
      if (isElVisible(inp) && !inp.readOnly && !inp.disabled && inp.getAttribute('role') !== 'combobox') {
        setReactInputValue(inp, wantVals.join(', '));
        await sleep(120);
        continue;
      }

      // 3. Multi-select table with circular "+" button (e.g. Region, Certification, A, kVA, kW, V)
      const plusBtn = Array.from(rowEl.querySelectorAll('button, [role="button"]')).find((b) => {
        if (!isElVisible(b)) return false;
        const t = cleanText(b.textContent);
        const ti = cleanText(b.getAttribute('title') || b.getAttribute('aria-label') || '').toLowerCase();
        return t === '+' || ti.includes('add') || ti.includes('select') || Boolean(b.querySelector('[class*="plus" i], [class*="add" i], svg'));
      });
      const rowTxt = (rowEl.textContent || '').toLowerCase();
      if (plusBtn && rowTxt.includes('name')) {
        // Skip if all requested values are already listed in this row
        const missingVals = wantVals.filter((v) => !rowTxt.includes(v.toLowerCase()));
        if (missingVals.length > 0) {
          plusBtn.click();
          await sleep(300);
          for (const v of missingVals) {
            const opt = await waitFor(() => {
              const all = Array.from(document.querySelectorAll('[role="option"], [role="menuitem"], label, li, td, span, div')).filter((o) => isElVisible(o) && !panel.contains(o) && o.children.length === 0);
              return all.find((o) => cleanText(o.textContent).toLowerCase() === v.toLowerCase());
            }, 2500, 70);
            if (opt) {
              opt.click();
              await sleep(150);
            }
          }
          // Close nested picker modal if a second Done/OK/Add button opened on top
          const topDone = Array.from(document.querySelectorAll('button, [role="button"]')).filter((b) => isElVisible(b) && !panel.contains(b) && (cleanText(b.textContent).toLowerCase() === 'done' || cleanText(b.textContent).toLowerCase() === 'ok' || cleanText(b.textContent).toLowerCase() === 'add'));
          if (topDone.length > 1) {
            topDone[topDone.length - 1].click();
            await sleep(220);
          }
        }
        continue;
      }

      // 4. Custom single-select dropdown button (e.g. React dropdown for Content Type / Document Access / Notification)
      const ddBtn = rowEl.querySelector('[role="combobox"], [aria-haspopup="listbox"], button, [role="button"]');
      if (isElVisible(ddBtn)) {
        const want = wantVals[0].toLowerCase();
        if (cleanText(ddBtn.textContent).toLowerCase() === want) continue;
        ddBtn.click();
        await sleep(220);
        const opt = await waitFor(() => {
          const opts = Array.from(document.querySelectorAll('[role="option"], [role="menuitem"], li, .dropdown-item')).filter((o) => isElVisible(o) && !panel.contains(o));
          return opts.find((o) => cleanText(o.textContent).toLowerCase() === want);
        }, 2000, 70);
        if (opt) {
          opt.click();
          await sleep(150);
        }
      }
    }

    // Click the yellow "Done" button at the bottom of the Custom Attributes modal to apply & close
    if (modal && closeModal) {
      const doneBtn = findVisibleButton('Done', modal) || findVisibleButton('Save', modal) || findVisibleButton('OK', modal);
      if (doneBtn) {
        doneBtn.click();
        await waitFor(() => !isElVisible(modal), 5000, 80);
        await sleep(250);
      }
    }
  }

  function inferContentType(folderPath, title, fallback = 'General') {
    const fp = cleanText(folderPath).toLowerCase();
    const t = cleanText(title).toLowerCase();
    const both = `${fp} ${t}`;
    if (/\b(manual|manuals|datasheet|user guide|quick start|literature)\b/.test(both)) return 'Product Manuals';
    if (/\b(schematic|schematics|drawing|drawings|wiring|diagram|diagrams|pinout|blueprint)\b/.test(both)) return 'Schematics';
    if (/\b(firmware|bios|flash|software update|software download)\b/.test(both)) return 'Firmware';
    if (/\b(procedure|procedures|installation|pre-installation|maintenance|preventive|\bpm\b|commissioning|startup|shutdown|disassembly|reassembly|replacement|repair|troubleshooting|faults|alarms|checklist|inspection|calibration|conveying|unpacking|cable connections|tools, fittings)\b/.test(both)) return 'Service Procedures';
    if (/^home$/i.test(cleanText(title))) return 'Home';
    return fallback || 'General';
  }

  let pendingAutoImportAfterConnect = false;

  async function uploadLocalMediaFolderForImport() {
    const auth = mediaState.auth;
    if (!auth || !auth.token) throw new Error('Media Server not connected.');
    const items = importState.mediaItems || [];
    const folderOrder = importState.mediaFolderOrder || [];
    const rootName = importState.mediaRootName || 'Media';
    if (!items.length) return null;

    const domain = location.hostname || '';
    const inferMime = (name) => {
      const n = String(name || '').toLowerCase();
      if (n.endsWith('.pdf')) return 'application/pdf';
      if (n.endsWith('.dwg')) return 'application/acad';
      if (n.endsWith('.dxf')) return 'application/dxf';
      if (n.endsWith('.png')) return 'image/png';
      if (n.endsWith('.jpg') || n.endsWith('.jpeg')) return 'image/jpeg';
      if (n.endsWith('.gif')) return 'image/gif';
      if (n.endsWith('.svg')) return 'image/svg+xml';
      if (n.endsWith('.webp')) return 'image/webp';
      if (n.endsWith('.zip')) return 'application/zip';
      return 'application/octet-stream';
    };

    const listChildAssets = async (parentId, assetType = 'folder') => {
      const all = [];
      let lastKey = null;
      const seenKeys = new Set();
      for (let g = 0; g < 60; g++) {
        if (state.stopRequested) break;
        let url = `${auth.serviceHost}/media-server/v1/assets?departmentId=${encodeURIComponent(auth.deptId)}&type=${encodeURIComponent(assetType)}`;
        if (parentId) url += `&assetId=${encodeURIComponent(parentId)}`;
        if (lastKey) url += `&lastEvaluatedKey=${encodeURIComponent(typeof lastKey === 'string' ? lastKey : JSON.stringify(lastKey))}`;
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 15000);
        let resp;
        try {
          resp = await fetch(url, { headers: { Authorization: `Bearer ${auth.token}`, Accept: 'application/json' }, signal: ctrl.signal });
        } finally {
          clearTimeout(t);
        }
        if (resp.status === 401 || resp.status === 403) {
          mediaState.auth = null;
          try { sessionStorage.removeItem(MEDIA_AUTH_STORAGE_KEY); } catch (_) {}
          updateMediaButtons();
          throw new Error('Media Server session expired — reconnect Media Server and retry.');
        }
        if (!resp.ok) throw new Error(`Media Server list ${assetType}s failed (${resp.status})`);
        const data = await resp.json();
        const batch = Array.isArray(data) ? data : (data.assets || data.items || data.data || []);
        all.push(...batch);
        const nextKey = data && (data.lastEvaluatedKey || data.LastEvaluatedKey || null);
        const nextKeyStr = nextKey ? (typeof nextKey === 'string' ? nextKey : JSON.stringify(nextKey)) : '';
        if (!nextKeyStr || !batch.length || seenKeys.has(nextKeyStr)) break;
        seenKeys.add(nextKeyStr);
        lastKey = nextKey;
      }
      return all;
    };
    const listChildFolders = (parentId) => listChildAssets(parentId, 'folder');

    const folderIdCache = new Map();
    folderIdCache.set('', '');
    const existingFolders = new Set();

    const ensureRemoteFolder = async (parentId, folderName) => {
      const createUrl = `${auth.serviceHost}/media-server/v1/create/folder?departmentId=${encodeURIComponent(auth.deptId)}`;
      const resp = await fetch(createUrl, {
        method: 'POST',
        headers: { Authorization: `Bearer ${auth.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ domain, parentAssetId: parentId || '', currentFolderName: folderName }),
      });
      let data = {};
      try { data = await resp.json(); } catch (_) {}
      if (resp.ok && data && data.asset && data.asset.assetId) {
        return { assetId: data.asset.assetId, created: true };
      }
      // Fast-path for root-level folders: direct /assets/search (~100ms) instead of paginating every root folder on Media Server!
      if (!parentId) {
        try {
          const sCtrl = new AbortController();
          const st = setTimeout(() => sCtrl.abort(), 12000);
          let sResp;
          try {
            sResp = await fetch(
              `${auth.serviceHost}/media-server/v1/assets/search?q=${encodeURIComponent(folderName)}&departmentId=${encodeURIComponent(auth.deptId)}&type=folder`,
              { headers: { Authorization: `Bearer ${auth.token}`, Accept: 'application/json' }, signal: sCtrl.signal }
            );
          } finally {
            clearTimeout(st);
          }
          if (sResp.ok) {
            const sData = await sResp.json();
            const matches = Array.isArray(sData) ? sData : (sData.assets || sData.items || sData.data || []);
            const exact = matches.find((f) => cleanText(f.name).toLowerCase() === folderName.toLowerCase() && (!f.parentAssetId || f.parentAssetId === ''));
            const hit = exact || matches.find((f) => cleanText(f.name).toLowerCase() === folderName.toLowerCase());
            if (hit && hit.assetId) return { assetId: hit.assetId, created: false };
          }
        } catch (_) {}
      }
      const children = await listChildFolders(parentId || '');
      const hit = children.find((f) => cleanText(f.name).toLowerCase() === folderName.toLowerCase());
      if (hit && hit.assetId) return { assetId: hit.assetId, created: false };
      throw new Error((data && data.message) || `Create Media Server folder "${folderName}" failed (${resp.status})`);
    };

    addImportLog('☁️', `Media Server: Checking "${rootName}" (${items.length} media file(s))...`, '#0369a1');
    for (let i = 0; i < folderOrder.length; i++) {
      if (state.stopRequested) return null;
      await waitWhilePaused();
      if (state.stopRequested) return null;
      const relKey = folderOrder[i];
      const parts = relKey.split('/').filter(Boolean);
      let curParts = [];
      let parentId = '';
      for (const part of parts) {
        curParts.push(part);
        const key = curParts.join('/');
        if (folderIdCache.has(key)) { parentId = folderIdCache.get(key); continue; }
        setImportStatus(`Media Server — Checking folder: ${key}...`, 'info');
        const res = await ensureRemoteFolder(parentId, part);
        folderIdCache.set(key, res.assetId);
        if (!res.created) existingFolders.add(res.assetId);
        parentId = res.assetId;
        addImportLog(res.created ? '📁' : '📂', `Media Server ${res.created ? 'created' : 'already exists (reusing)'}: ${key}`, res.created ? '#0369a1' : '#6b7280');
      }
      setTabProgress('import', Math.max(tabProgress.import, Math.min(8, Math.round(((i + 1) / Math.max(1, folderOrder.length)) * 8))));
    }

    // Batch-list existing files per reused folder so already-uploaded files are skipped in ~1s instead of N API calls
    const existingFilesByFolder = new Map();
    const uniqueParentIds = Array.from(new Set(items.map((it) => folderIdCache.get(it.relFolderKey) || '').filter((id) => id && existingFolders.has(id))));
    for (const fid of uniqueParentIds) {
      if (state.stopRequested) return null;
      setImportStatus('Phase 1/3 — Checking which media files are already on Media Server...', 'info');
      try {
        const remoteFiles = await listChildAssets(fid, 'file');
        existingFilesByFolder.set(fid, new Set(remoteFiles.map((f) => cleanText(f.name).toLowerCase()).filter(Boolean)));
      } catch (_) {}
    }

    const preExistingCount = items.filter((it) => {
      const fid = folderIdCache.get(it.relFolderKey) || '';
      const set = existingFilesByFolder.get(fid);
      return Boolean(set && set.has(cleanText(it.fileName).toLowerCase()));
    }).length;
    const toUploadCount = items.length - preExistingCount;
    if (preExistingCount > 0) {
      addImportLog(
        '⏭️',
        toUploadCount === 0
          ? `All ${preExistingCount}/${items.length} media file(s) already exist on Media Server — skipping upload!`
          : `Media check: ${preExistingCount} already on Media Server (skipping) · ${toUploadCount} new to upload`,
        '#6b7280'
      );
    }

    let uploaded = 0, skipped = 0, failed = 0, processed = 0;
    const toUpload = [];
    for (const item of items) {
      const parentFolderAssetId = folderIdCache.get(item.relFolderKey) || '';
      const existingSet = existingFilesByFolder.get(parentFolderAssetId);
      if (existingSet && existingSet.has(cleanText(item.fileName).toLowerCase())) {
        skipped++;
        processed++;
      } else {
        toUpload.push({ item, parentFolderAssetId });
      }
    }
    if (skipped > 0) {
      setTabProgress('import', Math.max(tabProgress.import, 8 + Math.round((processed / Math.max(1, items.length)) * 14)));
    }

    const IMP_UPLOAD_BATCH = 4;
    let corsBlockedErr = null;
    for (let bStart = 0; bStart < toUpload.length; bStart += IMP_UPLOAD_BATCH) {
      if (state.stopRequested) return null;
      await waitWhilePaused();
      if (state.stopRequested) return null;
      const batch = toUpload.slice(bStart, bStart + IMP_UPLOAD_BATCH);
      setImportStatus(`Phase 1/3 — Uploading media (${processed + 1}–${Math.min(items.length, processed + batch.length)}/${items.length} · ${uploaded} uploaded, ${skipped} skipped): ${batch[0].item.fileName}`, 'info');
      await Promise.all(batch.map(async ({ item, parentFolderAssetId }) => {
        const mimeType = item.file.type || inferMime(item.fileName);
        try {
          const reqBody = {
            domain,
            parentFolderAssetId,
            assets: [{ name: item.fileName, size: item.file.size, mimeType, type: 'file' }],
          };
          const reqResp = await fetch(`${auth.serviceHost}/media-server/v1/upload/files?departmentId=${encodeURIComponent(auth.deptId)}`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${auth.token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify(reqBody),
          });
          const reqData = await reqResp.json();
          const assetRes = reqData && Array.isArray(reqData.assets) ? reqData.assets[0] : null;
          if (!assetRes) throw new Error((reqData && reqData.message) || `Upload request failed (${reqResp.status})`);
          if (assetRes.fileExists) {
            skipped++;
          } else {
            if (assetRes.isError || !assetRes.uploadURL) throw new Error(assetRes.message || 'No uploadURL returned');
            const buf = await item.file.arrayBuffer();
            const putResp = await fetch(assetRes.uploadURL, {
              method: 'PUT',
              headers: { 'Content-Type': mimeType },
              body: buf,
            });
            if (!putResp.ok) throw new Error(`S3 PUT failed (${putResp.status})`);
            uploaded++;
          }
        } catch (err) {
          failed++;
          const msg = err.message || String(err);
          if (/failed to fetch|cors|networkerror/i.test(msg) && uploaded === 0 && !corsBlockedErr) {
            addImportLog('⚠️', `Direct S3 upload blocked by CORS from eGain tab — upload "${rootName}" on the Media Server tab (v5.2+), then re-run Import!`, '#b91c1c');
            corsBlockedErr = new Error(`Direct S3 upload blocked from eGain origin. Open Media Server tab → click ePilot → Upload Folder "${rootName}" first, then run Import!`);
          } else {
            addImportLog('⚠️', `Media upload error (${item.fileName}): ${msg}`, '#b91c1c');
          }
        } finally {
          processed++;
          setTabProgress('import', Math.max(tabProgress.import, 8 + Math.round((processed / Math.max(1, items.length)) * 14)));
        }
      }));
      if (corsBlockedErr) throw corsBlockedErr;
    }

    addImportLog('✅', `Media Server check complete: ${uploaded} uploaded · ${skipped} already on Media Server${failed ? ` · ${failed} failed` : ''}.`, '#047857');
    const rootAssetId = folderIdCache.get(rootName) || '';
    const specificRoot = rootAssetId ? { assetId: rootAssetId, name: rootName } : null;
    const fetchedMap = await fetchMediaMapDirectly(rootName, specificRoot);
    if (ui.medFolder) ui.medFolder.value = rootName;
    if (ui.impAutoMedia) ui.impAutoMedia.checked = true;
    return fetchedMap;
  }

  async function runImportFolder(resume = false) {
    if (state.running || importState.items.length === 0) return;
    const canResume = resume && importState.stoppedMidRun && importState.resumeIndex < importState.items.length;
    const destTr = getSelectedFolderRow();
    if (!canResume && !destTr) {
      setImportStatus('Please click a destination folder in eGain first.', 'error');
      return;
    }

    const hasLocalMedia = importState.mediaItems && importState.mediaItems.length > 0;
    if (hasLocalMedia && !hasValidMediaAuth()) {
      updateMediaConnUI();
      pendingAutoImportAfterConnect = true;
      const msUrl = getMediaServerLandingUrl('#epilot-autoconnect');
      if (!msUrl) {
        setImportStatus('Cancelled: Tenant ID is required to open Media Server.', 'warn');
        return;
      }
      setImportStatus(`Opening Media Server to connect for "${importState.mediaRootName}" — click your ePilot bookmarklet once there and Import will start automatically!`, 'warn');
      window.open(msUrl, '_blank');
      return;
    }

    const includeRoot = true;
    const skipExisting = ui.impSkipExisting ? ui.impSkipExisting.checked : true;
    const autoLinkArticles = ui.impAutoArticles ? ui.impAutoArticles.checked : true;
    const autoCtype = true;
    const titleSrc = 'filename';
    const postMode = ui.impMode.value;
    const postLabel = postMode === 'publish' ? 'Save & Publish' : postMode === 'save' ? 'Save Only (Checked Out)' : 'Save & Check-In';
    const destPath = destTr ? (computeFolderPath(destTr) || getFolderInfo(destTr).name) : '';

    // Release Gate 1: Block import if any preflight read/empty/wrapper error exists
    if (importState.preflightErrors && importState.preflightErrors.length > 0) {
      setImportStatus(`🛑 Preflight blocked (${importState.preflightErrors.length} file error(s)). Fix unreadable/empty files (e.g. shorter Windows path) and re-select folder.`, 'error');
      return;
    }

    const savedImpPath = importState.destPath || '';
    if (postMode === 'publish' && (/\bZzz Archive\b/i.test(destPath) || (canResume && /\bZzz Archive\b/i.test(savedImpPath)))) {
      setImportStatus('🛑 SAFETY STOP: Publishing inside Zzz Archive is permanently disabled. Switch to "Save & Check-In".', 'error');
      return;
    }
    if (!canResume && destPath) importState.destPath = destPath;

    if (!canResume) {
      const mediaLine = hasLocalMedia
        ? `\nMedia Server: Upload "${importState.mediaRootName}" (${importState.mediaItems.length} files) & auto-link all media in one go!`
        : (mediaState.map ? `\nAuto-link media: Using "${mediaState.map.folderName}"` : '');
      const artLinkLine = autoLinkArticles
        ? `\nAuto-link articles: Yes (Pass 1: save all -> Pass 2: link verified .htm refs & validate -> ${postLabel})`
        : `\nAuto-link articles: No`;
      if (!window.confirm(
        `ePilot: Import "${importState.rootFolderName}" (${importState.folderOrder.length} folders, ${importState.items.length} .htm files) into:\n\n${destPath}${mediaLine}${artLinkLine}\n\nCustom Attributes: ePilot will pre-fill JS Theme = ${FIXED_JS_THEME}, Document Access = Everyone & auto-detected Content Type on Article #1, then copy your attributes and auto-set Content Type for every remaining article.\nMode: ${postLabel}\nSkip existing: ${skipExisting ? 'Yes' : 'No'}\n\nClick OK to proceed.`
      )) {
        return;
      }
      importState.stoppedMidRun = false;
      importState.startedAt = Date.now();
      importState.resumeIndex = 0;
      importState.doneKeys = new Set();
      importState.capturedTemplate = null;
      importState.logEntries = [];
      importState.pass1Manifest = [];
      importState.preChangeBackup = { savedAt: new Date().toISOString(), mode: 'import-pass2-link', rootPath: destPath, articles: [] };
      importState.counts = { folders: 0, created: 0, skipped: 0, errors: 0 };
      updateImportStatsUI();
      setTabProgress('import', 0);
      ui.impLog.innerHTML = '';
      if (ui.impExportLog) ui.impExportLog.style.display = 'none';
      if (ui.impExportBackup) ui.impExportBackup.style.display = 'none';
      setImportStatus('Starting folder & article import...', 'info');
    } else {
      importState.stoppedMidRun = false;
      setImportStatus(`Resuming import from file ${importState.resumeIndex + 1}/${importState.items.length}...`, 'info');
    }

    state.running = true;
    state.paused = false;
    state.stopRequested = false;
    activeRunTab = 'import';
    startRunTimer('import', canResume);
    renderTabRunIndicators();
    updateButtons();
    updateActionButtons();
    updateUploadButtons();
    updateImportButtons();

    const c = importState.counts;

    try {
      const destInfo = getFolderInfo(destTr);
      const baseFolderObj = {
        name: destInfo.name,
        level: destInfo.level,
        path: destPath,
        folderId: destInfo.folderId || parseFolderIdFromUrl(),
      };

      const folderCache = new Map(); // relKey -> folderObj
      folderCache.set('', baseFolderObj);

      // Build Live Tree preview entries from local folder structure (with nested article rows!)
      const treeEntries = importState.folderOrder.map((relKey) => {
        const parts = relKey ? relKey.split('/') : [];
        const folderItems = importState.items.filter((it) => it.relFolderKey === relKey);
        return {
          name: parts.length ? parts[parts.length - 1] : baseFolderObj.name,
          relativeDepth: parts.length,
          path: relKey,
          articleCount: 0,
          articleTotal: folderItems.length,
          treeArticles: folderItems.map((it) => ({
            key: `${it.relFolderKey}/${it.fileName}`,
            title: it.fileName.replace(/\.(html?|xhtml)$/i, ''),
            status: 'pending',
          })),
          status: 'pending',
          currentArticle: '',
        };
      });
      state.folders = treeEntries;
      state.stats.foldersTotal = treeEntries.length;
      state.stats.foldersDone = 0;
      renderLiveTree(true);

      const findTreeEntryByNormKey = (normKey) => treeEntries.find((t) => {
        const parts = (t.path || '').split('/').filter(Boolean);
        const eff = (includeRoot ? parts : parts.slice(1)).map(normalizeEgainFolderName).join('/');
        return eff === normKey;
      });
      const syncImportTreeFoldersDone = () => {
        state.stats.foldersDone = treeEntries.filter((t) => t.status === 'done').length;
      };

      const ensureFolderChain = async (relParts) => {
        let curParts = [];
        let parentObj = baseFolderObj;
        for (const rawPart of relParts) {
          const part = normalizeEgainFolderName(rawPart);
          curParts.push(part);
          const key = curParts.join('/');
          if (folderCache.has(key)) {
            parentObj = folderCache.get(key);
            continue;
          }
          const te = findTreeEntryByNormKey(key);
          if (te) {
            te.status = 'scanning';
            renderLiveTree(true);
          }
          setImportStatus(`Ensuring folder: ${key}...`, 'info');
          const res = await ensureSubfolderInEgain(parentObj, part);
          folderCache.set(key, res.folderObj);
          parentObj = res.folderObj;
          c.folders++;
          updateImportStatsUI();
          if (te) {
            te.status = 'done';
            syncImportTreeFoldersDone();
            renderLiveTree(true);
          }
          addImportLog(res.created ? '📁' : '📂', `${res.created ? 'Created' : 'Found'} folder: ${key}`, res.created ? '#0369a1' : '#6b7280');
        }
        return parentObj;
      };

      let mediaUploadedYet = false;
      if (!Array.isArray(importState.pass1Manifest)) importState.pass1Manifest = [];
      const recordManifestEntry = (entry) => {
        const idx = importState.pass1Manifest.findIndex((e) => e.relPath === entry.relPath);
        if (idx >= 0) importState.pass1Manifest[idx] = { ...importState.pass1Manifest[idx], ...entry };
        else importState.pass1Manifest.push(entry);
      };

      const processOneArticleItem = async (i) => {
        const item = importState.items[i];
        const itemKey = `${item.relFolderKey}/${item.fileName}`;
        const itemRelFolder = item.relFolderParts.join('/');
        const itemRelPath = itemRelFolder ? `${itemRelFolder}/${item.fileName}` : item.fileName;
        if (importState.doneKeys.has(itemKey)) return;

        const targetParts = includeRoot
          ? item.relFolderParts
          : item.relFolderParts.slice(1);
        const treeEntry = treeEntries.find((t) => t.path === item.relFolderKey);

        try {
          const targetFolderObj = await ensureFolderChain(targetParts);
          await ensureAncestorChainExpanded(targetFolderObj.path);
          await selectFolderAndWait(targetFolderObj);
          const liveDestId = parseFolderIdFromUrl();
          if (targetFolderObj.folderId && liveDestId && targetFolderObj.folderId !== liveDestId) {
            throw new Error(`Destination folder ID drift: expected ${targetFolderObj.folderId}, live URL has ${liveDestId}`);
          }
          for (const te of treeEntries) {
            if (te !== treeEntry && te.status === 'scanning') { te.status = te._created ? 'done' : 'pending'; te.currentArticle = ''; }
          }
          if (treeEntry) {
            treeEntry._created = true;
            treeEntry.status = 'scanning';
            treeEntry.currentArticle = item.fileName.replace(/\.(html?|xhtml)$/i, '');
            setTreeArticleStatus(treeEntry, itemKey, item.fileName.replace(/\.(html?|xhtml)$/i, ''), 'active');
            renderLiveTree(true);
          }

          const rawText = item.rawText !== undefined ? item.rawText : await item.file.text();
          const isEmptyBlank = Boolean(item.isEmptySource) && (!rawText || !rawText.trim());
          if (!isEmptyBlank && (!rawText || !rawText.trim())) {
            throw new Error(`Empty/unreadable source file (${itemKey}) — refusing to create blank draft`);
          }
          const parsedDoc = isEmptyBlank
            ? { title: item.fileName.replace(/\.(html?|xhtml)$/i, ''), bodyHtml: '' }
            : parseHtmFileContent(rawText, item.fileName, titleSrc);
          const { title, bodyHtml } = parsedDoc;
          if (!isEmptyBlank && (!bodyHtml || !bodyHtml.trim())) {
            throw new Error(`Parsed body HTML is empty for (${itemKey}) — refusing to create blank draft`);
          }
          setImportStatus(`Importing (${i + 1}/${importState.items.length}): ${title}`, 'info');

          // Check if an article with the same title already exists in this folder
          const existingTr = getArticleRows().find((tr) => cleanText(parseArticleRowMetadata(tr).title).toLowerCase() === cleanText(title).toLowerCase());
          if (existingTr && skipExisting) {
            const exMeta = parseArticleRowMetadata(existingTr);
            const liveUrlFolderId = parseFolderIdFromUrl() || '';
            if (liveUrlFolderId && !targetFolderObj.folderId) targetFolderObj.folderId = liveUrlFolderId;
            recordManifestEntry({
              relPath: itemRelPath,
              relFolder: itemRelFolder,
              fileName: item.fileName,
              title,
              folderPath: targetFolderObj.path,
              folderId: targetFolderObj.folderId || liveUrlFolderId || '',
              articleId: exMeta.articleId || '',
              numericId: /^\d+$/.test(exMeta.articleId || '') ? exMeta.articleId : '',
              skipped: true,
            });
            if (exMeta.isCheckedOut && (postMode === 'checkin' || postMode === 'publish')) {
              await openArticleForAction(exMeta);
              const fn = postMode === 'publish' ? performPublish : performCheckIn;
              let res = await fn();
              for (let rTry = 0; res !== 'done' && rTry < 2; rTry++) {
                await sleep(1000 + rTry * 700);
                res = await fn();
              }
              if (res === 'done') {
                c.skipped++;
                importState.doneKeys.add(itemKey);
                if (treeEntry) { treeEntry.articleCount++; setTreeArticleStatus(treeEntry, itemKey, title, 'done'); }
                addImportLog(postMode === 'publish' ? '🚀' : '📥', `${postMode === 'publish' ? 'Published' : 'Checked In'} existing locked draft: ${title}`, '#0369a1');
              } else {
                c.errors++;
                if (treeEntry) setTreeArticleStatus(treeEntry, itemKey, title, 'error');
                addImportLog('⚠️', `Existing article still locked (${postMode} failed): ${title}`, '#b91c1c');
              }
            } else {
              c.skipped++;
              importState.doneKeys.add(itemKey);
              if (treeEntry) { treeEntry.articleCount++; setTreeArticleStatus(treeEntry, itemKey, title, 'skipped'); }
              addImportLog('⏭️', `Skipped (already exists): ${title}`, '#6b7280');
            }
          } else {
            if (existingTr) {
              const rowMeta = parseArticleRowMetadata(existingTr);
              await openArticleForAction(rowMeta);
              await ensureEditModeFor(postMode === 'publish' ? 'Publish' : 'Check-In');
            } else {
              const openAndSubmitNewArticleModal = async () => {
                const newArtBtn = findCreateArticleButton();
                if (!newArtBtn) throw new Error('Create Article (+) button not found in Articles pane');
                newArtBtn.click();
                await sleep(450);
                const findNewArtModal = () => {
                  const matches = Array.from(document.querySelectorAll('[role="dialog"], [aria-modal="true"], .modal-dialog, .modal-content, [class*="modal" i]')).filter((m) => {
                    if (!isElVisible(m) || panel.contains(m)) return false;
                    const txt = m.textContent || '';
                    return /New Article/i.test(txt) && Boolean(findVisibleButton('Done', m) || findVisibleButton('Cancel', m));
                  });
                  // Pick the INNERMOST modal dialog (smallest DOM subtree) so we never match an outer page wrapper!
                  matches.sort((a, b) => a.querySelectorAll('*').length - b.querySelectorAll('*').length);
                  return matches[0] || null;
                };
                const newArtModal = await waitFor(findNewArtModal, 5000, 80);
                if (!newArtModal) {
                  const bInfo = `${newArtBtn.tagName} title="${newArtBtn.getAttribute('title') || ''}" aria="${newArtBtn.getAttribute('aria-label') || ''}" testid="${newArtBtn.getAttribute('data-testid') || ''}" txt="${cleanText(newArtBtn.textContent)}"`;
                  return { status: 'no_modal', diag: bInfo };
                }
                await sleep(300);

                // Find Title* input specifically inside the innermost New Article modal
                const isTitleTextInput = (inp) => {
                  if (!inp || !isElVisible(inp) || inp.disabled || inp.readOnly) return false;
                  const tp = (inp.getAttribute('type') || 'text').toLowerCase();
                  if (tp !== 'text') return false;
                  if (inp.getAttribute('role') === 'combobox') return false;
                  return true;
                };
                const titleInput = await waitFor(() => {
                  const lbl = Array.from(newArtModal.querySelectorAll('label, span, div')).find((el) => el.children.length === 0 && /^Title\s*\*?$/i.test(cleanText(el.textContent)));
                  if (lbl) {
                    let row = lbl.parentElement;
                    for (let d = 0; d < 4 && row && row !== newArtModal; d++, row = row.parentElement) {
                      const inp = Array.from(row.querySelectorAll('input')).find(isTitleTextInput);
                      if (inp) return inp;
                    }
                  }
                  return Array.from(newArtModal.querySelectorAll('input')).find(isTitleTextInput);
                }, 4000, 70);

                const findEnabledDone = () => {
                  const b = findVisibleButton('Done', newArtModal) || findVisibleButton('Create', newArtModal) || findVisibleButton('Next', newArtModal) || findVisibleButton('OK', newArtModal);
                  if (!b) return null;
                  const isDis = b.disabled || b.getAttribute('aria-disabled') === 'true' || b.classList.contains('disabled');
                  return isDis ? null : b;
                };

                const triggerReactPropsOnChange = (el, val) => {
                  try {
                    const pKey = Object.keys(el).find((k) => k.startsWith('__reactProps$') || k.startsWith('__reactEventHandlers$'));
                    const props = pKey && el[pKey];
                    if (props && typeof props.onChange === 'function') {
                      props.onChange({
                        target: el,
                        currentTarget: el,
                        type: 'change',
                        bubbles: true,
                        nativeEvent: new Event('input', { bubbles: true }),
                        preventDefault: () => {},
                        stopPropagation: () => {},
                        persist: () => {},
                      });
                      return true;
                    }
                  } catch (_) {}
                  return false;
                };

                const fillTitle = async (attempt) => {
                  if (!titleInput) return;
                  titleInput.focus();
                  if (attempt === 1) {
                    setReactInputValue(titleInput, title);
                    titleInput.dispatchEvent(new KeyboardEvent('keyup', { key: 'a', bubbles: true }));
                  } else {
                    // Fallback: clear, execCommand insertText, force React tracker sync + direct React onChange + blur
                    setReactInputValue(titleInput, '');
                    await sleep(100);
                    titleInput.focus();
                    titleInput.select();
                    try { document.execCommand('insertText', false, title); } catch (_) {}
                    setReactInputValue(titleInput, title);
                    triggerReactPropsOnChange(titleInput, title);
                    titleInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
                    titleInput.dispatchEvent(new KeyboardEvent('keyup', { key: 'a', bubbles: true }));
                    titleInput.dispatchEvent(new Event('blur', { bubbles: true }));
                  }
                  await sleep(250);
                };

                await fillTitle(1);
                let doneBtn = await waitFor(findEnabledDone, 2500, 80);
                if (!doneBtn) {
                  await fillTitle(2);
                  doneBtn = await waitFor(findEnabledDone, 3000, 80);
                }
                if (!doneBtn) {
                  const allInps = Array.from(newArtModal.querySelectorAll('input')).map((i) => `${i.readOnly || i.disabled ? 'ro' : 'ed'}="${cleanText(i.value)}"`).join(', ');
                  const rawDone = findVisibleButton('Done', newArtModal) || findVisibleButton('Create', newArtModal);
                  const doneInfo = rawDone ? `done[dis=${rawDone.disabled},aria=${rawDone.getAttribute('aria-disabled') || ''},cls=${String(rawDone.className || '').slice(0, 40)}]` : 'done=missing';
                  const errTxt = Array.from(newArtModal.querySelectorAll('[class*="error" i], [class*="invalid" i], [role="alert"]')).map((e) => cleanText(e.textContent)).filter(Boolean).join(' | ');
                  const cancelBtn = findVisibleButton('Cancel', newArtModal);
                  if (cancelBtn) {
                    cancelBtn.click();
                    await sleep(300);
                    const confirmYes = Array.from(document.querySelectorAll('[role="dialog"], [aria-modal="true"], .modal-dialog, .modal-content, [class*="modal" i]')).find((m) => isElVisible(m) && !panel.contains(m) && /Are you sure/i.test(m.textContent || '') && findVisibleButton('Yes', m));
                    if (confirmYes) {
                      const yb = findVisibleButton('Yes', confirmYes);
                      if (yb) { yb.click(); await sleep(300); }
                    }
                  }
                  await sleep(350);
                  return { status: 'done_disabled', diag: `inputs=[${allInps}] ${doneInfo}${errTxt ? ` err="${errTxt}"` : ''}` };
                }
                doneBtn.click();
                await waitFor(() => !isElVisible(newArtModal), 8000, 80);
                await sleep(350);
                return { status: 'ok' };
              };

              const prevUrlId = parseArticleIdFromUrl();
              let modalRes = await openAndSubmitNewArticleModal();
              if (modalRes.status !== 'ok') {
                // Force re-click the folder row (even if alreadySelected) and retry once
                const liveRow = findLiveFolderRow(targetFolderObj);
                if (liveRow) {
                  const clickTarget = liveRow.querySelector('.listViewForTree .common-ellipses') || liveRow.querySelector('td.listViewForTreeContainer') || liveRow;
                  clickTarget.click();
                  await sleep(600);
                }
                modalRes = await openAndSubmitNewArticleModal();
                if (modalRes.status === 'no_modal') {
                  throw new Error(`New Article modal did not open for "${title}" (${modalRes.diag || ''})`);
                }
                if (modalRes.status !== 'ok') {
                  throw new Error(`Done button stayed disabled in New Article modal for "${title}" (${modalRes.diag || ''})`);
                }
              }
              // Wait for new article editor to mount — or catch eGain's "Conflicts: Article with same name already exists" dialog!
              let conflictDuplicate = false;
              await waitFor(() => {
                const conflictDlg = Array.from(document.querySelectorAll('[role="dialog"], [aria-modal="true"], .modal-dialog, .modal-content, [class*="modal" i]')).find((m) => {
                  if (!isElVisible(m) || panel.contains(m)) return false;
                  return /Article with same name already exists|Conflicts/i.test(m.textContent || '') && Boolean(findVisibleButton('OK', m));
                });
                if (conflictDlg) {
                  conflictDuplicate = true;
                  const okBtn = findVisibleButton('OK', conflictDlg);
                  if (okBtn) okBtn.click();
                  return true;
                }
                const curId = parseArticleIdFromUrl();
                const hasEditor = Boolean(document.querySelector('iframe.cke_wysiwyg_frame, textarea.cke_source'));
                const hasSave = Boolean(findSaveButton() || findVisibleButton('Check-In') || findVisibleButton('Publish'));
                return (curId !== prevUrlId || hasSave) && hasEditor;
              }, 12000, 100);
              if (conflictDuplicate) {
                await sleep(300);
                const newArtCancel = Array.from(document.querySelectorAll('[role="dialog"], [aria-modal="true"], .modal-dialog, .modal-content')).find((m) => isElVisible(m) && !panel.contains(m) && findVisibleButton('Cancel', m));
                if (newArtCancel) {
                  const cBtn = findVisibleButton('Cancel', newArtCancel);
                  if (cBtn) {
                    cBtn.click();
                    const confirmYes = await waitFor(() => {
                      const dlg = Array.from(document.querySelectorAll('[role="dialog"], [aria-modal="true"], .modal-dialog, .modal-content, [class*="modal" i]')).find((m) => isElVisible(m) && !panel.contains(m) && /Are you sure you want to cancel/i.test(m.textContent || '') && findVisibleButton('Yes', m));
                      return dlg ? findVisibleButton('Yes', dlg) : null;
                    }, 1800, 80);
                    if (confirmYes) { confirmYes.click(); await sleep(300); }
                  }
                }
                c.skipped++;
                if (treeEntry) { treeEntry.articleCount++; setTreeArticleStatus(treeEntry, itemKey, title, 'skipped'); }
                importState.doneKeys.add(itemKey);
                addImportLog('⏭️', `Skipped (already exists): ${title}`, '#6b7280');
                return;
              }
              await sleep(350);
            }

            let finalBodyHtml = bodyHtml;
            let mediaMatchNote = '';
            if (mediaState.map) {
              const medRes = rewriteHtmlWithMediaMap(bodyHtml, mediaState.map, { linkImgs: true, linkFiles: true, skipLinked: true });
              if (medRes.changed) finalBodyHtml = medRes.html;
              if (medRes.linkedCount > 0 || medRes.missingFiles.length > 0) {
                mediaMatchNote = ` · assets: ${medRes.linkedCount} matched` + (medRes.missingFiles.length ? `, ${medRes.missingFiles.length} missing (${medRes.missingFiles.join(', ')})` : '');
              }
            }
            if (finalBodyHtml || existingTr) {
              await setEditorBodyHtml(finalBodyHtml);
            }
            let chosenCtype = '';
            if (!importState.capturedTemplate) {
              const firstCtype = autoCtype ? inferContentType(targetFolderObj.path, title, 'General') : 'General';
              chosenCtype = firstCtype;
              await pauseForUserTemplateAttributes(firstCtype);
              if (state.stopRequested) return;
              // Right after user clicks Continue Import, upload local Media folder (if selected) so Article #1 is also auto-linked before Save & Check-In!
              if (hasLocalMedia && !mediaUploadedYet && !state.stopRequested) {
                await uploadLocalMediaFolderForImport();
                mediaUploadedYet = true;
                if (state.stopRequested) return;
                if (mediaState.map) {
                  const medRes = rewriteHtmlWithMediaMap(bodyHtml, mediaState.map, { linkImgs: true, linkFiles: true, skipLinked: true });
                  if (medRes.changed) {
                    finalBodyHtml = medRes.html;
                    await sleep(300);
                    await ensureEditModeFor(postMode === 'publish' ? 'Publish' : 'Check-In');
                    if (finalBodyHtml || existingTr) {
              await setEditorBodyHtml(finalBodyHtml);
            }
                    await sleep(250);
                  }
                  if (medRes.linkedCount > 0 || medRes.missingFiles.length > 0) {
                    mediaMatchNote = ` · assets: ${medRes.linkedCount} matched` + (medRes.missingFiles.length ? `, ${medRes.missingFiles.length} missing (${medRes.missingFiles.join(', ')})` : '');
                  }
                }
              }
            } else {
              const attrsToApply = importState.capturedTemplate.map((a) => ({ ...a }));
              if (autoCtype) {
                const tplCtype = (attrsToApply.find((a) => a.name.toLowerCase() === 'content type') || {}).value || 'General';
                chosenCtype = inferContentType(targetFolderObj.path, title, tplCtype);
                const idx = attrsToApply.findIndex((a) => a.name.toLowerCase() === 'content type');
                if (idx >= 0) attrsToApply[idx].value = chosenCtype;
                else attrsToApply.push({ name: 'Content Type', value: chosenCtype });
              }
              await applyCustomAttributes(attrsToApply, true);
            }
            await performSave();
            const ctypeTag = chosenCtype ? ` [${chosenCtype}]` : '';
            const savedArtId = parseArticleIdFromUrl() || (existingTr ? parseArticleRowMetadata(existingTr).articleId : '') || 'unknown-id';
            const needsPass2Link = Boolean(autoLinkArticles && hasEligibleArticleLinksInHtml(finalBodyHtml, itemRelFolder));
            const liveUrlFolderId = parseFolderIdFromUrl() || '';
            if (liveUrlFolderId && !targetFolderObj.folderId) targetFolderObj.folderId = liveUrlFolderId;
            recordManifestEntry({
              relPath: itemRelPath,
              relFolder: itemRelFolder,
              fileName: item.fileName,
              title,
              folderPath: targetFolderObj.path,
              folderId: targetFolderObj.folderId || liveUrlFolderId || '',
              articleId: savedArtId !== 'unknown-id' ? savedArtId : '',
              numericId: /^\d+$/.test(savedArtId) ? savedArtId : '',
              skipped: false,
              needsPass2Link,
              itemKey,
              treePath: item.relFolderKey,
              preLinkHtml: finalBodyHtml,
            });

            const verifyAfterAction = async (actionLabel, okColor, retryActionFn = null, holdTreePending = false) => {
              // Gate 2: Poll until saved/checked-in preview matches transformed input (avoids false fails on transient <p><br></p> while CKEditor reloads)
              const pollVerify = async (timeoutMs = 7000) => {
                let lastCheck = { ok: false, reason: 'Saved body is BLANK after check-in/save' };
                const matched = await waitFor(() => {
                  const html = readOpenArticleBodyHtml();
                  const cRes = verifySavedBodyMatchesInput(finalBodyHtml, html);
                  lastCheck = cRes;
                  return cRes.ok;
                }, timeoutMs, 150);
                return matched ? { ok: true, reason: 'verified' } : lastCheck;
              };

              let check = await pollVerify(7000);
              // Auto-recover once if eGain genuinely dropped the body on Save/Check-In
              if (!check.ok && !state.stopRequested) {
                addImportLog('🔄', `Verify mismatch [${savedArtId}] (${check.reason}) — retrying write & save once...`, '#b45309');
                try {
                  const targetBtn = postMode === 'publish' ? 'Publish' : 'Check-In';
                  await ensureEditModeFor(targetBtn);
                  if (finalBodyHtml || existingTr) {
              await setEditorBodyHtml(finalBodyHtml);
            }
                  await performSave();
                  if (retryActionFn) {
                    let rr = await retryActionFn();
                    if (rr === 'skipped') { await sleep(800); rr = await retryActionFn(); }
                  }
                  check = await pollVerify(7000);
                } catch (_) {}
              }

              if (check.ok) {
                c.created++;
                if (treeEntry) {
                  treeEntry._created = true;
                  if (holdTreePending) {
                    setTreeArticleStatus(treeEntry, itemKey, title, 'pass1');
                  } else {
                    treeEntry.articleCount++;
                    setTreeArticleStatus(treeEntry, itemKey, title, 'done');
                  }
                }
                importState.doneKeys.add(itemKey);
                addImportLog('✅', `${existingTr ? 'Updated' : 'Created'} & ${actionLabel} [${savedArtId}]: ${title}${ctypeTag}${mediaMatchNote} (verified)`, okColor);
              } else {
                c.errors++;
                if (treeEntry) setTreeArticleStatus(treeEntry, itemKey, title, 'error');
                addImportLog('⚠️', `Body verification FAILED [${savedArtId}] (${itemKey}): ${check.reason}`, '#b91c1c');
              }
            };

            // Smart 2-Pass: articles WITH eligible cross-links save in Pass 1 and finalize in Pass 2; articles with 0 cross-links finish in 1 pass!
            const pass1Mode = needsPass2Link ? 'save' : postMode;
            if (pass1Mode === 'checkin') {
              let res = await performCheckIn();
              for (let rTry = 0; res !== 'done' && rTry < 2; rTry++) {
                await sleep(1100 + rTry * 800);
                res = await performCheckIn();
              }
              if (res === 'done') {
                await verifyAfterAction('Checked In', '#0369a1', performCheckIn, false);
              } else {
                c.errors++;
                if (treeEntry) setTreeArticleStatus(treeEntry, itemKey, title, 'error');
                addImportLog('⚠️', `Saved, but Check-In failed [${savedArtId}] (${itemKey}): ${title}`, '#b91c1c');
              }
            } else if (pass1Mode === 'publish') {
              let res = await performPublish();
              for (let rTry = 0; res !== 'done' && rTry < 2; rTry++) {
                await sleep(1100 + rTry * 800);
                res = await performPublish();
              }
              if (res === 'done') {
                await verifyAfterAction('Published', '#047857', performPublish, false);
              } else {
                c.errors++;
                if (treeEntry) setTreeArticleStatus(treeEntry, itemKey, title, 'error');
                addImportLog('⚠️', `Saved, but Publish failed [${savedArtId}] (${itemKey}): ${title}`, '#b91c1c');
              }
            } else {
              await verifyAfterAction(needsPass2Link ? 'Saved (queued for Pass 2 linking)' : 'Saved (Checked Out)', '#0369a1', null, needsPass2Link);
            }
          }
        } catch (err) {
          c.errors++;
          if (treeEntry) setTreeArticleStatus(treeEntry, itemKey, item.fileName.replace(/\.(html?|xhtml)$/i, ''), 'error');
          addImportLog('⚠️', `Error on ${item.fileName}: ${err.message || err}`, '#b91c1c');
          // Close any lingering modal so one error never blocks the next article
          const stuckModal = Array.from(document.querySelectorAll('[role="dialog"], [aria-modal="true"], .modal-dialog, .modal-content')).find((m) => isElVisible(m) && !panel.contains(m));
          if (stuckModal) {
            const cancelBtn = findVisibleButton('Cancel', stuckModal) || findVisibleButton('Close', stuckModal);
            if (cancelBtn) { cancelBtn.click(); await sleep(300); }
          }
        }

        if (treeEntry) {
          const allSettled = treeEntry.treeArticles && treeEntry.treeArticles.length > 0
            ? treeEntry.treeArticles.every((a) => a.status === 'done' || a.status === 'skipped' || a.status === 'error')
            : treeEntry.articleCount >= treeEntry.articleTotal;
          if (allSettled) {
            const hasErr = treeEntry.treeArticles && treeEntry.treeArticles.some((a) => a.status === 'error');
            treeEntry.status = hasErr ? 'error' : 'done';
            treeEntry.currentArticle = '';
            state.stats.foldersDone = treeEntries.filter((t) => t.status === 'done' || t.status === 'error').length;
          } else {
            treeEntry.status = treeEntry._created ? 'done' : 'pending';
            treeEntry.currentArticle = '';
          }
        }
        updateImportStatsUI();
        const doneArtPct = Math.min(99, Math.round((importState.doneKeys.size / Math.max(1, importState.items.length)) * 99));
        if (doneArtPct > tabProgress.import) setTabProgress('import', doneArtPct);
        renderLiveTree(false);
      };

      // STEP 1 (Article #1 First — ~10s!): Capture Custom Attributes template right away so the user can walk away hands-free!
      if (!canResume && !importState.capturedTemplate && importState.items.length > 0 && !state.stopRequested) {
        addImportLog('⚡', 'Step 1: Opening Article #1 right away to capture Custom Attributes template (hands-free after you click Continue)...', '#0369a1');
        for (let bIdx = 0; bIdx < importState.items.length; bIdx++) {
          if (state.stopRequested || importState.capturedTemplate) break;
          await waitWhilePaused();
          if (state.stopRequested || importState.capturedTemplate) break;
          await processOneArticleItem(bIdx);
          if (importState.capturedTemplate) break;
        }
      }

      // STEP 2 (optional): Upload local Media folder if not already uploaded during Article #1 bootstrap
      if (hasLocalMedia && !mediaUploadedYet && !state.stopRequested) {
        await uploadLocalMediaFolderForImport();
        mediaUploadedYet = true;
        if (state.stopRequested) throw new Error('Stopped during Media Server upload.');
      }

      // STEP 3: Create ONLY remaining unverified folders top-down before importing Articles #2..N!
      const folderPathsToEnsure = Array.from(new Set(
        importState.folderOrder
          .map((relKey) => {
            const parts = relKey.split('/').filter(Boolean);
            return (includeRoot ? parts : parts.slice(1)).join('/');
          })
          .filter((relKey) => relKey && !folderCache.has(relKey))
      )).sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b, undefined, { numeric: true }));

      if (folderPathsToEnsure.length > 0 && !state.stopRequested) {
        setImportStatus(`Verifying ${folderPathsToEnsure.length} remaining folder(s)...`, 'info');
        addImportLog('📁', `Verifying ${folderPathsToEnsure.length} remaining folder(s)...`, '#0369a1');
      }

      const failedFolders = [];
      for (let fIdx = 0; fIdx < folderPathsToEnsure.length; fIdx++) {
        if (state.stopRequested) break;
        await waitWhilePaused();
        if (state.stopRequested) break;
        const relKey = folderPathsToEnsure[fIdx];
        const parts = relKey.split('/');
        setImportStatus(`Folders ${fIdx + 1}/${folderPathsToEnsure.length}: ${relKey}`, 'info');
        try {
          await ensureFolderChain(parts);
        } catch (err) {
          failedFolders.push({ relKey, parts, err });
          addImportLog('🔄', `Deferring folder retry (${relKey}): ${err.message || err}`, '#6b7280');
        }
        const fPct = Math.min(32, Math.round(((fIdx + 1) / Math.max(1, folderPathsToEnsure.length)) * 32));
        if (fPct > tabProgress.import) setTabProgress('import', fPct);
      }

      if (failedFolders.length > 0 && !state.stopRequested) {
        setImportStatus(`Retrying ${failedFolders.length} folder(s)...`, 'info');
        const refreshBtn = document.querySelector('[data-testid*="refresh-folder" i], [title="Refresh"], button[aria-label="Refresh"]');
        if (isElVisible(refreshBtn) && !panel.contains(refreshBtn)) {
          refreshBtn.click();
          await sleep(800);
        }
        await ensureAncestorChainExpanded(baseFolderObj.path);
        for (let rIdx = 0; rIdx < failedFolders.length; rIdx++) {
          if (state.stopRequested) break;
          await waitWhilePaused();
          if (state.stopRequested) break;
          const { relKey, parts } = failedFolders[rIdx];
          setImportStatus(`Retrying folder ${rIdx + 1}/${failedFolders.length}: ${relKey}`, 'info');
          try {
            await ensureFolderChain(parts);
          } catch (err) {
            c.errors++;
            updateImportStatsUI();
            addImportLog('⚠️', `Folder failed (${relKey}): ${err.message || err}`, '#b91c1c');
          }
        }
      }
      if (35 > tabProgress.import) setTabProgress('import', 35);

      if (!state.stopRequested && importState.doneKeys.size < importState.items.length) {
        addImportLog('✅', `All ${c.folders} folder(s) ready. Importing remaining articles hands-free...`, '#047857');
      }

      // STEP 4: Import all remaining articles hands-free!
      const pass1FailedIndices = [];
      for (let i = canResume ? importState.resumeIndex : 0; i < importState.items.length; i++) {
        if (state.stopRequested) { importState.resumeIndex = i; break; }
        await waitWhilePaused();
        if (state.stopRequested) { importState.resumeIndex = i; break; }
        const p1Item = importState.items[i];
        const p1Key = `${p1Item.relFolderKey}/${p1Item.fileName}`;
        await processOneArticleItem(i);
        if (!state.stopRequested && !importState.doneKeys.has(p1Key)) {
          pass1FailedIndices.push(i);
        }
        importState.resumeIndex = i + 1;
        const step4Pct = Math.min(autoLinkArticles ? 78 : 99, 35 + Math.round(((i + 1) / Math.max(1, importState.items.length)) * (autoLinkArticles ? 43 : 64)));
        setTabProgress('import', Math.max(tabProgress.import, step4Pct));
      }

      // STEP 4B (Auto Self-Heal Pass 1): Retry any transient Pass 1 article errors once before Pass 2
      if (pass1FailedIndices.length > 0 && !state.stopRequested) {
        addImportLog('🩺', `Self-Heal (Pass 1): Retrying ${pass1FailedIndices.length} errored article(s) once...`, '#0369a1');
        setImportStatus(`Self-Heal (Pass 1): Retrying ${pass1FailedIndices.length} article(s)...`, 'info');
        await sleep(1200);
        for (let hIdx = 0; hIdx < pass1FailedIndices.length; hIdx++) {
          if (state.stopRequested) break;
          await waitWhilePaused();
          if (state.stopRequested) break;
          const origIdx = pass1FailedIndices[hIdx];
          const hItem = importState.items[origIdx];
          const hKey = `${hItem.relFolderKey}/${hItem.fileName}`;
          if (importState.doneKeys.has(hKey)) continue;
          const errBefore = c.errors;
          await processOneArticleItem(origIdx);
          if (importState.doneKeys.has(hKey) && c.errors === errBefore) {
            c.errors = Math.max(0, c.errors - 1);
            addImportLog('🩺', `Self-Healed (Pass 1): ${hItem.fileName}`, '#047857');
            updateImportStatsUI();
            renderLiveTree(false);
          }
        }
      }

      // STEP 5 (Smart Pass 2): Revisit articles with pending cross-links OR unlinked media (including skipped/existing articles on re-run), validate read-back, then Check-In / Publish
      if ((autoLinkArticles || mediaState.map) && !state.stopRequested && importState.pass1Manifest && importState.pass1Manifest.length > 0) {
        const rootManifestPath = `${baseFolderObj.path} > ${importState.rootFolderName}`;
        const impApiReady = await probeEgainApi(baseFolderObj.folderId, destTr);
        const aliasCache = new Map();

        // Hydrate missing numericId / articleId / linkAlias for all manifest entries (including Skip Existing targets)
        if (impApiReady) {
          const uniqueFolderIds = Array.from(new Set(importState.pass1Manifest.map((e) => e.folderId).filter(Boolean)));
          for (const fId of uniqueFolderIds) {
            if (state.stopRequested) break;
            try {
              const apiArts = await apiListArticlesInFolder(fId);
              for (const a of apiArts) {
                const v0 = a.versions && Array.isArray(a.versions.version) ? a.versions.version[0] : {};
                const aTitle = cleanText((v0 && v0.name) || a.name || '');
                const aAlt = extractAltIdFromApiArticle(a);
                const aNum = a.id ? String(a.id) : '';
                const aAlias = cleanText(a.linkAlias || (v0 && v0.linkAlias) || '');
                for (const m of importState.pass1Manifest) {
                  if (m.folderId === fId && cleanText(m.title) === aTitle) {
                    if (!m.articleId && aAlt) m.articleId = aAlt;
                    if (!m.numericId && aNum) m.numericId = aNum;
                    if (!m.linkAlias && aAlias) m.linkAlias = aAlias;
                  }
                }
              }
            } catch (_) {}
          }
        }

        // Persist verified import manifest for future standalone Bulk Actions runs
        saveImportManifest(rootManifestPath, importState.pass1Manifest);
        if (baseFolderObj.folderId) saveImportManifest(baseFolderObj.folderId, importState.pass1Manifest);

        // Determine which articles need Pass 2 (newly created with cross-links + any skipped/existing/created article that still has unlinked media or pending cross-links)
        const pass2Entries = [];
        for (const e of importState.pass1Manifest) {
          if (state.stopRequested) break;
          if (!e.skipped && e.needsPass2Link) {
            pass2Entries.push(e);
            continue;
          }
          // Fast API audit on skipped or 1-pass articles to catch any missed media or pending cross-links
          if (impApiReady && (e.numericId || e.articleId) && (mediaState.map || autoLinkArticles)) {
            try {
              const detailData = await egainApiGet(`/system/ws/v20/internal/kb/article/${encodeURIComponent(e.numericId || e.articleId)}/latest?$attribute=all&$lang=en-us&expandMacros=no`);
              const dArt = Array.isArray(detailData.article) ? detailData.article[0] : (detailData.article || {});
              const dVer = dArt && dArt.versions && Array.isArray(dArt.versions.version) ? dArt.versions.version[0] : {};
              const liveBody = (dVer && dVer.content) ? String(dVer.content).trim() : '';
              if (!liveBody) continue;
              const needsMedHeal = Boolean(mediaState.map && rewriteHtmlWithMediaMap(liveBody, mediaState.map, { linkImgs: true, linkFiles: true, skipLinked: true }).changed);
              const needsArtHeal = Boolean(autoLinkArticles && hasEligibleArticleLinksInHtml(liveBody, e.relFolder));
              if (needsMedHeal || needsArtHeal) {
                e._cachedLiveHtml = liveBody;
                e._healOnly = true;
                pass2Entries.push(e);
              }
            } catch (_) {}
          }
        }

        if (pass2Entries.length === 0) {
          addImportLog('⚡', 'Pass 2 skipped — 0 article(s) had pending cross-article links or unlinked media (all verified!).', '#047857');
        } else {
          setImportStatus(`Pass 2: Linking/healing ${pass2Entries.length} article(s)...`, 'info');
          addImportLog('🔗', `Pass 2: Linking/healing ${pass2Entries.length}/${importState.pass1Manifest.length} article(s) with pending links or unlinked media...`, '#0369a1');

          const verifiedIndex = buildVerifiedArticleIndex(importState.pass1Manifest, []);

          const runOnePass2Entry = async (entry, statusLabel) => {
            const p2TreeEntry = treeEntries.find((t) => t.path === entry.treePath);
            for (const te of treeEntries) {
              if (te !== p2TreeEntry && te.status === 'scanning') { te.status = 'pending'; te.currentArticle = ''; }
            }
            if (p2TreeEntry) {
              p2TreeEntry.status = 'scanning';
              p2TreeEntry.currentArticle = `Linking: ${entry.title}`;
              setTreeArticleStatus(p2TreeEntry, entry.itemKey, entry.title, 'active');
              renderLiveTree(true);
            }
            setImportStatus(statusLabel, 'info');

            let entryHadErr = false;
            let retryableErr = false;
            try {
              let liveHtml = entry._cachedLiveHtml || entry.preLinkHtml || '';
              if (!entry._cachedLiveHtml && impApiReady && (entry.numericId || entry.articleId)) {
                try {
                  const detailData = await egainApiGet(`/system/ws/v20/internal/kb/article/${encodeURIComponent(entry.numericId || entry.articleId)}/latest?$attribute=all&$lang=en-us&expandMacros=no`);
                  const dArt = Array.isArray(detailData.article) ? detailData.article[0] : (detailData.article || {});
                  const dVer = dArt && dArt.versions && Array.isArray(dArt.versions.version) ? dArt.versions.version[0] : {};
                  if (dVer && dVer.content) liveHtml = String(dVer.content).trim();
                } catch (_) {}
              }

              // Safety net: if Media Server map is loaded and any local media path slipped through Pass 1, heal it before cross-linking
              let p2MediaHealed = false;
              let baseHtmlForLinks = liveHtml;
              if (mediaState.map) {
                const p2Med = rewriteHtmlWithMediaMap(liveHtml, mediaState.map, { linkImgs: true, linkFiles: true, skipLinked: true });
                if (p2Med.changed) {
                  baseHtmlForLinks = p2Med.html;
                  p2MediaHealed = true;
                  addImportLog('🖼️', `Pass 2 healed ${p2Med.linkedCount} unlinked media asset(s) on ${entry.title}`, '#0369a1');
                }
              }

              const rw = await rewriteArticleLinksInHtml(
                baseHtmlForLinks,
                { articleId: entry.articleId, numericId: entry.numericId, title: entry.title, relFolder: entry.relFolder },
                verifiedIndex,
                aliasCache
              );
              if (p2MediaHealed && !rw.changed) {
                rw.changed = true;
                rw.html = baseHtmlForLinks;
              }
              for (const ar of rw.auditRows) {
                if (ar.action === 'flag') {
                  addImportLog('🚩', formatLinkAuditLog(ar, true), '#b45309');
                }
              }

              const needsFinalize = postMode === 'checkin' || postMode === 'publish';
              if (rw.changed || needsFinalize) {
                const folderObj = { path: entry.folderPath, folderId: entry.folderId, name: (entry.folderPath || '').split(' > ').pop() || '' };
                await ensureAncestorChainExpanded(entry.folderPath);
                await selectFolderAndWait(folderObj);
                const rowTr = await waitFor(() => getArticleRows().find((tr) => {
                  const m = parseArticleRowMetadata(tr);
                  return (entry.articleId && m.articleId === entry.articleId) || cleanText(m.title) === cleanText(entry.title);
                }), 5000, 100);
                if (!rowTr) throw new Error(`Article row not found in Pass 2: ${entry.title}`);
                const rowMeta = parseArticleRowMetadata(rowTr);
                await openArticleForAction(rowMeta);

                let linkVerified = true;
                if (rw.changed) {
                  importState.preChangeBackup.articles.push({
                    articleId: entry.articleId,
                    numericId: entry.numericId,
                    title: entry.title,
                    folderPath: entry.folderPath,
                    preHtml: liveHtml,
                  });
                  savePreLinkBackupToStorage(importState.preChangeBackup);
                  const editReady = await ensureEditModeFor('Check-In');
                  if (!editReady) throw new Error('Could not enter Edit mode in Pass 2');
                  await setEditorBodyHtml(rw.html);
                  await performSave();
                  const pollP2Verify = async (timeoutMs = 6000) => {
                    let lastVer = { ok: false, missing: rw.expectedTokens.slice() };
                    await waitFor(() => {
                      const sHtml = readOpenArticleBodyHtml();
                      const v = verifyArticleLinksInSavedHtml(sHtml, rw.expectedTokens);
                      const medOk = !p2MediaHealed || verifySavedBodyMatchesInput(rw.html, sHtml).ok;
                      lastVer = { ok: v.ok && medOk, missing: v.missing };
                      return lastVer.ok;
                    }, timeoutMs, 150);
                    return lastVer;
                  };
                  let ver = await pollP2Verify(6000);
                  if (!ver.ok && !state.stopRequested) {
                    await ensureEditModeFor('Check-In');
                    await setEditorBodyHtml(rw.html);
                    await performSave();
                    ver = await pollP2Verify(6000);
                  }
                  linkVerified = ver.ok;
                  if (!ver.ok) {
                    c.errors++;
                    entryHadErr = true;
                    retryableErr = true;
                    addImportLog('⚠️', `Pass 2 read-back verification FAILED (${entry.title}) — missing ${ver.missing.length} link token(s)`, '#b91c1c');
                  } else {
                    for (const ar of rw.auditRows) {
                      if (ar.action !== 'flag') {
                        addImportLog('🔗', formatLinkAuditLog(ar, false), '#047857');
                      }
                    }
                  }
                }

                const inZzzHere = /\bZzz Archive\b/i.test(entry.folderPath || '');
                const blockPublish = postMode === 'publish' && (inZzzHere || !linkVerified || rw.unresolved.length > 0);
                if (blockPublish) {
                  c.errors++;
                  entryHadErr = true;
                  addImportLog('🛑', `Publish held back for "${entry.title}" (${inZzzHere ? 'Zzz Archive' : !linkVerified ? 'read-back failed' : `${rw.unresolved.length} unresolved link(s)`}) — Checking In as Draft instead.`, '#b45309');
                }
                const finalAction = blockPublish ? 'checkin' : postMode;
                if (finalAction === 'publish') {
                  let res = await performPublish();
                  for (let rTry = 0; res !== 'done' && rTry < 2; rTry++) { await sleep(1000 + rTry * 700); res = await performPublish(); }
                  if (res !== 'done') { c.errors++; entryHadErr = true; retryableErr = true; addImportLog('⚠️', `Pass 2 Publish failed: ${entry.title}`, '#b91c1c'); }
                } else if (finalAction === 'checkin') {
                  let res = await performCheckIn();
                  for (let rTry = 0; res !== 'done' && rTry < 2; rTry++) { await sleep(1000 + rTry * 700); res = await performCheckIn(); }
                  if (res !== 'done') { c.errors++; entryHadErr = true; retryableErr = true; addImportLog('⚠️', `Pass 2 Check-In failed: ${entry.title}`, '#b91c1c'); }
                }
              }
            } catch (err) {
              c.errors++;
              entryHadErr = true;
              retryableErr = true;
              addImportLog('⚠️', `Pass 2 error (${entry.title}): ${err.message || err}`, '#b91c1c');
            }

            if (p2TreeEntry) {
              if (!entryHadErr) p2TreeEntry.articleCount++;
              setTreeArticleStatus(p2TreeEntry, entry.itemKey, entry.title, entryHadErr ? 'error' : 'done');
              const allSettled = p2TreeEntry.treeArticles && p2TreeEntry.treeArticles.length > 0
                ? p2TreeEntry.treeArticles.every((a) => a.status === 'done' || a.status === 'skipped' || a.status === 'error')
                : p2TreeEntry.articleCount >= p2TreeEntry.articleTotal;
              if (allSettled) {
                const hasErr = p2TreeEntry.treeArticles && p2TreeEntry.treeArticles.some((a) => a.status === 'error');
                p2TreeEntry.status = hasErr ? 'error' : 'done';
                p2TreeEntry.currentArticle = '';
                state.stats.foldersDone = treeEntries.filter((t) => t.status === 'done' || t.status === 'error').length;
              } else {
                p2TreeEntry.status = p2TreeEntry._created ? 'done' : 'pending';
                p2TreeEntry.currentArticle = '';
              }
              renderLiveTree(false);
            }
            updateImportStatsUI();
            return { ok: !entryHadErr, retryableErr };
          };

          const pass2FailedEntries = [];
          for (let mIdx = 0; mIdx < pass2Entries.length; mIdx++) {
            if (state.stopRequested) break;
            await waitWhilePaused();
            if (state.stopRequested) break;
            const entry = pass2Entries[mIdx];
            const p2Pct = Math.min(99, 78 + Math.round(((mIdx + 1) / Math.max(1, pass2Entries.length)) * 21));
            setTabProgress('import', Math.max(tabProgress.import, p2Pct));
            const p2Res = await runOnePass2Entry(entry, `Pass 2 (${mIdx + 1}/${pass2Entries.length}): ${entry.title}`);
            if (!p2Res.ok && p2Res.retryableErr) pass2FailedEntries.push(entry);
          }

          // STEP 5B (Auto Self-Heal Pass 2): Automatically retry any transient Pass 2 link / Check-In / Publish error once!
          if (pass2FailedEntries.length > 0 && !state.stopRequested) {
            addImportLog('🩺', `Self-Heal (Pass 2): Retrying ${pass2FailedEntries.length} errored article(s) once...`, '#0369a1');
            await sleep(1500);
            for (let hIdx = 0; hIdx < pass2FailedEntries.length; hIdx++) {
              if (state.stopRequested) break;
              await waitWhilePaused();
              if (state.stopRequested) break;
              const entry = pass2FailedEntries[hIdx];
              const healRes = await runOnePass2Entry(entry, `Self-Heal (${hIdx + 1}/${pass2FailedEntries.length}): ${entry.title}`);
              if (healRes.ok) {
                c.errors = Math.max(0, c.errors - 1);
                addImportLog('🩺', `Self-Healed (Pass 2): ${entry.title}`, '#047857');
                updateImportStatsUI();
                renderLiveTree(false);
              }
            }
          }
          // Re-persist manifest with all resolved linkAlias UUIDs
          saveImportManifest(rootManifestPath, importState.pass1Manifest);
          if (baseFolderObj.folderId) saveImportManifest(baseFolderObj.folderId, importState.pass1Manifest);
        }
      }

      const elapsed = formatDuration(getRunElapsedMs('import'));
      if (state.stopRequested && importState.resumeIndex < importState.items.length) {
        importState.stoppedMidRun = true;
        setImportStatus(
          `⏸ Stopped at ${importState.resumeIndex}/${importState.items.length} · Folders: ${c.folders} · Created: ${c.created} · Skipped: ${c.skipped} · Errors: ${c.errors}`,
          'warn'
        );
      } else {
        importState.stoppedMidRun = false;
        setTabProgress('import', 100);
        const hasIssues = c.errors > 0;
        setImportStatus(
          `${hasIssues ? '⚠️' : '✅'} Done in ${elapsed}! Folders: ${c.folders} · Created: ${c.created} · Skipped: ${c.skipped} · Errors: ${c.errors}`,
          hasIssues ? 'warn' : 'done'
        );
        addImportLog(
          hasIssues ? '⚠️' : '✅',
          `Import finished in ${elapsed} — Folders: ${c.folders} · Created: ${c.created} · Skipped: ${c.skipped} · Errors: ${c.errors}`,
          hasIssues ? '#b45309' : '#047857'
        );
      }
    } catch (err) {
      setImportStatus(`⚠️ Error: ${err.message || err}`, 'error');
    } finally {
      pauseRunTimer('import');
      state.running = false;
      state.paused = false;
      activeRunTab = '';
      renderTabRunIndicators();
      updateHeaderProgress();
      updateButtons();
      updateActionButtons();
      updateUploadButtons();
      updateImportButtons();
      updateMediaButtons();
    }
  }


  ui.impPick.addEventListener('click', () => ui.impDir.click());
  if (ui.impZipPick && ui.impZip) ui.impZipPick.addEventListener('click', () => ui.impZip.click());

  function computeImportReadinessHtml() {
    if (!importState.items || !importState.items.length) return '';
    const pkgByRel = new Set();
    const pkgByFile = new Map();
    for (const it of importState.items) {
      const rf = it.relFolderParts.slice(1).join('/');
      const rp = rf ? `${rf}/${it.fileName}` : it.fileName;
      pkgByRel.add(rp.toLowerCase());
      const fl = it.fileName.toLowerCase();
      pkgByFile.set(fl, (pkgByFile.get(fl) || 0) + 1);
    }
    const localMediaSet = new Set((importState.mediaItems || []).map((m) => m.fileName.toLowerCase()));
    const hasLocalMediaSet = localMediaSet.size > 0;
    let artTotal = 0, artOk = 0, artBad = 0;
    let medTotal = 0, medOk = 0;
    const medMissing = new Set();
    for (const it of importState.items) {
      const raw = String(it.rawText || '');
      if (!raw.trim()) continue;
      const div = document.createElement('div');
      div.innerHTML = raw;
      const srcRf = it.relFolderParts.slice(1).join('/');
      for (const a of Array.from(div.querySelectorAll('a[href]'))) {
        const href = (a.getAttribute('href') || '').trim();
        if (!href || /^(#|mailto:|javascript:|tel:|void\()/i.test(href)) continue;
        if (/\.html?(\?|#|$)/i.test(href) && !/^https?:\/\//i.test(href)) {
          artTotal++;
          const res = resolveRelativeHtmHref(href, srcRf);
          if (res.eligible && !res.error) {
            const exactOk = pkgByRel.has(res.resolvedRelPath.toLowerCase());
            const bareOk = res.isBareFileName && pkgByFile.get(res.fileName.toLowerCase()) === 1;
            if (exactOk || bareOk) artOk++; else artBad++;
          } else artBad++;
        } else if (!/^https?:\/\//i.test(href) && /\.(pdf|dwg|dxf|docx?|xlsx?|xlsm|pptx?|zip|mp4|png|jpe?g|gif|svg|webp)(\?|#|$)/i.test(href)) {
          medTotal++;
          const base = extractMediaBasename(href).toLowerCase();
          if (hasLocalMediaSet) { if (localMediaSet.has(base)) medOk++; else if (base) medMissing.add(extractMediaBasename(href)); }
        }
      }
      for (const img of Array.from(div.querySelectorAll('img[src]'))) {
        const src = (img.getAttribute('src') || '').trim();
        if (!src || /^(data:|https?:\/\/)/i.test(src)) continue;
        medTotal++;
        const base = extractMediaBasename(src).toLowerCase();
        if (hasLocalMediaSet) { if (localMediaSet.has(base)) medOk++; else if (base) medMissing.add(extractMediaBasename(src)); }
      }
    }
    const bits = [];
    if (artTotal > 0) bits.push(`🔗 ${artTotal} article link(s) (${artOk} ready${artBad ? `, ${artBad} check` : ''})`);
    if (medTotal > 0) {
      if (hasLocalMediaSet) bits.push(`🖼️ ${medTotal} media ref(s) (${medOk} matched${medMissing.size ? `, ${medMissing.size} missing` : ''})`);
      else bits.push(`🖼️ ${medTotal} media ref(s)`);
    }
    return bits.length ? `<div id="egs-imp-readiness" style="font-size:10px;margin-top:3px;opacity:0.92;">${bits.join(' · ')}</div>` : '';
  }

  function refreshImportReadinessBadge() {
    if (!ui.impInfo || ui.impInfo.style.display === 'none') return;
    const old = ui.impInfo.querySelector('#egs-imp-readiness');
    if (old) old.remove();
    const html = computeImportReadinessHtml();
    if (html) {
      const host = ui.impInfo.querySelector('div[style*="min-width:0"]') || ui.impInfo;
      host.insertAdjacentHTML('beforeend', html);
    }
  }

  function finalizeImportPreflight(items, folderSet, preflightErrors, preflightWarnings, sourceLabel = '') {
    items.sort((a, b) => `${a.relFolderKey}/${a.fileName}`.localeCompare(`${b.relFolderKey}/${b.fileName}`, undefined, { numeric: true }));
    importState.rootFolderName = (items[0] && items[0].relFolderParts[0]) || sourceLabel || 'Selected Folder';
    importState.items = items;
    importState.folderOrder = Array.from(folderSet).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    importState.preflightErrors = preflightErrors;
    importState.preflightWarnings = preflightWarnings;
    importState.stoppedMidRun = false;
    importState.resumeIndex = 0;
    importState.doneKeys = new Set();

    ui.impInfo.style.display = 'block';
    if (preflightErrors.length > 0) {
      ui.impInfo.style.background = 'rgba(244,63,94,0.14)';
      ui.impInfo.style.borderColor = 'rgba(251,113,133,0.4)';
      ui.impInfo.style.color = '#be123c';
      const errList = preflightErrors.slice(0, 6).map((x) => `• ${escapeHtml(x)}`).join('<br/>') + (preflightErrors.length > 6 ? `<br/>… +${preflightErrors.length - 6} more` : '');
      ui.impInfo.innerHTML = `<div style="display:flex;align-items:flex-start;gap:6px;"><span style="display:inline-flex;margin-top:1px;flex-shrink:0;">${SVG.errCircle}</span><div style="min-width:0;"><div style="font-weight:700;">Preflight FAILED (${preflightErrors.length} of ${items.length} files blocked)</div><div style="font-size:10.5px;margin-top:3px;line-height:1.35;">${errList}</div></div></div>`;
      setImportStatus(`Import blocked: ${preflightErrors.length} file(s) failed preflight. Use 📦 .zip or move folder to C:\\ePilotTest\\ and re-select.`, 'error');
    } else if (preflightWarnings.length > 0) {
      ui.impInfo.style.background = 'rgba(245,158,11,0.14)';
      ui.impInfo.style.borderColor = 'rgba(251,191,36,0.4)';
      ui.impInfo.style.color = '#b45309';
      const warnList = preflightWarnings.slice(0, 4).map((x) => `• ${escapeHtml(x)}`).join('<br/>') + (preflightWarnings.length > 4 ? `<br/>… +${preflightWarnings.length - 4} more` : '');
      ui.impInfo.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:6px;"><div style="display:flex;align-items:flex-start;gap:6px;min-width:0;"><span style="display:inline-flex;margin-top:1px;flex-shrink:0;">${SVG.warnTri}</span><div style="min-width:0;"><div style="font-weight:700;">${escapeHtml(importState.rootFolderName)} — Preflight OK (${items.length}/${items.length}) · ${preflightWarnings.length} warning(s)</div><div style="font-size:10.5px;margin-top:3px;line-height:1.35;">${warnList}</div></div></div><button id="egs-imp-chip-chg" class="egs-chip-btn" title="Choose a different folder or .zip">Change</button></div>`;
      if (impPickRow) impPickRow.style.display = 'none';
      const chgW = ui.impInfo.querySelector('#egs-imp-chip-chg');
      if (chgW) chgW.addEventListener('click', () => { if (impPickRow) impPickRow.style.display = 'flex'; });
      setImportStatus(`Preflight passed (${importState.folderOrder.length} folders, ${items.length} files). Select your eGain folder and click Import.`, 'warn');
    } else {
      ui.impInfo.style.background = 'rgba(16,185,129,0.14)';
      ui.impInfo.style.borderColor = 'rgba(52,211,153,0.32)';
      ui.impInfo.style.color = '#047857';
      ui.impInfo.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;"><div style="display:flex;align-items:flex-start;gap:6px;min-width:0;"><span style="display:inline-flex;margin-top:1px;flex-shrink:0;">${SVG.okCircle}</span><div style="min-width:0;"><div style="font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(importState.rootFolderName)} — Preflight 100% OK</div><div style="font-size:10.5px;margin-top:1px;opacity:0.9;">${importState.folderOrder.length} folder(s) · ${items.length}/${items.length} .htm verified</div></div></div><button id="egs-imp-chip-chg" class="egs-chip-btn" title="Choose a different folder or .zip">Change</button></div>`;
      if (impPickRow) impPickRow.style.display = 'none';
      const chgOk = ui.impInfo.querySelector('#egs-imp-chip-chg');
      if (chgOk) chgOk.addEventListener('click', () => { if (impPickRow) impPickRow.style.display = 'flex'; });
      setImportStatus(`Preflight passed! Select your eGain target folder and click Import.`, 'info');
    }
    if (preflightErrors.length === 0) refreshImportReadinessBadge();
    updateImportButtons();
  }

  if (ui.impZip) {
    ui.impZip.addEventListener('change', async (e) => {
      const zipFile = e.target.files && e.target.files[0];
      if (!zipFile) return;
      try {
        setImportStatus(`Reading ${zipFile.name} (ZIP)...`, 'info');
        const buf = await zipFile.arrayBuffer();
        const bytes = new Uint8Array(buf);
        const dv = new DataView(buf);
        let eocd = -1;
        const minPos = Math.max(0, bytes.length - 65557);
        for (let i = bytes.length - 22; i >= minPos; i--) {
          if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
        }
        if (eocd === -1) throw new Error('Not a valid .zip archive.');
        const cdCount = dv.getUint16(eocd + 10, true);
        const cdOffset = dv.getUint32(eocd + 16, true);
        const dec = new TextDecoder('utf-8');
        const zipEntries = [];
        let p = cdOffset;
        for (let i = 0; i < cdCount; i++) {
          if (dv.getUint32(p, true) !== 0x02014b50) break;
          const method = dv.getUint16(p + 10, true);
          const compSize = dv.getUint32(p + 20, true);
          const nameLen = dv.getUint16(p + 28, true);
          const extraLen = dv.getUint16(p + 30, true);
          const commentLen = dv.getUint16(p + 32, true);
          const localOff = dv.getUint32(p + 42, true);
          const name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen)).replace(/\\/g, '/');
          p += 46 + nameLen + extraLen + commentLen;
          if (!name || name.endsWith('/') || name.startsWith('__MACOSX/')) continue;
          const base = name.split('/').pop() || '';
          if (!/\.(html?|xhtml)$/i.test(base) || base.startsWith('.')) continue;
          zipEntries.push({ name, method, compSize, localOff });
        }
        if (!zipEntries.length) {
          importState.items = [];
          importState.preflightErrors = [];
          importState.preflightWarnings = [];
          ui.impInfo.style.display = 'none';
          setImportStatus(`No .htm or .html files found inside ${zipFile.name}.`, 'error');
          updateImportButtons();
          e.target.value = '';
          return;
        }
        const folderSet = new Set();
        const items = [];
        const preflightErrors = [];
        const preflightWarnings = [];
        const zipBaseName = zipFile.name.replace(/\.zip$/i, '');
        for (const ent of zipEntries) {
          const segs = ent.name.split('/').filter(Boolean);
          const fileName = segs.pop();
          const relFolderParts = segs.length ? segs : [zipBaseName];
          const relFolderKey = relFolderParts.join('/');
          let rawText = '';
          let readErr = '';
          try { rawText = await readZipEntryText(bytes, dv, ent); } catch (err) { readErr = (err && err.message) ? err.message : String(err); }
          let isEmptySource = false;
          if (readErr) {
            preflightErrors.push(`${fileName} — ZIP extract failed (${readErr})`);
          } else if (!rawText || !rawText.trim()) {
            isEmptySource = true;
            preflightWarnings.push(`${fileName} — Empty file (will be created as a blank article)`);
          } else if (!/id\s*=\s*["']custom-article-div["']/i.test(rawText)) {
            preflightErrors.push(`${fileName} — Missing expected eGain wrapper (#custom-article-div)`);
          }
          items.push({ relFolderParts, relFolderKey, fileName, file: null, rawText, isEmptySource });
          let acc = [];
          for (const seg of relFolderParts) {
            acc.push(seg);
            folderSet.add(acc.join('/'));
          }
        }
        finalizeImportPreflight(items, folderSet, preflightErrors, preflightWarnings, zipBaseName);
      } catch (err) {
        importState.items = [];
        importState.preflightErrors = [];
        importState.preflightWarnings = [];
        ui.impInfo.style.display = 'none';
        setImportStatus(`⚠️ Could not read ZIP: ${err.message || err}`, 'error');
        updateImportButtons();
      }
      e.target.value = '';
    });
  }
  const impPickRow = panel.querySelector('#egs-imp-pick-row');
  const impMedRow = panel.querySelector('#egs-imp-med-row');
  ui.impMedPick.addEventListener('click', () => ui.impMedDir.click());
  ui.impMedClear.addEventListener('click', () => {
    importState.mediaRootName = '';
    importState.mediaItems = [];
    importState.mediaFolderOrder = [];
    ui.impMedInfo.style.display = 'none';
    ui.impMedClear.style.display = 'none';
    if (impMedRow) impMedRow.style.display = 'flex';
    refreshImportReadinessBadge();
  });
  ui.impMedDir.addEventListener('change', (e) => {
    const junk = new Set(['.ds_store', 'thumbs.db', 'desktop.ini']);
    const files = Array.from(e.target.files || []).filter((f) => f.name && !f.name.startsWith('.') && !junk.has(f.name.toLowerCase()));
    if (!files.length) {
      importState.mediaItems = [];
      ui.impMedInfo.style.display = 'none';
      ui.impMedClear.style.display = 'none';
      e.target.value = '';
      return;
    }
    const folderSet = new Set();
    const items = [];
    let totalBytes = 0;
    for (const f of files) {
      const rel = (f.webkitRelativePath || f.name).replace(/\\/g, '/');
      const segs = rel.split('/').filter(Boolean);
      const fileName = segs.pop();
      const relFolderParts = segs;
      const relFolderKey = relFolderParts.join('/');
      totalBytes += f.size || 0;
      items.push({ relFolderParts, relFolderKey, fileName, file: f });
      let acc = [];
      for (const p of relFolderParts) {
        acc.push(p);
        folderSet.add(acc.join('/'));
      }
    }
    items.sort((a, b) => `${a.relFolderKey}/${a.fileName}`.localeCompare(`${b.relFolderKey}/${b.fileName}`, undefined, { numeric: true }));
    importState.mediaRootName = items[0].relFolderParts[0] || 'Media';
    importState.mediaItems = items;
    importState.mediaFolderOrder = Array.from(folderSet).sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b, undefined, { numeric: true }));
    const mb = (totalBytes / (1024 * 1024)).toFixed(1);
    ui.impMedInfo.style.display = 'block';
    ui.impMedInfo.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;"><div style="min-width:0;"><div style="font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">☁️ ${escapeHtml(importState.mediaRootName)}</div><div style="opacity:0.9;">${importState.mediaFolderOrder.length} folder(s) · ${items.length} file(s) · ${mb} MB</div></div><button id="egs-imp-med-chip-x" class="egs-chip-btn" title="Remove local media folder">×</button></div>`;
    const medChipX = ui.impMedInfo.querySelector('#egs-imp-med-chip-x');
    if (medChipX) medChipX.addEventListener('click', () => ui.impMedClear.click());
    if (impMedRow) impMedRow.style.display = 'none';
    ui.impMedClear.style.display = 'none';
    if (ui.impAutoMedia) ui.impAutoMedia.checked = true;
    if (ui.impAutoMediaLbl) {
      ui.impAutoMediaLbl.innerHTML = `Auto-link media (<b style="color:#0369a1;">${escapeHtml(importState.mediaRootName)}</b> · upload &amp; link)`;
    }
    refreshImportReadinessBadge();
    e.target.value = '';
  });
  ui.impContinue.addEventListener('click', () => {
    if (importState.continueResolver) importState.continueResolver();
  });
  ui.impDir.addEventListener('change', async (e) => {
    const files = Array.from(e.target.files || []).filter((f) => /\.(html?|xhtml)$/i.test(f.name) && !f.name.startsWith('.'));
    if (!files.length) {
      importState.items = [];
      importState.preflightErrors = [];
      importState.preflightWarnings = [];
      ui.impInfo.style.display = 'none';
      setImportStatus('No .htm or .html files found in the selected folder.', 'error');
      updateImportButtons();
      e.target.value = '';
      return;
    }
    setImportStatus(`Preflighting ${files.length} .htm/.html file(s)...`, 'info');
    const folderSet = new Set();
    const items = [];
    const preflightErrors = [];
    const preflightWarnings = [];
    for (const f of files) {
      const rel = (f.webkitRelativePath || f.name).replace(/\\/g, '/');
      const segs = rel.split('/').filter(Boolean);
      const fileName = segs.pop();
      const relFolderParts = segs;
      const relFolderKey = relFolderParts.join('/');
      if (rel.length >= 150) {
        preflightWarnings.push(`Long path (${rel.length} rel chars — watch Windows 260-char MAX_PATH): ${fileName}`);
      }
      let rawText = '';
      let readErr = '';
      try {
        rawText = await f.text();
      } catch (err) {
        readErr = (err && err.message) ? err.message : String(err || 'File read failed');
      }
      let isEmptySource = false;
      if (readErr) {
        preflightErrors.push(`${fileName} — Read failed (${readErr}). If on Windows, move folder to a shorter path like C:\\ePilotTest\\`);
      } else if (!rawText || !rawText.trim()) {
        if (f.size === 0) {
          isEmptySource = true;
          preflightWarnings.push(`${fileName} — Empty file (will be created as a blank article)`);
        } else {
          preflightErrors.push(`${fileName} — File is unreadable (0 readable chars of ${f.size} bytes). If on Windows, check 260-char MAX_PATH`);
        }
      } else {
        if (!/id\s*=\s*["']custom-article-div["']/i.test(rawText)) {
          preflightErrors.push(`${fileName} — Missing expected eGain wrapper (#custom-article-div)`);
        }
      }
      items.push({ relFolderParts, relFolderKey, fileName, file: f, rawText, isEmptySource });
      let acc = [];
      for (const p of relFolderParts) {
        acc.push(p);
        folderSet.add(acc.join('/'));
      }
    }
    finalizeImportPreflight(items, folderSet, preflightErrors, preflightWarnings);
    e.target.value = '';
  });
  ui.impStart.addEventListener('click', () => runImportFolder(importState.stoppedMidRun));
  ui.impExportLog.addEventListener('click', () => exportCsvLog(importState.logEntries, 'ePilot_Import_Log'));
  ui.impReset.addEventListener('click', () => {
    importState.stoppedMidRun = false;
    importState.resumeIndex = 0;
    importState.doneKeys = new Set();
    importState.logEntries = [];
    importState.counts = { folders: 0, created: 0, skipped: 0, errors: 0 };
    updateImportStatsUI();
    ui.impLog.innerHTML = '<div style="color:#64748b;text-align:center;padding:10px;">Import log will appear here.</div>';
    setImportStatus('Progress cleared. Click Import to eGain to start fresh.', 'info');
    setTabProgress('import', 0);
    updateImportButtons();
  });
  ui.impPause.addEventListener('click', () => {
    setRunPaused(!state.paused);
    updateImportButtons();
    setImportStatus(state.paused ? 'Paused. Click Resume to continue.' : 'Resuming import...', 'info');
  });
  ui.impStop.addEventListener('click', () => {
    state.stopRequested = true;
    setRunPaused(false);
    if (importState.continueResolver) importState.continueResolver();
    setImportStatus('Stopping after current file...', 'info');
  });

  // ---------- Media Server Linking (v5.1 — 1-time Connect + Direct Folder Name) ----------
  const MEDIA_AUTH_STORAGE_KEY = 'epilot_media_auth_v1';
  const mediaState = {
    auth: null,
    map: null,
    scope: 'folder', // 'folder' | 'article'
    activeMode: 'media', // 'media' | 'articles'
    stoppedMidRun: false,
    startedAt: 0,
    folders: [],
    resumeIndex: 0,
    doneKeys: new Set(),
    logEntries: [],
    preChangeBackup: null,
    counts: { updated: 0, linked: 0, missing: 0, errors: 0 },
  };

  function getMediaTokenExpMs(token) {
    try {
      const parts = String(token || '').split('.');
      if (parts.length !== 3) return 0;
      const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      const pad = b64.length % 4 ? '='.repeat(4 - (b64.length % 4)) : '';
      const payload = JSON.parse(atob(b64 + pad));
      return typeof payload.exp === 'number' && payload.exp > 0 ? payload.exp * 1000 : 0;
    } catch (_) {
      return 0;
    }
  }

  function getMediaDeadlineMs(auth) {
    if (!auth || !auth.token) return 0;
    const expMs = getMediaTokenExpMs(auth.token);
    if (expMs > 0) return expMs - 60000;
    if (!auth.connectedAt) auth.connectedAt = Date.now();
    return auth.connectedAt + 3600000;
  }
  function hasValidMediaAuth() {
    if (!mediaState.auth || !mediaState.auth.token) return false;
    const deadlineMs = getMediaDeadlineMs(mediaState.auth);
    if (deadlineMs && Date.now() >= deadlineMs) {
      mediaState.auth = null;
      try { sessionStorage.removeItem(MEDIA_AUTH_STORAGE_KEY); } catch (_) {}
      return false;
    }
    return true;
  }

  try {
    const savedAuth = sessionStorage.getItem(MEDIA_AUTH_STORAGE_KEY);
    if (savedAuth) {
      const parsed = JSON.parse(savedAuth);
      if (parsed && parsed.token) {
        mediaState.auth = parsed;
        hasValidMediaAuth();
      }
    }
  } catch (_) {}

  function setMediaStatus(msg, tone = 'info') {
    ui.medStatus.textContent = msg;
    const toneStyles = {
      info: { bg: 'transparent', border: 'transparent', color: '#334155', pad: '0', fw: '500' },
      done: { bg: 'rgba(16,185,129,0.14)', border: 'rgba(52,211,153,0.34)', color: '#047857', pad: '7px 10px', fw: '600' },
      warn: { bg: 'rgba(245,158,11,0.14)', border: 'rgba(251,191,36,0.34)', color: '#b45309', pad: '7px 10px', fw: '600' },
      error: { bg: 'rgba(244,63,94,0.14)', border: 'rgba(251,113,133,0.34)', color: '#be123c', pad: '7px 10px', fw: '600' },
    };
    const st = toneStyles[tone] || toneStyles.info;
    ui.medStatus.style.background = st.bg;
    ui.medStatus.style.border = `1px solid ${st.border}`;
    ui.medStatus.style.borderRadius = '9px';
    ui.medStatus.style.padding = st.pad;
    ui.medStatus.style.color = st.color;
    ui.medStatus.style.fontWeight = st.fw;
  }

  function updateMediaStatsUI() {
    ui.mUpd.textContent = String(mediaState.counts.updated);
    ui.mLnk.textContent = String(mediaState.counts.linked);
    ui.mMiss.textContent = String(mediaState.counts.missing);
    ui.mErr.textContent = String(mediaState.counts.errors);
  }

  function addMediaLog(icon, text, color = '#334155') {
    const colorMap = { '#0369a1': '#0369a1', '#047857': '#047857', '#b91c1c': '#be123c', '#6b7280': '#475569', '#b45309': '#b45309' };
    const fg = colorMap[color] || color;
    mediaState.logEntries.push({ time: new Date().toLocaleTimeString(), icon, text });
    const row = document.createElement('div');
    row.style.cssText = `display:flex;gap:6px;align-items:flex-start;color:${fg};line-height:1.35;word-break:break-word;`;
    row.innerHTML = `<span style="display:inline-flex;margin-top:1px;flex-shrink:0;">${logIconHtml(icon)}</span><span>${escapeHtml(text)}</span>`;
    enhanceLogRowWithArticleJump(row, text);
    ui.medLog.appendChild(row);
    if (ui.medLog.__smartScrollAfterAppend) ui.medLog.__smartScrollAfterAppend(); else ui.medLog.scrollTop = ui.medLog.scrollHeight;
  }

  function updateMediaConnUI() {
    const connected = hasValidMediaAuth();
    const hasMap = Boolean(mediaState.map && mediaState.map.files && Object.keys(mediaState.map.files).length > 0);
    const hintEl = panel.querySelector('#egs-med-conn-hint');
    if (connected) {
      const deadlineMs = getMediaDeadlineMs(mediaState.auth);
      const remSec = deadlineMs ? Math.max(0, Math.floor((deadlineMs - Date.now()) / 1000)) : 0;
      const mm = String(Math.floor(remSec / 60)).padStart(2, '0');
      const ss = String(remSec % 60).padStart(2, '0');
      const low = remSec > 0 && remSec < 600;
      const pillStyle = low
        ? 'background:#fef3c7;color:#b45309;border:1px solid #fcd34d;'
        : 'background:#dcfce7;color:#047857;border:1px solid #86efac;';
      ui.medConnBadge.innerHTML = `<span style="display:inline-flex;align-items:center;gap:6px;">${SVG.okCircle}<span>Media Server Connected</span><span style="font-size:10px;font-weight:700;padding:1px 6px;border-radius:999px;font-variant-numeric:tabular-nums;${pillStyle}">${mm}:${ss}</span></span>`;
      ui.medConnBadge.title = `Session countdown: ${mm}:${ss} remaining (resets on tab close or 401/403)`;
      ui.medConnBadge.style.color = '#047857';
      ui.medConnActions.style.display = 'flex';
      if (hintEl) hintEl.style.display = 'none';
      if (ui.medPaste) ui.medPaste.style.display = 'none';
      if (ui.medPasteBox) ui.medPasteBox.style.display = 'none';
    } else if (hasMap) {
      ui.medConnBadge.innerHTML = `<span style="display:inline-flex;align-items:center;gap:6px;">${SVG.okCircle}<span>Media Map Loaded (session idle)</span></span>`;
      ui.medConnBadge.title = '';
      ui.medConnBadge.style.color = '#0369a1';
      ui.medConnActions.style.display = 'flex';
      if (hintEl) hintEl.style.display = 'none';
      if (ui.medPaste) ui.medPaste.style.display = 'inline-block';
    } else {
      ui.medConnBadge.textContent = 'Media Server: Not Connected (1-time setup)';
      ui.medConnBadge.style.color = '#b45309';
      ui.medConnActions.style.display = 'flex';
      if (hintEl) hintEl.style.display = 'block';
      if (ui.medPaste) ui.medPaste.style.display = 'inline-block';
    }
  }

  function updateMediaButtons() {
    const hasFolderName = Boolean(ui.medFolder && cleanText(ui.medFolder.value));
    const hasMap = Boolean(mediaState.map && mediaState.map.files && Object.keys(mediaState.map.files).length > 0);
    const canStart = hasFolderName || hasMap;
    const canResumeMedia = mediaState.stoppedMidRun && mediaState.activeMode === 'media' && mediaState.resumeIndex < mediaState.folders.length;
    const canResumeArts = mediaState.stoppedMidRun && mediaState.activeMode === 'articles' && mediaState.resumeIndex < mediaState.folders.length;
    const runningMedia = state.running && activeRunTab === 'media' && mediaState.activeMode === 'media';
    const runningArts = state.running && activeRunTab === 'media' && mediaState.activeMode === 'articles';
    ui.medStart.disabled = state.running || !canStart;
    ui.medStart.style.opacity = runningMedia ? '0.94' : ((state.running || !canStart) ? '0.45' : '1');
    ui.medStart.style.boxShadow = runningMedia ? '0 0 0 2.5px rgba(37,99,235,0.35)' : '';
    ui.medStart.innerHTML = runningMedia
      ? `${state.paused ? SVG.apply : SVG.spinWhite}<span>${state.paused ? 'Paused' : 'Linking Media...'}</span>`
      : (canResumeMedia
        ? `${SVG.play}<span>Resume (${mediaState.resumeIndex}/${mediaState.folders.length})</span>`
        : `${SVG.apply}<span>Link Media</span>`);
    if (ui.medLinkArticles) {
      ui.medLinkArticles.disabled = state.running;
      ui.medLinkArticles.style.opacity = runningArts ? '0.94' : (state.running ? '0.45' : '1');
      ui.medLinkArticles.style.boxShadow = runningArts ? '0 0 0 2.5px rgba(3,105,161,0.35)' : '';
      ui.medLinkArticles.innerHTML = runningArts
        ? `${state.paused ? SVG.apply : SVG.spinWhite}<span>${state.paused ? 'Paused' : 'Linking...'}</span>`
        : (canResumeArts
          ? `${SVG.play}<span>Resume (${mediaState.resumeIndex}/${mediaState.folders.length})</span>`
          : `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg><span>Link Articles</span>`);
    }
    if (ui.medLinkAll) {
      ui.medLinkAll.disabled = state.running;
      ui.medLinkAll.style.opacity = state.running ? '0.45' : '1';
    }
    if (ui.medScopeFolder) {
      ui.medScopeFolder.disabled = state.running;
      ui.medScopeFolder.classList.toggle('is-on', mediaState.scope !== 'article');
    }
    if (ui.medScopeArticle) {
      ui.medScopeArticle.disabled = state.running;
      ui.medScopeArticle.classList.toggle('is-on', mediaState.scope === 'article');
    }
    ui.medReset.style.display = (!state.running && (canResumeMedia || canResumeArts)) ? 'inline-flex' : 'none';
    ui.medPause.disabled = !state.running;
    ui.medPause.style.opacity = state.running ? '1' : '0.45';
    ui.medPause.textContent = state.paused ? 'Resume' : 'Pause';
    ui.medStop.disabled = !state.running;
    ui.medStop.style.opacity = state.running ? '1' : '0.45';
    ui.medExportLog.style.display = (!state.running && mediaState.logEntries.length > 0) ? 'inline-flex' : 'none';
    if (ui.medExportBackup) {
      const hasBak = Boolean(mediaState.preChangeBackup && mediaState.preChangeBackup.articles && mediaState.preChangeBackup.articles.length > 0);
      ui.medExportBackup.style.display = (!state.running && hasBak) ? 'inline-flex' : 'none';
    }
    updateMediaConnUI();
  }

  function indexMediaMap(parsed) {
    const normIndex = {};
    for (const [k, v] of Object.entries(parsed.files || {})) {
      const lk = k.toLowerCase();
      normIndex[lk] = v;
      const alt = lk.replace(/[\s%20]+/g, '_');
      if (!normIndex[alt]) normIndex[alt] = v;
      const alt2 = lk.replace(/_/g, ' ');
      if (!normIndex[alt2]) normIndex[alt2] = v;
    }
    parsed._normIndex = normIndex;
    mediaState.map = parsed;
    const s = parsed.stats || {};
    const total = Object.keys(parsed.files || {}).length;
    ui.medInfo.style.display = 'block';
    ui.medInfo.innerHTML = `<div style="display:flex;align-items:flex-start;gap:6px;"><span style="display:inline-flex;margin-top:1px;flex-shrink:0;">${SVG.okCircle}</span><div style="min-width:0;"><div style="font-weight:700;">Media Server: ${escapeHtml(parsed.folderName || 'Loaded')}</div>` +
      `<div style="font-size:11px;margin-top:2px;opacity:0.92;">${total} file(s) ready — ${s.images || 0} images · ${s.pdfs || 0} PDFs · ${s.dwgs || 0} DWGs${s.other ? ` · ${s.other} other` : ''}</div></div></div>`;
    if (ui.impAutoMediaLbl) {
      ui.impAutoMediaLbl.innerHTML = `Auto-link media (<b style="color:#047857;">${escapeHtml(parsed.folderName || 'Loaded')}</b> · ${total} files)`;
    }
  }

  function loadMediaKeyOrMapFromText(rawText) {
    const txt = String(rawText || '').trim();
    if (!txt) {
      setMediaStatus('Clipboard is empty. Click Open Media Server → click ePilot there → come back & click Connect.', 'warn');
      return false;
    }
    let parsed;
    try {
      parsed = JSON.parse(txt);
    } catch (_) {
      setMediaStatus('Clipboard does not contain a valid ePilot Media Server Key.', 'error');
      return false;
    }
    if (parsed && parsed.__epilotMediaAuth && parsed.token) {
      const tid = parsed.tenantId || detectTenantId() || '';
      if (tid) { try { localStorage.setItem(TENANT_STORAGE_KEY, tid); } catch (_) {} }
      mediaState.auth = {
        token: parsed.token,
        tenantId: tid,
        deptId: parsed.deptId || '999',
        serviceHost: (parsed.serviceHost || 'https://napsapps.egain.services').replace(/\/+$/, ''),
      };
      try { sessionStorage.setItem(MEDIA_AUTH_STORAGE_KEY, JSON.stringify(mediaState.auth)); } catch (_) {}
      ui.medPasteBox.style.display = 'none';
      setMediaStatus('Type the Media Server folder name above and click Link Media to eGain.', 'info');
      updateMediaButtons();
      if (ui.medFolder) ui.medFolder.focus();
      return true;
    }
    if (parsed && parsed.__epilotMediaMap && parsed.files && typeof parsed.files === 'object') {
      indexMediaMap(parsed);
      if (parsed.folderName && ui.medFolder) ui.medFolder.value = parsed.folderName;
      mediaState.stoppedMidRun = false;
      mediaState.resumeIndex = 0;
      mediaState.doneKeys = new Set();
      ui.medPasteBox.style.display = 'none';
      setMediaStatus(`Media Map "${parsed.folderName}" loaded! Click Link Media to eGain.`, 'done');
      updateMediaButtons();
      return true;
    }
    setMediaStatus('That clipboard content is not an ePilot Media Server Key. Click ePilot on the Media Server tab first.', 'error');
    return false;
  }

  async function fetchMediaMapDirectly(folderQuery, specificFolder = null) {
    const auth = mediaState.auth;
    if (!auth || !auth.token) throw new Error('Media Server not connected. Click Connect first.');
    const apiGet = async (url) => {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 15000);
      let resp;
      try {
        resp = await fetch(url, { headers: { Authorization: `Bearer ${auth.token}`, Accept: 'application/json' }, signal: ctrl.signal });
      } finally {
        clearTimeout(t);
      }
      if (resp.status === 401 || resp.status === 403) {
        mediaState.auth = null;
        try { sessionStorage.removeItem(MEDIA_AUTH_STORAGE_KEY); } catch (_) {}
        updateMediaButtons();
        throw new Error('Media Server session expired — click Open Media Server → ePilot → Connect to refresh.');
      }
      if (!resp.ok) throw new Error(`Media Server API ${resp.status}: ${resp.statusText}`);
      return await resp.json();
    };

    let rootFolder = specificFolder;
    if (!rootFolder) {
      setMediaStatus(`Searching Media Server for "${folderQuery}"...`, 'info');
      const searchUrl = `${auth.serviceHost}/media-server/v1/assets/search?q=${encodeURIComponent(folderQuery)}&departmentId=${encodeURIComponent(auth.deptId)}&type=folder`;
      const data = await apiGet(searchUrl);
      const matches = Array.isArray(data) ? data : (data.assets || data.items || data.data || []);
      if (!matches.length) throw new Error(`No Media Server folder found matching "${folderQuery}".`);
      rootFolder = matches.find((m) => cleanText(m.name).toLowerCase() === folderQuery.toLowerCase()) || (matches.length === 1 ? matches[0] : null);
      if (!rootFolder) {
        ui.medChoices.innerHTML = `<div style="font-size:10.5px;color:#475569;font-weight:600;">Multiple folders matched — pick one:</div>`;
        for (const m of matches.slice(0, 12)) {
          const btn = document.createElement('button');
          btn.className = 'egs-btn egs-btn-soft';
          btn.style.cssText = 'justify-content:flex-start;padding:5px 8px;font-size:11px;';
          btn.textContent = `📁 ${m.name}`;
          btn.addEventListener('click', () => {
            ui.medFolder.value = m.name;
            ui.medChoices.style.display = 'none';
            runLinkMedia(false, m);
          });
          ui.medChoices.appendChild(btn);
        }
        ui.medChoices.style.display = 'flex';
        return null;
      }
    }

    const listAll = async (folderId, type) => {
      const all = [];
      let lastKey = null;
      const seenKeys = new Set();
      for (let guard = 0; guard < 100; guard++) {
        if (state.stopRequested) break;
        let url = `${auth.serviceHost}/media-server/v1/assets?departmentId=${encodeURIComponent(auth.deptId)}&type=${type}&assetId=${encodeURIComponent(folderId)}`;
        if (lastKey) url += `&lastEvaluatedKey=${encodeURIComponent(typeof lastKey === 'string' ? lastKey : JSON.stringify(lastKey))}`;
        const data = await apiGet(url);
        const batch = Array.isArray(data) ? data : (data.assets || data.items || data.data || []);
        all.push(...batch);
        const nextKey = data && (data.lastEvaluatedKey || data.LastEvaluatedKey || null);
        const nextKeyStr = nextKey ? (typeof nextKey === 'string' ? nextKey : JSON.stringify(nextKey)) : '';
        if (!nextKeyStr || !batch.length || seenKeys.has(nextKeyStr)) break;
        seenKeys.add(nextKeyStr);
        lastKey = nextKey;
      }
      return all;
    };

    const inferKind = (name, mime) => {
      const n = String(name || '').toLowerCase();
      const m = String(mime || '').toLowerCase();
      if (m.startsWith('image/') || /\.(png|jpe?g|gif|svg|webp|bmp|ico|tif|tiff)$/i.test(n)) return 'image';
      if (m.includes('pdf') || /\.pdf$/i.test(n)) return 'pdf';
      if (/\.(dwg|dxf|vsd|vsdx)$/i.test(n)) return 'dwg';
      return 'file';
    };
    const inferMime = (name) => {
      const n = String(name || '').toLowerCase();
      if (n.endsWith('.pdf')) return 'application/pdf';
      if (n.endsWith('.dwg')) return 'application/acad';
      if (n.endsWith('.dxf')) return 'application/dxf';
      if (n.endsWith('.png')) return 'image/png';
      if (n.endsWith('.jpg') || n.endsWith('.jpeg')) return 'image/jpeg';
      return 'application/octet-stream';
    };

    const filesMap = {};
    const stats = { images: 0, pdfs: 0, dwgs: 0, other: 0, folders: 0 };
    const queue = [{ id: rootFolder.assetId, subPath: '' }];
    const visited = new Set();

    while (queue.length) {
      const cur = queue.shift();
      if (visited.has(cur.id)) continue;
      visited.add(cur.id);
      stats.folders++;
      setMediaStatus(`Fetching Media Server: ${rootFolder.name}${cur.subPath ? '/' + cur.subPath : ''} (${Object.keys(filesMap).length} files)...`, 'info');
      const [subFolders, files] = await Promise.all([
        listAll(cur.id, 'folder'),
        listAll(cur.id, 'file'),
      ]);
      for (const sf of subFolders) {
        if (sf && sf.assetId) queue.push({ id: sf.assetId, subPath: cur.subPath ? `${cur.subPath}/${sf.name}` : sf.name });
      }
      for (const f of files) {
        if (!f || !f.name) continue;
        const kind = inferKind(f.name, f.mimeType);
        if (kind === 'image') stats.images++;
        else if (kind === 'pdf') stats.pdfs++;
        else if (kind === 'dwg') stats.dwgs++;
        else stats.other++;
        const url = (kind === 'image' && f.location)
          ? `${auth.serviceHost}/media-server/public/inline/${auth.tenantId}/${f.location}`
          : `${auth.serviceHost}/media-server/v1/asset/${f.assetId}?mimeType=${encodeURIComponent(f.mimeType || inferMime(f.name))}&type=file&display=link`;
        filesMap[f.name.trim().toLowerCase()] = { name: f.name.trim(), url, kind, mimeType: f.mimeType || '', subfolder: cur.subPath };
      }
    }

    const payload = {
      __epilotMediaMap: true,
      version: VERSION,
      folderName: rootFolder.name,
      folderId: rootFolder.assetId,
      tenantId: auth.tenantId,
      serviceHost: auth.serviceHost,
      fetchedAt: new Date().toISOString(),
      stats,
      files: filesMap,
    };
    indexMediaMap(payload);
    return payload;
  }

  function extractMediaBasename(rawUrl) {
    if (!rawUrl) return '';
    let s = String(rawUrl).trim();
    if (!s || /^(data:|mailto:|javascript:|tel:|#)/i.test(s)) return '';
    s = s.split('#')[0].split('?')[0];
    try { s = decodeURIComponent(s); } catch (_) {}
    const parts = s.replace(/\\/g, '/').split('/').filter(Boolean);
    return parts.length ? parts[parts.length - 1] : '';
  }

  function lookupMediaFile(mediaMap, rawUrl) {
    const base = extractMediaBasename(rawUrl);
    if (!base || !mediaMap) return null;
    const lk = base.toLowerCase();
    const idx = mediaMap._normIndex || mediaMap.files || {};
    return idx[lk] || idx[lk.replace(/\s+/g, '_')] || idx[lk.replace(/_/g, ' ')] || null;
  }

  function rewriteHtmlWithMediaMap(html, mediaMap, opts = {}) {
    const { linkImgs = true, linkFiles = true, skipLinked = true } = opts;
    if (!html || !mediaMap) return { html, changed: false, linkedCount: 0, classesAdded: 0, missingFiles: [] };

    const container = document.createElement('div');
    container.innerHTML = html;
    let linkedCount = 0;
    let classesAdded = 0;
    const missingFiles = [];

    if (linkImgs) {
      const imgs = Array.from(container.querySelectorAll('img'));
      for (const img of imgs) {
        const rawSrc = img.getAttribute('src') || img.getAttribute('data-cke-saved-src') || '';
        if (!rawSrc || /^data:/i.test(rawSrc)) continue;
        const alreadyMedia = /egain\.services\/media-server\//i.test(rawSrc);
        if (alreadyMedia && skipLinked) continue;
        const hit = lookupMediaFile(mediaMap, rawSrc);
        if (hit && hit.url) {
          if (img.getAttribute('src') !== hit.url || img.getAttribute('data-cke-saved-src') !== hit.url) {
            img.setAttribute('src', hit.url);
            img.setAttribute('data-cke-saved-src', hit.url);
            linkedCount++;
          }
        } else if (!alreadyMedia && !/^https?:\/\//i.test(rawSrc)) {
          const base = extractMediaBasename(rawSrc);
          if (base) missingFiles.push(base);
        }
      }
    }

    if (linkFiles) {
      const links = Array.from(container.querySelectorAll('a[href]'));
      for (const a of links) {
        const rawHref = a.getAttribute('href') || a.getAttribute('data-cke-saved-href') || '';
        if (!rawHref || /^(#|mailto:|javascript:|tel:)/i.test(rawHref)) continue;
        const alreadyMedia = /egain\.services\/media-server\//i.test(rawHref);
        const isPdfUrl = /\.pdf(\?|#|$)/i.test(rawHref) || /mimeType=application(%2F|\/)pdf/i.test(rawHref);
        const isDwgUrl = /\.(dwg|dxf)(\?|#|$)/i.test(rawHref) || /\/dwg\//i.test(rawHref);
        const isMediaPath = isPdfUrl || isDwgUrl || /\/(media|pdf|dwg|graphic|schematic|misc)\//i.test(rawHref) || /\.(zip|docx?|xlsx?|xlsm|pptx?|mp4|png|jpe?g|gif|svg|webp)(\?|#|$)/i.test(rawHref);

        const hasExplicitFileClass = a.classList.contains('pdf') || a.classList.contains('dwg') || a.classList.contains('doc');
        if (alreadyMedia) {
          if (!hasExplicitFileClass && isPdfUrl) { a.classList.add('pdf'); classesAdded++; }
          else if (!hasExplicitFileClass && isDwgUrl) { a.classList.add('dwg'); classesAdded++; }
          if (skipLinked) continue;
        }
        if (!isMediaPath) continue;

        const hit = lookupMediaFile(mediaMap, rawHref);
        if (hit && hit.url) {
          if (a.getAttribute('href') !== hit.url || a.getAttribute('data-cke-saved-href') !== hit.url) {
            a.setAttribute('href', hit.url);
            a.setAttribute('data-cke-saved-href', hit.url);
            linkedCount++;
          }
          const hasClsNow = a.classList.contains('pdf') || a.classList.contains('dwg') || a.classList.contains('doc');
          if (!hasClsNow && (hit.kind === 'pdf' || isPdfUrl)) {
            a.classList.add('pdf');
            classesAdded++;
          } else if (!hasClsNow && (hit.kind === 'dwg' || isDwgUrl || (/dwg|schematic/i.test(hit.subfolder || '') && hit.kind !== 'pdf' && hit.kind !== 'image'))) {
            a.classList.add('dwg');
            classesAdded++;
          }
        } else if (!alreadyMedia && !/^https?:\/\//i.test(rawHref)) {
          const base = extractMediaBasename(rawHref);
          if (base) missingFiles.push(base);
        }
      }
    }

    return {
      html: container.innerHTML,
      changed: linkedCount > 0 || classesAdded > 0,
      linkedCount,
      classesAdded,
      missingFiles: Array.from(new Set(missingFiles)),
    };
  }

  function readOpenArticleBodyHtml() {
    const iframe = document.querySelector('iframe.cke_wysiwyg_frame');
    if (iframe && iframe.contentDocument && iframe.contentDocument.body) {
      return (iframe.contentDocument.body.innerHTML || '').trim();
    }
    const sourceArea = document.querySelector('textarea.cke_source');
    if (sourceArea) return (sourceArea.value || '').trim();
    return '';
  }

  let pendingAutoLinkAfterConnect = false;
  async function runLinkMedia(resumeMode = false, specificFolder = null) {
    if (state.running) return;
    const folderQuery = cleanText(ui.medFolder ? ui.medFolder.value : '');
    const hasMapForFolder = Boolean(mediaState.map && (!folderQuery || cleanText(mediaState.map.folderName).toLowerCase() === folderQuery.toLowerCase()));
    if (!hasMapForFolder && !hasValidMediaAuth()) {
      updateMediaConnUI();
      pendingAutoLinkAfterConnect = true;
      const msUrl = getMediaServerLandingUrl('#epilot-autoconnect');
      if (!msUrl) {
        setMediaStatus('Cancelled: Tenant ID is required to open Media Server.', 'warn');
        return;
      }
      setMediaStatus('Opening Media Server — click your ePilot bookmarklet once there and linking will start automatically!', 'warn');
      window.open(msUrl, '_blank');
      return;
    }
    const needFetch = Boolean(folderQuery && (!mediaState.map || cleanText(mediaState.map.folderName).toLowerCase() !== folderQuery.toLowerCase()));
    if (needFetch) {
      try {
        const fetched = await fetchMediaMapDirectly(folderQuery, specificFolder);
        if (!fetched) return; // User needs to pick from multiple matching folders
      } catch (err) {
        setMediaStatus(`⚠️ ${err.message || err}`, 'error');
        return;
      }
    }
    if (!mediaState.map || !mediaState.map.files) {
      setMediaStatus('Connect Media Server once, type the folder name, and click Link Media to eGain.', 'error');
      return;
    }
    const isSingleArticle = !resumeMode && mediaState.scope === 'article';
    const canResume = !isSingleArticle && resumeMode && mediaState.stoppedMidRun && mediaState.activeMode === 'media' && mediaState.folders.length > 0 && mediaState.resumeIndex < mediaState.folders.length;
    const rootTr = getSelectedFolderRow();
    const openArtId = parseArticleIdFromUrl();
    if (isSingleArticle && !openArtId && !readOpenArticleBodyHtml()) {
      flashQuickToast('Open an article in eGain first (or switch Scope to Folder).', 'warn', 3400);
      return;
    }
    if (!isSingleArticle && !canResume && !rootTr) {
      setMediaStatus('Select a folder in eGain first.', 'error');
      return;
    }

    const includeSub = true;
    const linkImgs = true;
    const linkFiles = true;
    const skipLinked = true;
    const postMode = ui.medMode.value;
    const rootPath = rootTr ? (computeFolderPath(rootTr) || getFolderInfo(rootTr).name) : (ui.selected ? cleanText(ui.selected.textContent) : '');

    const savedMediaPath = (mediaState.folders && mediaState.folders[0] && mediaState.folders[0].path) || '';
    if (postMode === 'publish' && (/\bZzz Archive\b/i.test(rootPath) || (canResume && /\bZzz Archive\b/i.test(savedMediaPath)))) {
      setMediaStatus('🛑 SAFETY STOP: Publishing inside Zzz Archive is permanently disabled. Switch to "Save & Check-In".', 'error');
      return;
    }

    if (!canResume) {
      mediaState.stoppedMidRun = false;
      mediaState.activeMode = 'media';
      mediaState.startedAt = Date.now();
      mediaState.folders = [];
      mediaState.resumeIndex = 0;
      mediaState.doneKeys = new Set();
      mediaState.logEntries = [];
      mediaState.counts = { updated: 0, linked: 0, missing: 0, errors: 0 };
      updateMediaStatsUI();
      setTabProgress('media', 0);
      ui.medLog.innerHTML = '';
      if (ui.medExportLog) ui.medExportLog.style.display = 'none';
      if (ui.medExportBackup) ui.medExportBackup.style.display = 'none';
      setMediaStatus(isSingleArticle ? `Linking Media (${mediaState.map.folderName}) on current article...` : `Preparing Media Linking (${mediaState.map.folderName})...`, 'info');
    } else {
      mediaState.stoppedMidRun = false;
      setMediaStatus(`Resuming Media Linking from folder ${mediaState.resumeIndex + 1}/${mediaState.folders.length}...`, 'info');
    }

    state.running = true;
    state.paused = false;
    state.stopRequested = false;
    activeRunTab = 'media';
    startRunTimer('media', canResume);
    renderTabRunIndicators();
    updateButtons();
    updateActionButtons();
    updateUploadButtons();
    updateImportButtons();
    updateMediaButtons();

    const c = mediaState.counts;

    try {
      if (isSingleArticle) {
        const curHtml = readOpenArticleBodyHtml();
        const label = openArtId || 'Current Article';
        const res = rewriteHtmlWithMediaMap(curHtml, mediaState.map, { linkImgs, linkFiles, skipLinked });
        if (res.missingFiles.length) c.missing += res.missingFiles.length;
        if (!res.changed) {
          if (res.missingFiles.length) {
            addMediaLog('⚠️', `Missing in Media Server (${res.missingFiles.join(', ')}): ${label}`, '#b45309');
            setMediaStatus(`⚠️ 0 linked · ${res.missingFiles.length} missing in Media Server.`, 'warn');
          } else {
            addMediaLog('⏭️', `No unlinked media: ${label}`, '#6b7280');
            setMediaStatus(`✅ Done! No unlinked media found on current article.`, 'done');
          }
        } else {
          await ensureEditModeFor(postMode === 'publish' ? 'Publish' : 'Check-In');
          const editHtml = readOpenArticleBodyHtml() || curHtml;
          const editRes = rewriteHtmlWithMediaMap(editHtml, mediaState.map, { linkImgs, linkFiles, skipLinked });
          await setEditorBodyHtml(editRes.html);
          await performSave();
          let postOk = true;
          if (postMode === 'checkin') {
            let r = await performCheckIn();
            if (r === 'skipped') { await sleep(800); r = await performCheckIn(); }
            postOk = r === 'done';
          } else if (postMode === 'publish') {
            let r = await performPublish();
            if (r === 'skipped') { await sleep(800); r = await performPublish(); }
            postOk = r === 'done';
          }
          if (postOk) {
            c.updated++;
            c.linked += editRes.linkedCount;
            const clsTag = editRes.classesAdded ? ` +${editRes.classesAdded} class` : '';
            const missTag = editRes.missingFiles.length ? ` (missing: ${editRes.missingFiles.join(', ')})` : '';
            addMediaLog('✅', `Linked ${editRes.linkedCount}${clsTag}: ${label}${missTag}`, editRes.missingFiles.length ? '#b45309' : '#047857');
            setTabProgress('media', 100);
            const elapsed = formatDuration(getRunElapsedMs('media'));
            setMediaStatus(`${editRes.missingFiles.length ? '⚠️' : '✅'} Linked ${editRes.linkedCount} media file(s) in ${elapsed}!${missTag}`, editRes.missingFiles.length ? 'warn' : 'done');
          } else {
            c.errors++;
            addMediaLog('⚠️', `Saved links, but ${postMode} failed: ${label}`, '#b91c1c');
            setMediaStatus(`⚠️ Saved links, but ${postMode} failed on ${label}.`, 'error');
          }
        }
        updateMediaStatsUI();
        return;
      }
      const folders = canResume
        ? mediaState.folders
        : (includeSub
            ? await expandSubtree(rootTr)
            : [{
                name: getFolderInfo(rootTr).name,
                level: getFolderInfo(rootTr).level,
                relativeDepth: 0,
                path: rootPath,
                folderId: getFolderInfo(rootTr).folderId || parseFolderIdFromUrl(),
                isLeaf: getFolderInfo(rootTr).expandState === 'Leaf',
                articleCount: 0,
                status: 'pending',
                currentArticle: '',
              }]);
      mediaState.folders = folders;
      state.folders = folders;
      state.stats.foldersTotal = folders.length;
      if (!canResume) state.stats.foldersDone = 0;
      renderLiveTree(true);

      const medApiReady = await probeEgainApi(folders[0] && folders[0].folderId, rootTr);

      for (let fIdx = canResume ? mediaState.resumeIndex : 0; fIdx < folders.length; fIdx++) {
        if (state.stopRequested) { mediaState.resumeIndex = fIdx; break; }
        await waitWhilePaused();
        if (state.stopRequested) { mediaState.resumeIndex = fIdx; break; }
        const folder = folders[fIdx];
        folder.status = 'scanning';
        folder.currentArticle = '';
        renderLiveTree(true);
        setTabProgress('media', Math.round((fIdx / Math.max(1, folders.length)) * 100));
        setMediaStatus(`Folder ${fIdx + 1}/${folders.length}: ${folder.name}`, 'info');

        // REST API pre-filter: check live article HTML via API in ~150ms and skip already-linked articles without UI clicks!
        if (medApiReady && folder.folderId) {
          try {
            const apiArts = await apiListArticlesInFolder(folder.folderId);
            folder.articleTotal = apiArts.length;
            folder.treeArticles = apiArts.map((a) => {
              const v0 = a.versions && Array.isArray(a.versions.version) ? a.versions.version[0] : {};
              const altId = extractAltIdFromApiArticle(a);
              const title = cleanText((v0 && v0.name) || a.name || altId || 'Untitled');
              return { key: altId || title, title, status: 'pending' };
            });
            let needsUiCount = 0;
            for (const a of apiArts) {
              if (state.stopRequested) break;
              const v0 = a.versions && Array.isArray(a.versions.version) ? a.versions.version[0] : {};
              const numericId = String(a.id || '');
              const altId = extractAltIdFromApiArticle(a);
              const title = cleanText((v0 && v0.name) || a.name || altId || 'Untitled');
              const artKey = altId || `${folder.folderId}::${title}`;
              const label = altId ? `${altId} — ${title}` : title;
              if (mediaState.doneKeys.has(artKey)) continue;
              const detailData = await egainApiGet(`/system/ws/v20/internal/kb/article/${encodeURIComponent(numericId || altId)}/latest?$attribute=all&$lang=en-us&expandMacros=no`);
              const dArt = Array.isArray(detailData.article) ? detailData.article[0] : (detailData.article || {});
              const dVer = dArt && dArt.versions && Array.isArray(dArt.versions.version) ? dArt.versions.version[0] : {};
              const liveHtml = String((dVer && dVer.content) || '').trim();
              const res = rewriteHtmlWithMediaMap(liveHtml, mediaState.map, { linkImgs, linkFiles, skipLinked });
              if (!res.changed) {
                if (res.missingFiles.length) c.missing += res.missingFiles.length;
                mediaState.doneKeys.add(artKey);
                folder.articleCount++;
                setTreeArticleStatus(folder, altId || title, title, res.missingFiles.length ? 'error' : 'skipped');
                if (res.missingFiles.length) {
                  addMediaLog('⚠️', `Missing in Media Server (${res.missingFiles.join(', ')}): ${label}`, '#b45309');
                } else {
                  addMediaLog('⏭️', `No unlinked media (API): ${label}`, '#6b7280');
                }
              } else {
                needsUiCount++;
              }
            }
            updateMediaStatsUI();
            if (!state.stopRequested && needsUiCount === 0) {
              folder.status = 'done';
              folder.currentArticle = '';
              state.stats.foldersDone = fIdx + 1;
              mediaState.resumeIndex = fIdx + 1;
              renderLiveTree(false);
              continue;
            }
          } catch (_) {}
        }

        await selectFolderAndWait(folder);
        if (isArticleListEmpty()) {
          folder.status = 'done';
          folder.currentArticle = '';
          state.stats.foldersDone = fIdx + 1;
          mediaState.resumeIndex = fIdx + 1;
          renderLiveTree(false);
          continue;
        }

        let pageNum = 1, totalPages = 1;
        do {
          if (state.stopRequested) break;
          await waitWhilePaused();
          if (state.stopRequested) break;
          const pag = getPaginationInfo();
          pageNum = pag.current;
          totalPages = pag.total;

          const pageTargets = getArticleRows()
            .map((tr) => parseArticleRowMetadata(tr))
            .filter((m) => m.title || m.articleId);
          folder.articleTotal = pageNum === 1 ? pageTargets.length : (folder.articleTotal || 0) + pageTargets.length;
          if (!folder.treeArticles) folder.treeArticles = [];
          for (const pt of pageTargets) {
            const k = pt.articleId || pt.title;
            if (!folder.treeArticles.some((x) => x.key === k)) folder.treeArticles.push({ key: k, title: pt.title || pt.articleId, status: 'pending' });
          }
          renderLiveTree(false);

          for (let rIdx = 0; rIdx < pageTargets.length; rIdx++) {
            if (state.stopRequested) break;
            await waitWhilePaused();
            if (state.stopRequested) break;
            const target = pageTargets[rIdx];
            const artKey = target.articleId || `${folder.folderId}::${target.title}`;
            const treeK = target.articleId || target.title;
            if (mediaState.doneKeys.has(artKey)) continue;

            const findTargetRow = () => getArticleRows().find((tr) => {
              const m = parseArticleRowMetadata(tr);
              return (target.articleId && m.articleId === target.articleId) || m.title === target.title;
            });
            const scrollSweepForRow = async () => {
              const listWrap = document.querySelector('div.article_list_css');
              if (!listWrap) return null;
              for (const pos of [0, Math.floor(listWrap.scrollHeight / 2), listWrap.scrollHeight, 0]) {
                listWrap.scrollTop = pos;
                await sleep(160);
                const hit = findTargetRow();
                if (hit) return hit;
              }
              return null;
            };
            let liveTr = await waitFor(() => {
              if (typeof tryClickModifiedFormYesNow === 'function') tryClickModifiedFormYesNow();
              return findTargetRow();
            }, 2500, 80);
            if (!liveTr) liveTr = await scrollSweepForRow();
            if (!liveTr) {
              try {
                await selectFolderAndWait(folder, true);
                if (pageNum > 1) {
                  const pInfo = getPaginationInfo();
                  if (pInfo.current !== pageNum && pInfo.nextBtn) {
                    for (let p = pInfo.current; p < pageNum; p++) {
                      const np = getPaginationInfo();
                      if (!np.nextBtn) break;
                      np.nextBtn.click();
                      await waitFor(() => getPaginationInfo().current === p + 1, 6000, 80);
                      await sleep(300);
                    }
                  }
                }
              } catch (_) {}
              liveTr = (await waitFor(findTargetRow, 3000, 80)) || (await scrollSweepForRow());
            }
            if (!liveTr) {
              c.errors++;
              setTreeArticleStatus(folder, treeK, target.title || target.articleId, 'error');
              addMediaLog('⚠️', `Row not found: ${target.articleId || target.title}`, '#b91c1c');
              renderLiveTree(false);
              continue;
            }
            const rowMeta = parseArticleRowMetadata(liveTr);
            const label = rowMeta.articleId ? `${rowMeta.articleId} — ${rowMeta.title}` : rowMeta.title;
            folder.currentArticle = `Linking: ${rowMeta.title}`;
            setTreeArticleStatus(folder, treeK, rowMeta.title, 'active');
            renderLiveTree(true);
            setMediaStatus(`Checking (${rIdx + 1}/${pageTargets.length}): ${rowMeta.title}`, 'info');

            try {
              const prevHtml = readOpenArticleBodyHtml();
              await openArticleForAction(rowMeta);
              await waitFor(() => {
                if (typeof tryClickModifiedFormYesNow === 'function') tryClickModifiedFormYesNow();
                const cur = readOpenArticleBodyHtml();
                return cur.length > 0 && cur !== prevHtml;
              }, 4000, 80);
              await sleep(250);

              const curHtml = readOpenArticleBodyHtml();
              const res = rewriteHtmlWithMediaMap(curHtml, mediaState.map, { linkImgs, linkFiles, skipLinked });
              if (res.missingFiles.length) c.missing += res.missingFiles.length;

              if (!res.changed) {
                mediaState.doneKeys.add(artKey);
                folder.articleCount++;
                setTreeArticleStatus(folder, treeK, rowMeta.title, res.missingFiles.length ? 'error' : 'skipped');
                if (res.missingFiles.length) {
                  addMediaLog('⚠️', `Missing in Media Server (${res.missingFiles.join(', ')}): ${label}`, '#b45309');
                } else {
                  addMediaLog('⏭️', `No unlinked media: ${label}`, '#6b7280');
                }
              } else {
                await ensureEditModeFor(postMode === 'publish' ? 'Publish' : 'Check-In');
                // Re-read in edit mode so we don't drop any editor-only wrappers, then rewrite cleanly
                const editHtml = readOpenArticleBodyHtml() || curHtml;
                const editRes = rewriteHtmlWithMediaMap(editHtml, mediaState.map, { linkImgs, linkFiles, skipLinked });
                await setEditorBodyHtml(editRes.html);
                await performSave();

                let postOk = true;
                if (postMode === 'checkin') {
                  let r = await performCheckIn();
                  if (r === 'skipped') { await sleep(800); r = await performCheckIn(); }
                  postOk = r === 'done';
                } else if (postMode === 'publish') {
                  let r = await performPublish();
                  if (r === 'skipped') { await sleep(800); r = await performPublish(); }
                  postOk = r === 'done';
                }

                if (postOk) {
                  c.updated++;
                  c.linked += editRes.linkedCount;
                  folder.articleCount++;
                  mediaState.doneKeys.add(artKey);
                  setTreeArticleStatus(folder, treeK, rowMeta.title, 'done');
                  const clsTag = editRes.classesAdded ? ` +${editRes.classesAdded} class` : '';
                  const missTag = editRes.missingFiles.length ? ` (missing: ${editRes.missingFiles.join(', ')})` : '';
                  addMediaLog('✅', `Linked ${editRes.linkedCount}${clsTag}: ${label}${missTag}`, editRes.missingFiles.length ? '#b45309' : '#047857');
                } else {
                  c.errors++;
                  setTreeArticleStatus(folder, treeK, rowMeta.title, 'error');
                  addMediaLog('⚠️', `Saved links, but ${postMode} failed: ${label}`, '#b91c1c');
                }
              }
            } catch (err) {
              c.errors++;
              setTreeArticleStatus(folder, treeK, rowMeta.title, 'error');
              addMediaLog('⚠️', `Error on ${label}: ${err.message || err}`, '#b91c1c');
            }
            renderLiveTree(false);
            updateMediaStatsUI();
            const frac = (fIdx + (rIdx + 1) / Math.max(1, pageTargets.length)) / Math.max(1, folders.length);
            setTabProgress('media', Math.min(99, Math.round(frac * 100)));
          }

          if (pageNum < totalPages && !state.stopRequested) {
            const nextPag = getPaginationInfo();
            if (nextPag.nextBtn) {
              const targetPage = pageNum + 1;
              nextPag.nextBtn.click();
              await waitFor(() => getPaginationInfo().current === targetPage, 8000);
              await sleep(500);
            } else break;
          }
        } while (pageNum < totalPages && !state.stopRequested);

        if (state.stopRequested) {
          folder.status = 'pending';
          folder.currentArticle = '';
          mediaState.resumeIndex = fIdx;
          renderLiveTree(false);
          break;
        }
        folder.status = 'done';
        folder.currentArticle = '';
        state.stats.foldersDone = fIdx + 1;
        mediaState.resumeIndex = fIdx + 1;
        renderLiveTree(false);
      }

      const elapsed = formatDuration(getRunElapsedMs('media'));
      if (state.stopRequested && mediaState.resumeIndex < mediaState.folders.length) {
        mediaState.stoppedMidRun = true;
        setMediaStatus(`⏸ Stopped at folder ${mediaState.resumeIndex}/${mediaState.folders.length} · Updated: ${c.updated} · Linked: ${c.linked} · Missing: ${c.missing} · Errors: ${c.errors}`, 'warn');
      } else {
        mediaState.stoppedMidRun = false;
        setTabProgress('media', 100);
        const hasIssues = c.errors > 0 || c.missing > 0;
        setMediaStatus(
          `${hasIssues ? '⚠️' : '✅'} Done in ${elapsed}! Articles: ${c.updated} · Linked: ${c.linked} · Missing: ${c.missing} · Errors: ${c.errors}`,
          hasIssues ? 'warn' : 'done'
        );
      }
    } catch (err) {
      setMediaStatus(`⚠️ Error: ${err.message || err}`, 'error');
    } finally {
      pauseRunTimer('media');
      state.running = false;
      state.paused = false;
      activeRunTab = '';
      renderTabRunIndicators();
      updateHeaderProgress();
      updateButtons();
      updateActionButtons();
      updateUploadButtons();
      updateImportButtons();
      updateMediaButtons();
    }
  }


  ui.medOpen.addEventListener('click', () => {
    const msUrl = getMediaServerLandingUrl();
    if (msUrl) window.open(msUrl, '_blank');
  });
  const handleAutoConnectSuccess = () => {
    if (pendingAutoPreviewUrl) {
      const targetUrl = pendingAutoPreviewUrl;
      const targetArtId = pendingAutoPreviewArtId;
      pendingAutoPreviewUrl = '';
      pendingAutoPreviewArtId = '';
      setTimeout(() => openProtectedMediaUrl(targetUrl, null, targetArtId), 250);
      return;
    }
    if (pendingAutoImportAfterConnect && !state.running && importState.items.length > 0) {
      pendingAutoImportAfterConnect = false;
      setTimeout(() => runImportFolder(false), 300);
      return;
    }
    if (pendingAutoLinkAfterConnect && !state.running && cleanText(ui.medFolder.value)) {
      pendingAutoLinkAfterConnect = false;
      setTimeout(() => runLinkMedia(false), 300);
    }
  };
  window.addEventListener('message', (e) => {
    if (!/apps\.egain\.services$/i.test(String(e.origin || ''))) return;
    if (e.data && e.data.__epilotMediaAuth && e.data.token) {
      if (loadMediaKeyOrMapFromText(JSON.stringify(e.data))) handleAutoConnectSuccess();
    }
  });
  window.addEventListener('focus', async () => {
    if (mediaState.auth && mediaState.auth.token) return;
    if (currentTab !== 'media' && !pendingAutoLinkAfterConnect && !pendingAutoImportAfterConnect && !pendingAutoPreviewUrl) return;
    try {
      const txt = await navigator.clipboard.readText();
      if (txt && txt.includes('__epilotMediaAuth') && loadMediaKeyOrMapFromText(txt)) {
        handleAutoConnectSuccess();
      }
    } catch (_) {}
  });
  ui.medPaste.addEventListener('click', async () => {
    try {
      const txt = await navigator.clipboard.readText();
      if (txt && loadMediaKeyOrMapFromText(txt)) return;
    } catch (_) {}
    ui.medPasteBox.style.display = 'flex';
    ui.medPasteTa.focus();
  });
  ui.medPasteApply.addEventListener('click', () => {
    loadMediaKeyOrMapFromText(ui.medPasteTa.value);
  });
  ui.medFolder.addEventListener('input', () => {
    ui.medChoices.style.display = 'none';
    updateMediaButtons();
  });
  ui.medFolder.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !ui.medStart.disabled) ui.medStart.click();
  });
  async function runLinkAllMediaAndArticles() {
    if (state.running) return;
    const isSingle = mediaState.scope === 'article';
    const rootTr = getSelectedFolderRow();
    const openArtId = parseArticleIdFromUrl();
    if (isSingle && !openArtId) {
      flashQuickToast('Open an article in eGain first (or switch Scope to Folder).', 'warn', 3400);
      return;
    }
    if (!isSingle && !rootTr) {
      setMediaStatus('Select a folder in eGain first.', 'error');
      return;
    }
    const hasMediaTarget = Boolean(
      (ui.medFolder && cleanText(ui.medFolder.value)) ||
      (mediaState.map && mediaState.map.files && Object.keys(mediaState.map.files).length > 0)
    );
    const scopeDesc = isSingle
      ? `Current Open Article (ID: ${openArtId})`
      : `${computeFolderPath(rootTr) || getFolderInfo(rootTr).name} (and all subfolders)`;
    if (!window.confirm(
      `ePilot: Link All (Media + Articles) in:\n\n${scopeDesc}\n\n` +
      (hasMediaTarget
        ? `1. Link Media using Media Server folder "${cleanText(ui.medFolder ? ui.medFolder.value : '') || (mediaState.map && mediaState.map.folderName) || ''}"\n2. Link Articles (by Article ID, Save & Check-In only)\n\n`
        : `1. No Media Server folder entered — skipping Link Media\n2. Link Articles (by Article ID, Save & Check-In only)\n\n`) +
      `Click OK to run both in one pass.`
    )) {
      return;
    }
    if (hasMediaTarget) {
      await runLinkMedia(false);
      if (state.stopRequested || state.running) return;
      await sleep(250);
    }
    if (!state.stopRequested && !state.running) {
      await runLinkArticlesBulkAction(false, true);
    }
  }

  ui.medStart.addEventListener('click', () => runLinkMedia(mediaState.stoppedMidRun && mediaState.activeMode === 'media'));
  if (ui.medLinkArticles) {
    ui.medLinkArticles.addEventListener('click', () => runLinkArticlesBulkAction(mediaState.stoppedMidRun && mediaState.activeMode === 'articles'));
  }
  if (ui.medLinkAll) {
    ui.medLinkAll.addEventListener('click', () => runLinkAllMediaAndArticles());
  }
  if (ui.medScopeFolder) {
    ui.medScopeFolder.addEventListener('click', () => {
      if (state.running) return;
      mediaState.scope = 'folder';
      updateMediaButtons();
    });
  }
  if (ui.medScopeArticle) {
    ui.medScopeArticle.addEventListener('click', () => {
      if (state.running) return;
      mediaState.scope = 'article';
      updateMediaButtons();
    });
  }
  if (ui.medExportBackup) {
    ui.medExportBackup.addEventListener('click', () => {
      if (mediaState.preChangeBackup && mediaState.preChangeBackup.articles && mediaState.preChangeBackup.articles.length) {
        downloadPreLinkBackup(mediaState.preChangeBackup, 'ePilot_Linker_PreLink_Backup');
      }
    });
  }
  updateMediaButtons();
  ui.medExportLog.addEventListener('click', () => exportCsvLog(mediaState.logEntries, 'ePilot_Linker_Log'));
  ui.medReset.addEventListener('click', () => {
    mediaState.stoppedMidRun = false;
    mediaState.resumeIndex = 0;
    mediaState.doneKeys = new Set();
    mediaState.logEntries = [];
    mediaState.counts = { updated: 0, linked: 0, missing: 0, errors: 0 };
    updateMediaStatsUI();
    ui.medLog.innerHTML = '<div style="color:#64748b;text-align:center;padding:10px;">Media linking log will appear here.</div>';
    setMediaStatus('Progress cleared. Click Link Media to eGain to start fresh.', 'info');
    setTabProgress('media', 0);
    updateMediaButtons();
  });
  ui.medPause.addEventListener('click', () => {
    setRunPaused(!state.paused);
    updateMediaButtons();
    setMediaStatus(state.paused ? 'Paused. Click Resume to continue.' : 'Resuming media linking...', 'info');
  });
  ui.medStop.addEventListener('click', () => {
    state.stopRequested = true;
    setRunPaused(false);
    setMediaStatus('Stopping after current article...', 'info');
  });

  // ---------- Review Tab (Peer Review All Subfolders & Articles -> Per-Article CSV ZIP) ----------
  const reviewState = {
    rootName: '',
    rootPath: '',
    folders: [],
    resumeIndex: 0,
    stoppedMidRun: false,
    doneKeys: new Set(),
    results: [],
    counts: { reviewed: 0, clean: 0, comments: 0, linkIssues: 0 },
    mediaCache: new Map(),
  };

  let revLogFilter = 'all';
  function applyReviewLogFilter() {
    if (ui.revCardIssues) ui.revCardIssues.classList.toggle('is-on', revLogFilter === 'comments');
    if (ui.revCardLinks) ui.revCardLinks.classList.toggle('is-on', revLogFilter === 'links');
    if (ui.revPillClean) ui.revPillClean.classList.toggle('is-on', revLogFilter === 'clean');
    if (!ui.revLog) return;
    const oldEmpty = ui.revLog.querySelector('[data-rv-empty="1"]');
    if (oldEmpty) oldEmpty.remove();
    const rows = Array.from(ui.revLog.querySelectorAll('[data-rv-kind]'));
    if (!rows.length) return;
    let shown = 0;
    for (const r of rows) {
      const k = r.getAttribute('data-rv-kind');
      const ok = revLogFilter === 'all'
        || (revLogFilter === 'clean' && k === 'clean')
        || (revLogFilter === 'links' && k === 'links')
        || (revLogFilter === 'comments' && (k === 'comments' || k === 'links'));
      r.style.display = ok ? 'flex' : 'none';
      if (ok) shown++;
    }
    if (shown === 0 && revLogFilter !== 'all') {
      const empty = document.createElement('div');
      empty.setAttribute('data-rv-empty', '1');
      empty.style.cssText = 'color:#64748b;text-align:center;padding:8px;font-size:11px;';
      const lbl = revLogFilter === 'links' ? 'link issues' : revLogFilter === 'clean' ? 'clean articles' : 'comments';
      empty.textContent = `No articles with ${lbl}. Click again to show all.`;
      ui.revLog.appendChild(empty);
    }
  }
  const toggleRevFilter = (mode) => {
    revLogFilter = revLogFilter === mode ? 'all' : mode;
    applyReviewLogFilter();
  };
  if (ui.revCardIssues) ui.revCardIssues.addEventListener('click', () => toggleRevFilter('comments'));
  if (ui.revCardLinks) ui.revCardLinks.addEventListener('click', () => toggleRevFilter('links'));
  if (ui.revPillClean) ui.revPillClean.addEventListener('click', () => toggleRevFilter('clean'));

  function addReviewLog(icon, text, color = '#334155') {
    if (ui.revLog.children.length === 1 && ui.revLog.firstElementChild.style.textAlign === 'center') ui.revLog.innerHTML = '';
    const row = document.createElement('div');
    const kind = icon === '🔗' ? 'links' : icon === '💬' ? 'comments' : icon === '✅' ? 'clean' : 'other';
    row.setAttribute('data-rv-kind', kind);
    row.style.cssText = `display:flex;gap:6px;align-items:flex-start;line-height:1.35;color:${color};word-break:break-word;`;
    row.innerHTML = `<span style="display:inline-flex;margin-top:1px;flex-shrink:0;">${logIconHtml(icon)}</span><span>${escapeHtml(text)}</span>`;
    enhanceLogRowWithArticleJump(row, text);
    ui.revLog.appendChild(row);
    if (revLogFilter !== 'all') applyReviewLogFilter();
    if (ui.revLog.__smartScrollAfterAppend) ui.revLog.__smartScrollAfterAppend(); else ui.revLog.scrollTop = ui.revLog.scrollHeight;
  }

  const mediaCheckInFlight = new Map();

  function testMediaImageUrl(url) {
    if (!url) return Promise.resolve({ ok: false, reason: 'Empty image src' });
    const cacheKey = 'img:' + url;
    if (reviewState.mediaCache.has(cacheKey)) return Promise.resolve(reviewState.mediaCache.get(cacheKey));
    if (mediaCheckInFlight.has(cacheKey)) return mediaCheckInFlight.get(cacheKey);
    const p = new Promise((resolve) => {
      const img = new Image();
      let settled = false;
      const done = (res) => {
        if (settled) return;
        settled = true;
        mediaCheckInFlight.delete(cacheKey);
        reviewState.mediaCache.set(cacheKey, res);
        resolve(res);
      };
      const timer = setTimeout(() => done({ ok: null, reason: 'Timed out loading image' }), 6000);
      img.onload = () => {
        clearTimeout(timer);
        done(img.naturalWidth > 0 ? { ok: true, w: img.naturalWidth, h: img.naturalHeight } : { ok: false, reason: 'Image loaded with 0 width' });
      };
      img.onerror = () => {
        clearTimeout(timer);
        done({ ok: false, reason: 'Image failed to load (404 / broken or inaccessible URL)' });
      };
      img.src = url;
    });
    mediaCheckInFlight.set(cacheKey, p);
    return p;
  }

  async function testMediaLinkUrl(url) {
    if (!url) return { ok: false, reason: 'Empty href' };
    const cacheKey = 'lnk:' + url;
    if (reviewState.mediaCache.has(cacheKey)) return reviewState.mediaCache.get(cacheKey);
    if (mediaCheckInFlight.has(cacheKey)) return mediaCheckInFlight.get(cacheKey);
    const run = (async () => {
      const isSameOrigin = url.startsWith(location.origin) || url.startsWith('/');
      const isMediaServer = /egain\.services\/media-server\//i.test(url);
      const headers = {};
      if (isMediaServer && mediaState && mediaState.auth && mediaState.auth.token) {
        headers.Authorization = `Bearer ${mediaState.auth.token}`;
      }
      const tryFetch = async (method) => {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 5500);
        try {
          return await fetch(url, {
            method,
            credentials: isSameOrigin ? 'include' : 'omit',
            headers,
            signal: ctrl.signal,
          });
        } finally {
          clearTimeout(timer);
        }
      };
      try {
        let resp = await tryFetch('HEAD');
        if (resp.status === 405 || resp.status === 501) {
          resp = await tryFetch('GET');
        }
        let res;
        if (resp.ok || (resp.status >= 200 && resp.status < 400)) {
          res = { ok: true, status: resp.status };
        } else if (resp.status === 404 || resp.status === 410) {
          res = { ok: false, status: resp.status, reason: `HTTP ${resp.status} Not Found` };
        } else {
          res = { ok: null, status: resp.status, reason: `HTTP ${resp.status}` };
        }
        reviewState.mediaCache.set(cacheKey, res);
        return res;
      } catch (err) {
        const res = { ok: null, reason: 'Cross-origin or auth-gated link (verify manually in authenticated session)' };
        reviewState.mediaCache.set(cacheKey, res);
        return res;
      } finally {
        mediaCheckInFlight.delete(cacheKey);
      }
    })();
    mediaCheckInFlight.set(cacheKey, run);
    return run;
  }

  async function reviewArticleForPeerCsv({ articleId, title, folderPath, bodyHtml, bodyText, testMedia }) {
    const findings = [];
    const pushFinding = (category, location, evidence, recommendation, isLinkIssue = false) => {
      findings.push({ category, location, evidence, recommendation, isLinkIssue });
    };

    const raw = String(bodyHtml || '').trim();
    const plain = cleanText(bodyText || '');
    if (!raw || (!plain && !/<img\b/i.test(raw))) {
      pushFinding('HTML', 'Entire article', 'Article body is empty or contains no visible content.', 'Populate the article with complete source-backed eGain HTML inside <div id="custom-article-div" title="fLoadTKOTheme">.');
      return { findings, reviewScope: testMedia ? 'Reviewed live HTML, prose, and linked media/articles' : 'Reviewed live HTML and prose' };
    }

    const doc = new DOMParser().parseFromString(`<!DOCTYPE html><html><body>${raw}</body></html>`, 'text/html');
    const body = doc.body;

    // 1. Root wrapper check (/develop-egain-content Sec 6)
    const rootDiv = body.querySelector('#custom-article-div');
    if (!rootDiv) {
      pushFinding('HTML', 'Root wrapper', 'Missing <div id="custom-article-div" title="fLoadTKOTheme"> wrapper.', 'Wrap the entire article fragment in a single <div id="custom-article-div" title="fLoadTKOTheme"> root container without changing media URLs.');
    } else if (rootDiv.getAttribute('title') !== 'fLoadTKOTheme') {
      pushFinding('HTML', 'Root wrapper', `custom-article-div has title="${rootDiv.getAttribute('title') || ''}" instead of "fLoadTKOTheme".`, 'Set title="fLoadTKOTheme" on #custom-article-div.');
    }

    // 2. Forbidden <h1> & standalone TKO shell / legacy #index
    const h1s = Array.from(body.querySelectorAll('h1'));
    if (h1s.length) {
      pushFinding('HTML', 'Headings', `${h1s.length} <h1> element(s) found. Example: ${cleanText(h1s[0].textContent).slice(0, 120)}`, 'Remove <h1> from eGain article body; eGain displays the article title automatically.');
    }
    if (/<!doctype|<html\b|<head\b|<body\b|<script\b|<link\b/i.test(raw)) {
      pushFinding('HTML', 'Document shell', 'Standalone XHTML shell, script, or stylesheet import tags detected inside fragment.', 'Remove <!DOCTYPE>, <html>, <head>, <body>, <script>, and <link> tags; keep only the paste-ready custom-article-div fragment.');
    }
    if (body.querySelector('#index')) {
      pushFinding('HTML', 'Legacy index container', 'Legacy <div id="index"> element remains in article.', 'Remove the legacy <div id="index"></div> element.');
    }

    // 3. Body paragraphs (<p> instead of <div>)
    const pEls = Array.from(body.querySelectorAll('p')).filter((el) => cleanText(el.textContent).length > 0 || el.querySelector('img,a'));
    if (pEls.length) {
      const sample = cleanText(pEls[0].textContent).slice(0, 180);
      pushFinding('HTML', 'Body paragraphs', `${pEls.length} <p> tag(s) found instead of <div>. Example: ${sample}`, 'Replace <p> with <div> — use <div> for paragraph-level content instead of <p>.');
    }

    // 4. Main .section IDs (sequential lowercase letters a, b, c...)
    const mainSections = Array.from(body.querySelectorAll('.section')).filter((el) => !el.parentElement || !el.parentElement.closest('.section'));
    if (mainSections.length) {
      const foundIds = mainSections.map((el) => el.getAttribute('id') || '(none)');
      const expected = mainSections.map((_, i) => String.fromCharCode(97 + i));
      const mismatch = foundIds.some((id, i) => id !== expected[i]);
      if (mismatch) {
        const quoted = '[' + foundIds.map((id) => `'${id}'`).join(', ') + ']';
        pushFinding('HTML', 'Main section IDs', quoted, 'Use unique sequential lowercase letter IDs beginning with a. Update internal fragment links consistently, without changing media URLs.');
      }
    }

    // 5. Duplicate element IDs
    const allIdEls = Array.from(body.querySelectorAll('[id]'));
    const idCounts = new Map();
    for (const el of allIdEls) {
      const id = (el.getAttribute('id') || '').trim();
      if (id) idCounts.set(id, (idCounts.get(id) || 0) + 1);
    }
    const dupIds = Array.from(idCounts.entries()).filter(([, n]) => n > 1).map(([id, n]) => `${id} (${n}x)`);
    if (dupIds.length) {
      pushFinding('HTML', 'Duplicate IDs', `Duplicate id attribute(s): ${dupIds.join(', ')}`, 'Ensure every element id in the article is unique and update any matching internal anchor links.');
    }

    // 6. Single-item <ul> / <ol>
    const singleLists = Array.from(body.querySelectorAll('ul, ol')).filter((list) => {
      const items = Array.from(list.children).filter((c) => c.tagName === 'LI');
      return items.length === 1;
    });
    if (singleLists.length) {
      const ex = cleanText(singleLists[0].textContent).slice(0, 140);
      pushFinding('HTML', 'Lists', `${singleLists.length} single-item list(s). Example: ${ex}`, 'Do not use a <ul> or <ol> for a single item; convert it to a standard <div> prose block.');
    }

    // 7. Notice containers (.note, .caution, .warning)
    const noticeEls = Array.from(body.querySelectorAll('.note, .caution, .warning'));
    const badNotices = [];
    for (const el of noticeEls) {
      const kind = el.classList.contains('warning') ? 'Warning:' : el.classList.contains('caution') ? 'Caution:' : 'Note:';
      const txt = cleanText(el.textContent);
      const hasNestedLabel = !!el.querySelector('.label') || Array.from(el.children).some((c) => c.tagName === 'P');
      if (hasNestedLabel || !txt.toLowerCase().startsWith(kind.toLowerCase())) {
        badNotices.push(`${kind} "${txt.slice(0, 90)}"`);
      }
    }
    if (badNotices.length) {
      pushFinding('HTML', 'Notices', `${badNotices.length} notice container(s) violate flat notice format: ${badNotices.slice(0, 2).join(' | ')}`, 'Use a single flat <div class="note|caution|warning"> starting directly with Note:, Caution:, or Warning: (no nested .label or <p> tags; use <div> only).');
    }

    // 8. Product Manuals literature-card structure
    if (/\bmanuals$/i.test(cleanText(title))) {
      const hasOverview = !!body.querySelector('.overview');
      const cards = Array.from(body.querySelectorAll('.product_info2'));
      const badCard = cards.some((c) => !c.querySelector('.lit_name') || !c.querySelector('.lit_info') || !c.querySelector('.lit_info2'));
      if (!hasOverview || !cards.length || badCard) {
        pushFinding('Manuals format', 'Entire article', 'Article does not follow the required .overview + .product_info2 (lit_name, lit_info, lit_info2) literature-card structure.', 'Use one literature card per manual in lit_name, lit_info, lit_info2 order. Verify versions/dates printed inside each manual. Preserve existing PDF media URLs exactly.');
      }
    }

    // 9. Images: Accessibility (alt text), Media placement (duplicates, ref-dynamic, trigger formatting), Media naming, Media linking & Live load test
    const imgs = Array.from(body.querySelectorAll('img'));
    const badAltSrcs = [];
    const imgSrcCounts = new Map();
    const unlinkedImgSrcs = [];
    const badNameImgs = [];
    const liveCheckImgUrls = new Set();

    for (const img of imgs) {
      const src = (img.getAttribute('src') || '').trim();
      const alt = cleanText(img.getAttribute('alt') || '');
      const fileName = src.split('?')[0].split('#')[0].split('/').pop() || '';

      if (src) imgSrcCounts.set(src, (imgSrcCounts.get(src) || 0) + 1);

      if (!alt || /^(image|figure|fig|screenshot|img|photo|picture|graphic|diagram|\d+)$/i.test(alt) || (fileName && alt.toLowerCase() === fileName.toLowerCase())) {
        badAltSrcs.push(src || '(missing src)');
      }

      const isMediaServerUrl = /egain\.services\/media-server\//i.test(src);
      if (!src || /^file:/i.test(src) || /^data:/i.test(src) || !/^https?:\/\//i.test(src) || !isMediaServerUrl) {
        unlinkedImgSrcs.push(src || '(empty src)');
      }
      if (/^https?:\/\//i.test(src)) {
        liveCheckImgUrls.add(src);
      }

      if (fileName && /\.png$/i.test(fileName)) {
        const stem = fileName.replace(/\.png$/i, '');
        if (/[A-Z]/.test(fileName) || /[ijlo]$/i.test(stem)) {
          badNameImgs.push(fileName);
        }
      }
    }

    if (badAltSrcs.length) {
      pushFinding('Accessibility', 'Images', `${badAltSrcs.length} image(s) lack meaningful alt text. ${badAltSrcs.slice(0, 3).join('; ')}`, 'Add concise, accurate alt text. Preserve each src and all media URLs exactly.');
    }

    const dupImgs = Array.from(imgSrcCounts.entries()).filter(([, n]) => n > 1);
    for (const [src, count] of dupImgs) {
      pushFinding('Media placement', 'Repeated image elements', `${src} (${count} occurrences)`, 'Inspect the repeated placements. Remove accidental duplicate displays, retaining the intended modal target and unchanged URL.');
    }

    if (unlinkedImgSrcs.length) {
      pushFinding('Media linking', 'Image src', `${unlinkedImgSrcs.length} image(s) not linked to eGain Media Server: ${unlinkedImgSrcs.slice(0, 3).join('; ')}`, 'Upload the image(s) to eGain Media Server and replace the local/relative src with the Media Server URL.', true);
    }

    if (badNameImgs.length) {
      pushFinding('Media naming', 'Image filenames', `Non-compliant PNG filename(s) (uppercase or prohibited suffix i/j/l/o): ${Array.from(new Set(badNameImgs)).slice(0, 5).join(', ')}`, 'Verify image filenames follow lowercase PNG convention and skip suffix letters i, j, l, and o (only rename if authorized).');
    }

    if (testMedia && liveCheckImgUrls.size > 0) {
      const urls = Array.from(liveCheckImgUrls);
      const brokenImgs = [];
      for (let i = 0; i < urls.length; i += 5) {
        const batch = urls.slice(i, i + 5);
        const results = await Promise.all(batch.map((u) => testMediaImageUrl(u).then((res) => ({ u, res }))));
        for (const { u, res } of results) {
          if (res.ok === false) brokenImgs.push(u);
        }
      }
      if (brokenImgs.length) {
        pushFinding('Media linking', 'Broken image', `${brokenImgs.length} linked image(s) failed to load in browser: ${brokenImgs.slice(0, 3).join('; ')}`, 'Verify the file exists on eGain Media Server and re-link the correct Media Server URL.', true);
      }
    }

    // ref-modal / ref-dynamic emphasis check (both ref-modal and ref-dynamic are allowed per author discretion)
    const styledTriggers = Array.from(body.querySelectorAll('.ref-modal, .ref-dynamic')).filter((el) => el.closest('em, strong, b, i') || el.querySelector('em, strong, b, i'));
    if (styledTriggers.length) {
      pushFinding('Media placement', 'Image triggers', `${styledTriggers.length} ref-modal trigger(s) wrapped in or containing emphasis/bold tags. Example: ${cleanText(styledTriggers[0].textContent).slice(0, 80)}`, 'Leave ref-modal trigger text un-emphasized; remove <em>, <strong>, <b>, or <i> from linked triggers.');
    }

    // 10. Links: PDFs, DWGs, Media Server assets, internal #anchors, cross-article links, Markdown-in-HTML
    const links = Array.from(body.querySelectorAll('a'));
    const unlinkedMediaHrefs = [];
    const missingPdfClass = [];
    const missingDwgClass = [];
    const brokenAnchors = [];
    const unlinkedArticleHrefs = [];
    const badArticleLinks = [];
    const emptyHrefs = [];
    const styledLinks = [];
    const liveCheckPdfUrls = new Set();
    const liveCheckArticleUrls = new Set();

    for (const a of links) {
      const href = (a.getAttribute('href') || '').trim();
      const dataUrl = (a.getAttribute('data-url') || '').trim();
      const txt = cleanText(a.textContent);
      const cls = (a.getAttribute('class') || '').toLowerCase();

      if (a.closest('em, strong, b, i') || a.querySelector('em, strong, b, i')) {
        styledLinks.push(txt || href);
      }

      // Valid native eGain article link (eGainArticleLink + DO_NOT_MODIFY:ARTICLE_LINK_<UUID>)
      if (a.classList.contains('eGainArticleLink') && /^DO_NOT_MODIFY:ARTICLE_LINK_[0-9A-Za-z-]{8,}$/i.test(dataUrl)) {
        continue;
      }
      // Malformed native eGainArticleLink (missing or invalid data-url token)
      if (a.classList.contains('eGainArticleLink') || /^DO_NOT_MODIFY:ARTICLE_LINK_/i.test(dataUrl)) {
        badArticleLinks.push(`"${txt.slice(0, 50)}" (missing/invalid data-url="${dataUrl}")`);
        continue;
      }

      if (!href || href === '#' || /^javascript:/i.test(href)) {
        emptyHrefs.push(`"${txt.slice(0, 60)}" (href="${href}")`);
        continue;
      }

      if (/^#/.test(href)) {
        const targetId = href.slice(1);
        if (targetId && !idCounts.has(targetId)) {
          brokenAnchors.push(`"${txt.slice(0, 50)}" -> ${href}`);
        }
        continue;
      }

      if (/^mailto:|^tel:/i.test(href)) continue;

      // Flag authoring-console /system/web/apps/kb/work/ URLs (broken for reader-portal users)
      if (/\/system\/web\/apps\/kb\/work\//i.test(href)) {
        badArticleLinks.push(`"${txt.slice(0, 50)}" -> authoring-only URL (${href.slice(0, 60)})`);
        continue;
      }

      const isHttp = /^https?:\/\//i.test(href);
      const isMediaServerHref = /egain\.services\/media-server\//i.test(href);
      const isMediaServerPdf = isMediaServerHref && /mimeType=application(%2F|\/)pdf/i.test(href);
      const isMediaServerDwg = isMediaServerHref && (/mimeType=application(%2F|\/)(acad|dxf|dwg)/i.test(href) || /\.(dwg|dxf)(\?|#|$)/i.test(href));
      const isPdfOrDwgExt = /\.(pdf|dwg|dxf|docx?|xlsx?|xlsm)(\?|#|$)/i.test(href);
      const isMediaFileLink = isPdfOrDwgExt || isMediaServerHref;
      const isHtmLink = /\.html?(\?|#|$)/i.test(href);
      const looksSchematic = isMediaServerDwg || /\.(dwg|dxf)(\?|#|$)/i.test(href) || /\bdwg\b/.test(cls) || /schematic|wiring\s+diagram|drawing|dwg/i.test(txt + ' ' + href);
      const isPdfLink = isMediaServerPdf || /\.pdf(\?|#|$)/i.test(href);
      const isEgainArticleHref = /\/article\//i.test(href) || Boolean(a.getAttribute('data-egain-article-id')) || (isHttp && href.toLowerCase().includes(location.hostname.toLowerCase()));

      if (isMediaFileLink) {
        if (!isMediaServerHref) {
          unlinkedMediaHrefs.push(`"${txt.slice(0, 50)}" -> ${href}`);
        }
        if (isHttp) {
          liveCheckPdfUrls.add(href);
        }
        if (isPdfLink || looksSchematic) {
          if (looksSchematic && !/\bdwg\b/.test(cls)) {
            missingDwgClass.push(`"${txt.slice(0, 50)}" (${href.split('/').pop().slice(0, 40)})`);
          } else if (!looksSchematic && isPdfLink && !/\bpdf\b/.test(cls)) {
            missingPdfClass.push(`"${txt.slice(0, 50)}" (${href.split('/').pop().slice(0, 40)})`);
          }
        }
      } else if (isEgainArticleHref) {
        if (/\/article\/(undefined|null|0|nan)?(\?|#|$)/i.test(href)) {
          badArticleLinks.push(`"${txt.slice(0, 50)}" -> ${href}`);
        } else if (isHttp || href.startsWith('/')) {
          liveCheckArticleUrls.add(href);
        }
      } else if (isHtmLink && !isHttp) {
        unlinkedArticleHrefs.push(`"${txt.slice(0, 50)}" -> ${href}`);
      } else if (!isHttp && !href.startsWith('/')) {
        unlinkedArticleHrefs.push(`"${txt.slice(0, 50)}" -> ${href}`);
      }
    }

    if (unlinkedMediaHrefs.length) {
      pushFinding('Media linking', 'Linked PDF/DWG', `${unlinkedMediaHrefs.length} file link(s) are not linked to eGain Media Server: ${unlinkedMediaHrefs.slice(0, 3).join('; ')}`, 'Upload the PDF/DWG file(s) to eGain Media Server and update href to the Media Server URL.', true);
    }
    if (missingPdfClass.length) {
      pushFinding('Media linking', 'PDF link class', `${missingPdfClass.length} PDF link(s) missing class="pdf": ${missingPdfClass.slice(0, 3).join('; ')}`, 'Add class="pdf" to non-drawing PDF document links while preserving the exact media URL.', true);
    }
    if (missingDwgClass.length) {
      pushFinding('Media linking', 'Schematic/DWG link class', `${missingDwgClass.length} schematic/drawing link(s) missing class="dwg": ${missingDwgClass.slice(0, 3).join('; ')}`, 'Use class="dwg" for schematic or drawing file links while preserving the exact media URL.', true);
    }
    if (brokenAnchors.length) {
      pushFinding('Article linking', 'Internal anchor', `${brokenAnchors.length} internal fragment link(s) point to missing IDs: ${brokenAnchors.slice(0, 3).join('; ')}`, 'Fix each #anchor href to match an existing section/element ID in this article.', true);
    }
    if (unlinkedArticleHrefs.length) {
      pushFinding('Article linking', 'Article link', `${unlinkedArticleHrefs.length} unlinked local/relative article href(s): ${unlinkedArticleHrefs.slice(0, 3).join('; ')}`, 'Replace local/relative .htm links with valid eGain article links.', true);
    }
    if (badArticleLinks.length) {
      pushFinding('Article linking', 'Broken article link', `${badArticleLinks.length} malformed eGain article link(s): ${badArticleLinks.slice(0, 3).join('; ')}`, 'Re-link each broken article link to its valid target eGain article.', true);
    }
    if (emptyHrefs.length) {
      pushFinding('Article linking', 'Empty or placeholder link', `${emptyHrefs.length} link(s) have empty or placeholder href: ${emptyHrefs.slice(0, 3).join('; ')}`, 'Link each anchor to its valid eGain article or media target, or remove unused anchor tags.', true);
    }
    if (styledLinks.length) {
      pushFinding('Style Guide', 'Linked text formatting', `${styledLinks.length} linked phrase(s) formatted with bold/italic tags. Example: ${styledLinks[0].slice(0, 80)}`, 'Do not italicize or bold words/phrases that link to an image, article, or file.');
    }
    if (/\[[^\]]+\]\((https?:\/\/|\.\.\/|media\/)/i.test(raw)) {
      pushFinding('HTML', 'Markdown syntax', 'Raw Markdown link syntax [text](url) detected inside HTML.', 'Convert Markdown syntax to proper HTML <a> or <img> markup.');
    }

    if (testMedia && liveCheckPdfUrls.size > 0) {
      const urls = Array.from(liveCheckPdfUrls);
      const brokenPdfs = [];
      for (let i = 0; i < urls.length; i += 5) {
        const batch = urls.slice(i, i + 5);
        const results = await Promise.all(batch.map((u) => testMediaLinkUrl(u).then((res) => ({ u, res }))));
        for (const { u, res } of results) {
          if (res.ok === false) brokenPdfs.push(`${u} (${res.reason})`);
        }
      }
      if (brokenPdfs.length) {
        pushFinding('Media linking', 'Broken PDF/file link', `${brokenPdfs.length} linked file(s) returned 404/410: ${brokenPdfs.slice(0, 2).join('; ')}`, 'Verify the file exists on eGain Media Server and update the link to the valid Media Server URL.', true);
      }
    }

    if (testMedia && liveCheckArticleUrls.size > 0) {
      const urls = Array.from(liveCheckArticleUrls);
      const brokenArticles = [];
      for (let i = 0; i < urls.length; i += 5) {
        const batch = urls.slice(i, i + 5);
        const results = await Promise.all(batch.map((u) => testMediaLinkUrl(u).then((res) => ({ u, res }))));
        for (const { u, res } of results) {
          if (res.ok === false) brokenArticles.push(`${u} (${res.reason})`);
        }
      }
      if (brokenArticles.length) {
        pushFinding('Article linking', 'Broken article link', `${brokenArticles.length} linked eGain article(s) returned 404/410: ${brokenArticles.slice(0, 2).join('; ')}`, 'Verify the target article exists in eGain and re-link to the correct article.', true);
      }
    }

    // 11. Style Guide & Procedure checks
    const legacyTags = Array.from(body.querySelectorAll('b, i'));
    if (legacyTags.length) {
      pushFinding('Style Guide', 'Semantic markup', `${legacyTags.length} non-semantic <b> or <i> tag(s) found.`, 'Use <em> for software UI labels and <strong> for physical buttons, switches, or controls instead of <i> or <b>.');
    }

    const BLOCK_SEG_TAGS = new Set(['TD', 'TH', 'TR', 'TABLE', 'LI', 'UL', 'OL', 'P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BR']);
    const segParts = [];
    const walkSeg = (n) => {
      if (!n) return;
      if (n.nodeType === 3) { segParts.push(n.nodeValue || ''); return; }
      if (n.nodeType !== 1) return;
      const isBlk = BLOCK_SEG_TAGS.has(n.tagName);
      if (isBlk) segParts.push(' | ');
      for (const ch of n.childNodes) walkSeg(ch);
      if (isBlk) segParts.push(' | ');
    };
    walkSeg(body);
    const segmentedPlain = cleanText(segParts.join(''));

    const spacedUnits = segmentedPlain.match(/\b\d+(?:\.\d+)?(?:\s+|-)(?:V|VAC|VDC|A|Hz|kHz|MHz|W|kW|kVA|VA|mm|cm|m|g|kg|Pa|kPa|dB|°C|°F)\b/g);
    if (spacedUnits && spacedUnits.length) {
      const uniq = Array.from(new Set(spacedUnits)).slice(0, 6);
      pushFinding('Style Guide', 'Unit notation', `Spaced or hyphenated numeric-unit form(s): ${uniq.join(', ')}`, 'Close up numeric quantities with abbreviated/symbolic units (e.g., 5V, 32A, 19mm, 3kVA, 220VAC).');
    }

    const uiVerbMatches = plain.match(/\b(?:click\s+on|click\s+at|press\s+the\s+\w+\s+button|click\s+the\s+\w+\s+button)\b/gi);
    if (uiVerbMatches && uiVerbMatches.length) {
      const uniq = Array.from(new Set(uiVerbMatches)).slice(0, 4);
      pushFinding('Style Guide', 'UI action wording', `Non-standard UI action wording: ${uniq.join(', ')}`, 'Use standard UI action wording (e.g., Click Save, Press ON); omit "button" after a named button and avoid "click on" / "click at".');
    }

    const olSteps = Array.from(body.querySelectorAll('ol > li'));
    const responseSteps = [];
    for (const li of olSteps) {
      const t = cleanText(li.textContent);
      if (/^The\s+[^.]{2,60}\s+(?:appears|is\s+displayed|opens|is\s+shown|turns\s+(?:on|off|green|red)|starts|completes|reboots)\b/i.test(t)) {
        responseSteps.push(t.slice(0, 110));
      }
    }
    if (responseSteps.length) {
      pushFinding('Procedure', 'Numbered step', `${responseSteps.length} numbered step(s) appear to be system responses rather than user actions. Example: ${responseSteps[0]}`, 'Check whether this is a system response rather than a user action. Keep a pure result with its initiating action; preserve sequence.');
    }

    return {
      findings,
      reviewScope: testMedia
        ? 'Reviewed live HTML and prose; linked media and article links tested'
        : 'Reviewed live HTML, prose, and link syntax',
    };
  }

  function sanitizeReviewCsvName(articleId, title) {
    const idPart = (articleId || 'NO-ID').replace(/[<>:"/\\|?*\x00-\x1F]+/g, '').trim();
    const titlePart = (title || 'Untitled').replace(/[<>:"/\\|?*\x00-\x1F]+/g, '').replace(/\s+/g, ' ').trim().slice(0, 110);
    return `${idPart}_${titlePart}_Review.csv`;
  }

  function buildReviewZipAndDownload() {
    if (!reviewState.results.length) return '';
    const csvCell = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
    const entries = [];

    const regLines = ['Article ID,Article Title,Comments,Review Scope,Folder Path'];
    const usedNames = new Set(['Article_Review_Register.csv']);

    for (const r of reviewState.results) {
      regLines.push([
        csvCell(r.articleId),
        csvCell(r.articleTitle),
        csvCell(r.findings.length),
        csvCell(r.reviewScope),
        csvCell(r.folderPath),
      ].join(','));

      let csvName = sanitizeReviewCsvName(r.articleId, r.articleTitle);
      if (usedNames.has(csvName)) {
        let n = 2;
        const base = csvName.replace(/_Review\.csv$/i, '');
        while (usedNames.has(`${base}_${n}_Review.csv`)) n++;
        csvName = `${base}_${n}_Review.csv`;
      }
      usedNames.add(csvName);

      const artLines = ['Article ID,Article Title,Category,Location,Evidence / Current Content,Recommended Correction'];
      if (r.findings.length === 0) {
        artLines.push([
          csvCell(r.articleId),
          csvCell(r.articleTitle),
          csvCell('Status'),
          csvCell('Entire article'),
          csvCell('No issues found.'),
          csvCell('Article passed all automated eGain, style guide, media-linking, and article-linking checks.'),
        ].join(','));
      } else {
        for (const f of r.findings) {
          artLines.push([
            csvCell(r.articleId),
            csvCell(r.articleTitle),
            csvCell(f.category),
            csvCell(f.location),
            csvCell(f.evidence),
            csvCell(f.recommendation),
          ].join(','));
        }
      }
      entries.push({ name: csvName, content: '\uFEFF' + artLines.join('\r\n') });
    }

    entries.unshift({ name: 'Article_Review_Register.csv', content: '\uFEFF' + regLines.join('\r\n') });

    const zipBytes = makeZipUint8(entries);
    const zipName = `${sanitizeFilename(reviewState.rootName || 'eGain')}_Article_Peer_Review.zip`;
    triggerDownload(zipBytes, zipName, 'application/zip');
    showPanelToast(`📦 Saved ${zipName} (${reviewState.results.length} CSVs + Register)`, 'ok');
    return zipName;
  }

  ui.revExportZip.addEventListener('click', () => {
    if (buildReviewZipAndDownload()) flashButtonFeedback(ui.revExportZip, 'Saved!');
  });

  function syncPublishModeNotes() {
    const selTr = getSelectedFolderRow();
    const selPath = selTr ? (computeFolderPath(selTr) || getFolderInfo(selTr).name) : '';
    const inZzz = /\bZzz Archive\b/i.test(selPath);
    if (ui.actPublish) {
      ui.actPublish.disabled = state.running || inZzz;
      ui.actPublish.style.opacity = (state.running || inZzz) ? '0.45' : '1';
      ui.actPublish.title = inZzz ? 'Publish All is permanently disabled inside Zzz Archive' : 'Publish all applicable articles';
    }
    if (ui.actPubNote) ui.actPubNote.style.display = inZzz ? 'block' : 'none';
    const pairs = [
      [ui.upMode, ui.upPubNote],
      [ui.impMode, ui.impPubNote],
      [ui.medMode, ui.medPubNote],
    ];
    for (const [sel, note] of pairs) {
      if (!sel || !note) continue;
      if (sel.value === 'publish') {
        note.style.display = 'block';
        if (inZzz) {
          note.style.background = '#fff1f2';
          note.style.border = '1px solid #fecdd3';
          note.style.color = '#be123c';
          note.textContent = '🛑 Publishing inside Zzz Archive is permanently blocked. Switch to "Save & Check-In".';
        } else {
          note.style.background = '#fffbeb';
          note.style.border = '1px solid #fde68a';
          note.style.color = '#92400e';
          note.textContent = '⚠️ Save & Publish makes articles LIVE immediately (blocked inside Zzz Archive).';
        }
      } else {
        note.style.display = 'none';
      }
    }
  }
  if (ui.upMode) ui.upMode.addEventListener('change', syncPublishModeNotes);
  if (ui.impMode) ui.impMode.addEventListener('change', syncPublishModeNotes);
  if (ui.medMode) ui.medMode.addEventListener('change', syncPublishModeNotes);
  syncPublishModeNotes();

  // Restore last active tool tab across refreshes/reopens
  try {
    const savedTab = localStorage.getItem(LAST_TAB_STORAGE_KEY);
    if (savedTab && TOOL_TAB_MAP.has(savedTab)) switchTab(savedTab);
  } catch (_) {}

  // Expose API on window for debugging/testing if needed
  window.__egainScanner = { state, uploadState, importState, mediaState, reviewState, runScan, reviewArticleForPeerCsv, buildReviewZipAndDownload, runUploadApply, runImportFolder, runLinkMedia, parseXlsxBuffer, exportExcel, exportJSON, exportHTMLReport };
})();
