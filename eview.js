(() => {
  'use strict';

  const VERSION = '2.3.0';
  const ORB_ID = 'eview-assistive-orb';
  const POS_KEY = 'eview_orb_pos_v1';

  // Toggle off if already mounted on the page
  const existing = document.getElementById(ORB_ID);
  if (existing) {
    try { if (typeof window.__eviewStopKeepAlive === 'function') window.__eviewStopKeepAlive(); } catch (_) {}
    existing.remove();
    const st = document.getElementById(`${ORB_ID}-style`);
    if (st) st.remove();
    return;
  }

  function cleanText(s) {
    return String(s || '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function escapeHtml(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  async function waitFor(fn, timeout = 8000, interval = 80) {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      const v = fn();
      if (v) return v;
      await sleep(interval);
    }
    return null;
  }

  function isElVisible(el) {
    if (!el || !el.isConnected) return false;
    const cs = window.getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  function findVisibleButton(label, root = document) {
    const want = String(label || '').trim().toLowerCase();
    const btns = Array.from(root.querySelectorAll('button, a[role="button"], [role="button"]'));
    for (const b of btns) {
      if (!isElVisible(b)) continue;
      if (b.disabled || b.getAttribute('aria-disabled') === 'true') continue;
      const t = cleanText(b.textContent || b.getAttribute('title') || b.getAttribute('aria-label') || '').toLowerCase();
      if (t === want) return b;
    }
    return null;
  }

  function findSaveButton() {
    const byId = document.querySelector('[data-testid="button-article-save"], button[title="Save"], button[aria-label="Save"]');
    if (byId && isElVisible(byId) && !byId.disabled) return byId;
    return findVisibleButton('Save');
  }

  function setReactInputValue(el, val) {
    const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
    const desc = Object.getOwnPropertyDescriptor(proto, 'value');
    if (desc && desc.set) desc.set.call(el, val);
    else el.value = val;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  async function setEditorBodyHtml(newHtml) {
    await waitFor(() => {
      const f = document.querySelector('iframe.cke_wysiwyg_frame');
      if (f && f.contentDocument && f.contentDocument.body && f.contentDocument.body.getAttribute('contenteditable') === 'true') return true;
      return Boolean(document.querySelector('textarea.cke_source'));
    }, 8000, 80);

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
                try { inst.updateElement(); inst.fire('change'); } catch (_) {}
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
        if (toggled) {
          sourceBtn.click();
          await waitFor(() => Boolean(document.querySelector('iframe.cke_wysiwyg_frame')), 4000, 60);
          await sleep(200);
        }
        return 'source-mode';
      }
    }

    const iframe = document.querySelector('iframe.cke_wysiwyg_frame');
    if (iframe && iframe.contentDocument && iframe.contentDocument.body) {
      const body = iframe.contentDocument.body;
      body.innerHTML = newHtml;
      body.dispatchEvent(new Event('input', { bubbles: true }));
      body.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true }));
      return 'iframe-dom';
    }
    throw new Error('Could not access CKEditor in Edit mode.');
  }

  async function handleModifiedFormDialog(timeoutMs = 1500) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const modal = document.querySelector('[role="dialog"], [aria-modal="true"], .modal-dialog, .modal-content');
      if (modal && isElVisible(modal) && /modified|save changes/i.test(modal.textContent || '')) {
        const yesBtn = findVisibleButton('Yes', modal) || findVisibleButton('OK', modal);
        if (yesBtn) { yesBtn.click(); await sleep(300); return true; }
      }
      await sleep(80);
    }
    return false;
  }

  async function performSave() {
    const saveBtn = findSaveButton();
    if (!saveBtn) return false;
    saveBtn.click();
    await sleep(600);
    return true;
  }

  async function performCheckIn() {
    const btn = findVisibleButton('Check-In');
    if (!btn) return 'skipped';
    btn.click();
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
    const btn = findVisibleButton('Publish');
    if (!btn) return 'skipped';
    btn.click();
    await handleModifiedFormDialog(1200);
    const modal = await waitFor(() => {
      const m = document.querySelector('[role="dialog"], [aria-modal="true"], .modal-dialog, .modal-content');
      return (m && isElVisible(m)) ? m : null;
    }, 3500, 80);
    if (modal) {
      const okBtn = findVisibleButton('Publish', modal) || findVisibleButton('Yes', modal) || findVisibleButton('OK', modal) || findVisibleButton('Done', modal);
      if (okBtn) okBtn.click();
    }
    await waitFor(() => !findVisibleButton('Publish') || Boolean(findVisibleButton('Edit')), 12000, 120);
    await sleep(400);
    return 'done';
  }

  function getLevel(tr) {
    const m = (tr && tr.className ? tr.className : '').match(/level-(\d+)/);
    return m ? parseInt(m[1], 10) : 0;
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
    return { level, name };
  }

  function getSelectedFolderRow() {
    return document.querySelector('table[data-testid="grid-folders"] tbody tr.selected-table-row');
  }

  function computeFolderPath(targetTr) {
    const rows = getFolderRows();
    const idx = rows.indexOf(targetTr);
    if (idx === -1) return '';
    const info = getFolderInfo(targetTr);
    if (!info || !info.name) return '';
    const parts = [info.name];
    let wantLevel = info.level - 1;
    for (let i = idx - 1; i >= 0 && wantLevel >= 0; i--) {
      const rInfo = getFolderInfo(rows[i]);
      if (rInfo && rInfo.level === wantLevel) {
        parts.unshift(rInfo.name);
        wantLevel--;
      }
    }
    return parts.join(' > ');
  }

  function parseArticleIdFromUrl() {
    const m = window.location.pathname.match(/\/article\/(\d+)/);
    return m ? m[1] : '';
  }

  function getArticleRows() {
    return Array.from(
      document.querySelectorAll('table#table-article_list tbody[data-testid="grid-body-articles"] tr')
    ).filter((tr) => tr.querySelector('.article-name, [data-testid^="label-articles-alternate-id-"]'));
  }

  function parseArticleRowMetadata(tr) {
    const nameEl = tr.querySelector('.article-name, [data-testid^="label-articles-article-name-"]');
    const altIdEl = tr.querySelector('[data-testid^="label-articles-alternate-id-"]');
    const modByEl = tr.querySelector('[data-testid^="label-articles-article-last-modified-by-"]');
    const modDateEl = tr.querySelector('span.list-time-cell, [data-testid^="label-articles-last-modified-date-"]');
    return {
      title: cleanText(nameEl ? nameEl.textContent : ''),
      articleId: cleanText(altIdEl ? altIdEl.textContent : ''),
      lastModifiedBy: cleanText(modByEl ? modByEl.textContent : ''),
      lastModifiedOn: cleanText(modDateEl ? modDateEl.textContent : ''),
    };
  }

  function readOpenArticleBodyHtml() {
    const iframe = document.querySelector('iframe.cke_wysiwyg_frame');
    if (iframe && iframe.contentDocument && iframe.contentDocument.body) {
      return (iframe.contentDocument.body.innerHTML || '').trim();
    }
    const sourceArea = document.querySelector('textarea.cke_source');
    if (sourceArea) return (sourceArea.value || '').trim();
    const ro = document.querySelector('#custom-article-div');
    if (ro) return (ro.outerHTML || '').trim();
    return '';
  }

  // Inject orb styles
  const styleEl = document.createElement('style');
  styleEl.id = `${ORB_ID}-style`;
  styleEl.textContent = `
    #${ORB_ID}{position:fixed;top:0;left:0;z-index:2147483645;width:46px;height:46px;border-radius:999px;background:linear-gradient(135deg,#1e3a8a 0%,#2563eb 100%);border:1.5px solid rgba(255,255,255,0.38);box-shadow:0 8px 22px rgba(30,58,138,0.34),0 2px 6px rgba(15,23,42,0.16),inset 0 1px 1px rgba(255,255,255,0.3);display:flex;align-items:center;justify-content:center;cursor:grab;user-select:none;-webkit-user-select:none;touch-action:none;opacity:0.84;will-change:transform;transition:opacity 0.18s ease,box-shadow 0.18s ease,filter 0.18s ease;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif;}
    #${ORB_ID}:hover{opacity:1;box-shadow:0 12px 30px rgba(37,99,235,0.48),0 3px 8px rgba(15,23,42,0.2),inset 0 1px 1px rgba(255,255,255,0.4);filter:brightness(1.05);}
    #${ORB_ID}.is-down{opacity:1;cursor:grabbing;}
    #${ORB_ID}.is-dragging{opacity:0.96;cursor:grabbing;box-shadow:0 16px 36px rgba(30,58,138,0.48),0 4px 12px rgba(15,23,42,0.22),inset 0 1px 1px rgba(255,255,255,0.45);}
    #${ORB_ID} .ev-eye{width:21px;height:21px;color:#ffffff;pointer-events:none;flex-shrink:0;transition:transform 0.14s ease;}
    #${ORB_ID}.is-down:not(.is-dragging) .ev-eye{transform:scale(0.9);}
    #${ORB_ID}.is-dragging .ev-eye{transform:scale(1.06);}
    #${ORB_ID} .ev-toast{position:absolute;top:50%;transform:translateY(-50%);background:#0f172a;color:#f8fafc;font-size:11.5px;font-weight:600;padding:6px 11px;border-radius:8px;white-space:nowrap;box-shadow:0 8px 20px rgba(15,23,42,0.28);pointer-events:none;opacity:0;transition:opacity 0.18s ease;}
    #${ORB_ID} .ev-toast.show{opacity:1;}
    #${ORB_ID} .ev-toast.left{right:54px;}
    #${ORB_ID} .ev-toast.right{left:54px;}
  `;
  document.head.appendChild(styleEl);

  const orb = document.createElement('div');
  orb.id = ORB_ID;
  orb.title = 'Article Preview';
  orb.innerHTML = `
    <svg class="ev-eye" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7z"/><circle cx="12" cy="12" r="3"/></svg>
    <div class="ev-toast left"></div>
  `;
  document.body.appendChild(orb);

  const toastEl = orb.querySelector('.ev-toast');
  let toastTimer = null;

  function showOrbToast(msg) {
    if (!toastEl) return;
    const r = orb.getBoundingClientRect();
    toastEl.classList.remove('left', 'right');
    toastEl.classList.add(r.left > window.innerWidth / 2 ? 'left' : 'right');
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2600);
  }

  function clampPos(x, y) {
    const pad = 10;
    const maxX = Math.max(pad, window.innerWidth - 46 - pad);
    const maxY = Math.max(pad, window.innerHeight - 46 - pad);
    return {
      x: Math.max(pad, Math.min(maxX, Math.round(x))),
      y: Math.max(pad, Math.min(maxY, Math.round(y))),
    };
  }

  let orbX = window.innerWidth - 68;
  let orbY = window.innerHeight - 86;

  function applyPos(x, y) {
    const p = clampPos(x, y);
    orbX = p.x;
    orbY = p.y;
    orb.style.transform = `translate3d(${p.x}px, ${p.y}px, 0)`;
    return p;
  }

  try {
    const raw = localStorage.getItem(POS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (typeof parsed.x === 'number' && typeof parsed.y === 'number') {
        orbX = parsed.x;
        orbY = parsed.y;
      }
    }
  } catch (_) {}
  applyPos(orbX, orbY);

  window.addEventListener('resize', () => {
    applyPos(orbX, orbY);
  });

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

    const clickEl = targetRow.querySelector('.article-name, [data-testid^="label-articles-article-name-"]') || targetRow;
    const prevBody = readOpenArticleBodyHtml();
    targetRow.scrollIntoView({ block: 'nearest' });
    clickEl.click();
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

  window.__eviewApplyPreviewHtml = async (expectedNumericId, newHtml, afterAction = 'checkin', expectedFolderPath = '', expectedArticleId = '', expectedTitle = '') => {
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
        showOrbToast('Applied & Saved in eGain');
        return { ok: true, msg: '\u2713 Applied & Saved in eGain!' };
      }
      if (afterAction === 'checkin') {
        await performSave();
        const ci = await performCheckIn();
        if (ci === 'done') {
          showOrbToast('Applied & Checked-In in eGain');
          return { ok: true, msg: '\u2713 Applied, Saved & Checked-In in eGain!' };
        }
        showOrbToast('Applied & Saved in eGain');
        return { ok: true, msg: '\u2713 Applied & Saved in eGain (Check-In not available).' };
      }
      if (afterAction === 'publish') {
        await performSave();
        const pub = await performPublish();
        if (pub === 'done') {
          showOrbToast('Applied & Published in eGain');
          return { ok: true, msg: '\u2713 Applied, Saved & Published in eGain!' };
        }
        showOrbToast('Applied & Saved in eGain');
        return { ok: true, msg: '\u2713 Applied & Saved in eGain (Publish not available).' };
      }
      showOrbToast('Applied HTML to eGain editor');
      return { ok: true, msg: '\u2713 Applied to eGain editor! Switch to eGain to review & Save.' };
    } catch (err) {
      return { ok: false, reason: (err && err.message) ? err.message : 'Failed to apply HTML to eGain.' };
    }
  };

  function openArticlePreview() {
    const bodyHtml = readOpenArticleBodyHtml();
    if (!bodyHtml) {
      showOrbToast('Open an article in eGain first');
      return;
    }
    const titleEl = document.querySelector('.article-name-component_input-span') ||
      document.querySelector('input[name="articleName"], input[data-testid*="article-name" i]');
    const artTitle = cleanText(titleEl ? (titleEl.getAttribute('title') || titleEl.value || titleEl.textContent) : '') || 'Article Preview';
    const selFolder = getSelectedFolderRow();
    const folderPath = selFolder ? (computeFolderPath(selFolder) || (getFolderInfo(selFolder) && getFolderInfo(selFolder).name) || '') : '';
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
    const stage = cleanText((stageEl && (stageEl.getAttribute('title') || stageEl.textContent)) || '');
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
    const imgCount = tmpDoc.querySelectorAll('img').length;
    const linkCount = tmpDoc.querySelectorAll('a[href]').length;
    const tblCount = tmpDoc.querySelectorAll('table').length;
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
    const baseTag = `<base href="${escapeHtml(window.location.origin)}/" target="_blank" />`;

    const previewHtml = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
${baseTag}
<title>${escapeHtml(artId ? `${artId} · ${artTitle}` : artTitle)} — eView</title>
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
  @media print{html,body,body.is-split-body{display:block !important;height:auto !important;overflow:visible !important;background:#ffffff !important;}.pv-sticky,.pv-lb,.pv-code-wrap,.pv-split-bar{display:none !important;}.pv-wrap,.pv-wrap.is-split{display:block !important;height:auto !important;padding:0 !important;overflow:visible !important;background:#ffffff !important;}.pv-rend-pane{padding:0 !important;overflow:visible !important;height:auto !important;background:#ffffff !important;}.pv-card{display:block !important;border:none !important;border-radius:0 !important;box-shadow:none !important;padding:12px 16px !important;max-width:none !important;background:#ffffff !important;}}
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
  var origHtml=${JSON.stringify(bodyHtml || '').replace(/</g, '\\u003c')};
  var currentHtml=origHtml;
  var pvWrap=document.getElementById('pv-wrap');
  var pvSplitBar=document.getElementById('pv-split-bar');
  var pvRendPane=document.getElementById('pv-rend-pane');
  var pvCodeWrap=document.getElementById('pv-code-wrap');
  var pvHtmlEl=document.getElementById('pv-view-html');
  var pvCodeHl=document.getElementById('pv-code-hl');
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
  var syncDirtyUI=function(){
    if(resetBtn)resetBtn.style.display=isDirty?'inline-block':'none';
    if(applyGroup)applyGroup.style.display=isDirty?'inline-flex':'none';
  };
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
  window.addEventListener('beforeunload',function(e){if(isDirty){e.preventDefault();e.returnValue='';}});
  document.addEventListener('keydown',function(e){
    if((e.ctrlKey||e.metaKey)&&(e.key==='s'||e.key==='S')){
      e.preventDefault();
      if(isDirty&&applyBtn&&!applyBtn.disabled)applyBtn.click();
    }
  });
  if(pvHtmlEl){
    pvHtmlEl.value=origFormatted;
    syncCodeEditor();
    pvHtmlEl.addEventListener('scroll',function(){
      if(pvCodeHl){pvCodeHl.scrollTop=pvHtmlEl.scrollTop;pvCodeHl.scrollLeft=pvHtmlEl.scrollLeft;}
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
          var w=window.open('about:blank','_blank');
          if(w){w.document.body.innerHTML='<div style="font-family:system-ui,sans-serif;padding:28px;color:#334155;font-size:14px;line-height:1.5;"><b style="color:#be123c;">Protected eGain Portal File</b><p style="margin:8px 0 0;">This legacy /media-server/v1/asset/ link requires eGain Portal runtime authentication and cannot be opened directly outside eGain Portal. Public /media-server/public/ links open directly in a new tab.</p></div>';}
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
  hydrateRenderedCard();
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
    syncDirtyUI();
    showEditMsg('Reverted to original HTML.','ok');
  });
  if(applyBtn)applyBtn.addEventListener('click',async function(){
    var applyFn=(window.opener&&!window.opener.closed&&(window.opener.__eviewApplyPreviewHtml||window.opener.__epilotApplyPreviewHtml))||null;
    if(typeof applyFn!=='function'){
      showEditMsg('eGain tab is no longer connected. Use Copy HTML and paste into eGain instead.','err');
      return;
    }
    var mode=applyModeEl?applyModeEl.value:'checkin';
    if(inZzzArchive&&mode==='publish'){
      showEditMsg('SAFETY STOP: Publishing inside Zzz Archive is permanently blocked. Switch to Check-In.','err');
      return;
    }
    applyBtn.disabled=true;
    var origLbl=applyBtn.textContent;
    applyBtn.textContent='Applying\u2026';
    try{
      var res=await applyFn(previewNumericId,currentHtml,mode,previewFolderPath,previewArtId,previewArtTitle);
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
      showOrbToast('Popup blocked — allow popups for eGain');
      URL.revokeObjectURL(url);
      return;
    }
    setTimeout(() => { try { URL.revokeObjectURL(url); } catch (_) {} }, 60000);
  }

  // Ultra-smooth pointer-captured drag vs click handling (never drops over iframes!)
  let activePointerId = null;
  let dragged = false;
  let startX = 0;
  let startY = 0;
  let offX = 0;
  let offY = 0;
  let rafPending = false;
  let nextX = orbX;
  let nextY = orbY;

  orb.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    activePointerId = e.pointerId;
    dragged = false;
    startX = e.clientX;
    startY = e.clientY;
    offX = e.clientX - orbX;
    offY = e.clientY - orbY;
    orb.classList.add('is-down');
    document.body.style.userSelect = 'none';
    try { orb.setPointerCapture(e.pointerId); } catch (_) {}
  });

  orb.addEventListener('pointermove', (e) => {
    if (activePointerId === null || e.pointerId !== activePointerId) return;
    if (!dragged && Math.hypot(e.clientX - startX, e.clientY - startY) > 4) {
      dragged = true;
      orb.classList.add('is-dragging');
    }
    if (dragged) {
      nextX = e.clientX - offX;
      nextY = e.clientY - offY;
      if (!rafPending) {
        rafPending = true;
        requestAnimationFrame(() => {
          rafPending = false;
          applyPos(nextX, nextY);
        });
      }
    }
  });

  const finishPointer = (e, cancelled) => {
    if (activePointerId === null || e.pointerId !== activePointerId) return;
    try { if (orb.hasPointerCapture(e.pointerId)) orb.releasePointerCapture(e.pointerId); } catch (_) {}
    activePointerId = null;
    orb.classList.remove('is-down', 'is-dragging');
    document.body.style.userSelect = '';
    if (dragged) {
      applyPos(nextX, nextY);
      try { localStorage.setItem(POS_KEY, JSON.stringify({ x: orbX, y: orbY })); } catch (_) {}
    } else if (!cancelled) {
      openArticlePreview();
    }
  };

  orb.addEventListener('pointerup', (e) => finishPointer(e, false));
  orb.addEventListener('pointercancel', (e) => finishPointer(e, true));

  // ---------- Always-On Keep-Alive (1-min authenticated ping + 15s idle modal auto-dismiss + Web Lock) ----------
  const evApiHeaders = (window.__eviewApiHeaders = window.__eviewApiHeaders || {});
  const evRawFetch = window.__eviewOrigFetch || (window.__eviewOrigFetch = window.fetch.bind(window));
  if (!window.__eviewNetHooked) {
    window.__eviewNetHooked = true;
    const isWs = (u) => {
      const s = String(u || '').trim();
      if (!s) return false;
      if (/^https?:\/\//i.test(s) && !s.startsWith(location.origin + '/')) return false;
      return s.toLowerCase().indexOf('ws/v') >= 0;
    };
    const saveHdr = (k, v) => {
      const lk = String(k || '').trim().toLowerCase();
      if (!lk || lk === 'content-type' || lk === 'content-length' || lk === 'accept' || v == null || v === '') return;
      for (const ek of Object.keys(evApiHeaders)) {
        if (ek.toLowerCase() === lk && ek !== k) delete evApiHeaders[ek];
      }
      evApiHeaders[k] = String(v);
    };
    try {
      const origOpen = XMLHttpRequest.prototype.open;
      const origSet = XMLHttpRequest.prototype.setRequestHeader;
      XMLHttpRequest.prototype.open = function (m, u) { this.__evUrl = String(u || ''); return origOpen.apply(this, arguments); };
      XMLHttpRequest.prototype.setRequestHeader = function (k, v) { if (isWs(this.__evUrl)) saveHdr(k, v); return origSet.apply(this, arguments); };
    } catch (_) {}
  }

  function getEvHeaders() {
    const h = { Accept: 'application/json', 'x-egain-error-message': 'yes' };
    for (const [k, v] of Object.entries(evApiHeaders)) {
      if (v != null && v !== '') h[k] = v;
    }
    try {
      const unq = (v) => String(v || '').trim().replace(/^"+|"+$/g, '');
      const sTok = unq(sessionStorage.getItem('session-sessionToken'));
      const xTok = unq(sessionStorage.getItem('session-xsrfToken'));
      const aTok = unq(sessionStorage.getItem('accessToken'));
      if (sTok && !h['X-egain-session'] && !h['x-egain-session']) h['X-egain-session'] = sTok;
      if (xTok && !h['X-XSRF-TOKEN'] && !h['x-xsrf-token']) h['X-XSRF-TOKEN'] = xTok;
      if (aTok && !h.Authorization && !h.authorization) h.Authorization = /^Bearer\s/i.test(aTok) ? aTok : `Bearer ${aTok}`;
    } catch (_) {}
    return h;
  }

  function dismissEvIdleModal() {
    try {
      const modals = Array.from(document.querySelectorAll('[role="dialog"], [role="alertdialog"], [aria-modal="true"], .modal-dialog, .modal-content, [class*="modal" i], [class*="dialog" i]'));
      for (const m of modals) {
        if (!isElVisible(m)) continue;
        const txt = cleanText(m.textContent || '');
        if (!txt || !/session.*expir|inactiv|timed?\s*out|still\s+there|stay\s+signed\s+in|continue\s+session|extend.*session/i.test(txt)) continue;
        const btns = Array.from(m.querySelectorAll('button, [role="button"], a, input[type="button"]')).filter(isElVisible);
        const stay = btns.find((b) => /^(continue|stay\s*signed\s*in|keep\s*working|extend|yes|ok|resume)$/i.test(cleanText(b.textContent || b.value || '')));
        if (stay) { stay.click(); return true; }
      }
    } catch (_) {}
    return false;
  }

  function pingEvSession() {
    const now = Date.now();
    try {
      const x = 1 + (now % 5);
      document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: x, clientY: x }));
      window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: x, clientY: x }));
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', bubbles: true }));
    } catch (_) {}
    try {
      const fm = window.location.pathname.match(/\/folder\/(\d+)/i);
      const pingUrl = fm
        ? `/system/ws/v20/internal/kb/folder?fetchChildrenCount&parent=${encodeURIComponent(fm[1])}&$pagesize=1&$pagenum=1&$lang=en-us`
        : '/system/ws/v20/internal/kb/folder?$pagesize=1&$pagenum=1&$lang=en-us';
      evRawFetch(pingUrl, { method: 'GET', credentials: 'include', headers: getEvHeaders(), cache: 'no-store' }).catch(() => {});
      evRawFetch('/system/web/apps/kb/work/', { method: 'HEAD', credentials: 'include', cache: 'no-store' }).catch(() => {});
    } catch (_) {}
  }

  let evKaWorker = null;
  let evKaTimer = null;
  let evKaUnlock = null;
  let evKaTicks = 0;

  const stopEvKeepAlive = () => {
    if (evKaWorker) { try { evKaWorker.terminate(); } catch (_) {} evKaWorker = null; }
    if (evKaTimer) { clearInterval(evKaTimer); evKaTimer = null; }
    if (evKaUnlock) { try { evKaUnlock(); } catch (_) {} evKaUnlock = null; }
  };
  window.__eviewStopKeepAlive = stopEvKeepAlive;

  // Start always-on Keep-Alive immediately when eView orb mounts
  try {
    if (navigator.locks && navigator.locks.request) {
      navigator.locks.request('eview-keepalive-tab-lock', () => new Promise((resolve) => { evKaUnlock = resolve; })).catch(() => {});
    }
  } catch (_) {}
  pingEvSession();
  const onEvKaTick = () => {
    dismissEvIdleModal();
    evKaTicks++;
    if (evKaTicks >= 4) {
      evKaTicks = 0;
      pingEvSession();
    }
  };
  try {
    const blob = new Blob(['setInterval(function(){postMessage(1);},15000);'], { type: 'application/javascript' });
    const wUrl = URL.createObjectURL(blob);
    evKaWorker = new Worker(wUrl);
    URL.revokeObjectURL(wUrl);
    evKaWorker.onmessage = onEvKaTick;
  } catch (_) {
    evKaTimer = setInterval(onEvKaTick, 15000);
  }
  orb.title = `eView v${VERSION} · Click to preview · Keep-Alive ON · Right-click to close`;

  orb.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    stopEvKeepAlive();
    orb.remove();
    styleEl.remove();
  });
})();
