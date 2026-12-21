(() => {
  'use strict';

  const VERSION = '1.0.0';
  const ORB_ID = 'eview-assistive-orb';
  const POS_KEY = 'eview_orb_pos_v1';

  // Toggle off if already mounted on the page
  const existing = document.getElementById(ORB_ID);
  if (existing) {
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
    #${ORB_ID}{position:fixed;z-index:2147483645;width:46px;height:46px;border-radius:999px;background:linear-gradient(135deg,#1e3a8a 0%,#2563eb 100%);border:1.5px solid rgba(255,255,255,0.34);box-shadow:0 10px 26px rgba(30,58,138,0.38),0 2px 6px rgba(15,23,42,0.18);display:flex;align-items:center;justify-content:center;cursor:pointer;user-select:none;touch-action:none;transition:transform 0.16s cubic-bezier(.22,.61,.36,1),box-shadow 0.16s ease,opacity 0.16s ease;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif;}
    #${ORB_ID}:hover{transform:scale(1.07);box-shadow:0 12px 30px rgba(37,99,235,0.48),0 3px 8px rgba(15,23,42,0.2);}
    #${ORB_ID}.is-dragging{transform:scale(1.04);cursor:grabbing;transition:none;opacity:0.92;}
    #${ORB_ID} .ev-eye{width:21px;height:21px;color:#ffffff;pointer-events:none;flex-shrink:0;}
    #${ORB_ID} .ev-x{position:absolute;top:-5px;right:-5px;width:18px;height:18px;border-radius:999px;background:#0f172a;color:#ffffff;border:1.5px solid #ffffff;font-size:11px;font-weight:700;line-height:1;display:flex;align-items:center;justify-content:center;cursor:pointer;opacity:0;transform:scale(0.8);transition:opacity 0.14s ease,transform 0.14s ease,background 0.12s ease;padding:0;box-shadow:0 2px 6px rgba(15,23,42,0.28);}
    #${ORB_ID}:hover .ev-x{opacity:1;transform:scale(1);}
    #${ORB_ID} .ev-x:hover{background:#dc2626;}
    #${ORB_ID} .ev-toast{position:absolute;top:50%;transform:translateY(-50%);background:#0f172a;color:#f8fafc;font-size:11.5px;font-weight:600;padding:6px 11px;border-radius:8px;white-space:nowrap;box-shadow:0 8px 20px rgba(15,23,42,0.28);pointer-events:none;opacity:0;transition:opacity 0.18s ease;}
    #${ORB_ID} .ev-toast.show{opacity:1;}
    #${ORB_ID} .ev-toast.left{right:54px;}
    #${ORB_ID} .ev-toast.right{left:54px;}
  `;
  document.head.appendChild(styleEl);

  const orb = document.createElement('div');
  orb.id = ORB_ID;
  orb.title = `eView v${VERSION} — Click to preview article · Drag to move`;
  orb.innerHTML = `
    <svg class="ev-eye" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7z"/><circle cx="12" cy="12" r="3"/></svg>
    <button type="button" class="ev-x" title="Hide eView" aria-label="Hide eView">&times;</button>
    <div class="ev-toast left"></div>
  `;
  document.body.appendChild(orb);

  const closeBtn = orb.querySelector('.ev-x');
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
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2400);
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

  function applyPos(x, y) {
    const p = clampPos(x, y);
    orb.style.left = `${p.x}px`;
    orb.style.top = `${p.y}px`;
    return p;
  }

  // Restore saved position or default bottom-right
  let initX = window.innerWidth - 68;
  let initY = window.innerHeight - 86;
  try {
    const raw = localStorage.getItem(POS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (typeof parsed.x === 'number' && typeof parsed.y === 'number') {
        initX = parsed.x;
        initY = parsed.y;
      }
    }
  } catch (_) {}
  applyPos(initX, initY);

  window.addEventListener('resize', () => {
    const r = orb.getBoundingClientRect();
    applyPos(r.left, r.top);
  });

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
    const plainText = (tmpDoc.body ? tmpDoc.body.innerText || tmpDoc.body.textContent || '' : '').replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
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
  .pv-sticky{position:sticky;top:0;z-index:20;background:#ffffff;box-shadow:0 1px 3px rgba(15,23,42,0.05);}
  .pv-head{padding:6px 20px;background:#ffffff;border-bottom:1px solid #e2e8f0;display:flex;justify-content:space-between;align-items:center;gap:12px;min-width:0;}
  .pv-title-wrap{display:flex;align-items:center;gap:7px;min-width:0;flex:1;}
  .pv-title-txt{margin:0;font-size:14px;font-weight:700;line-height:1.2;color:#0f172a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0;}
  .pv-bc{font-size:10.5px;color:#64748b;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:45%;flex-shrink:1;text-align:right;}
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
  .pv-pdf{background:#b91c1c;color:#ffffff;border:1px solid #b91c1c;border-radius:6px;padding:3.5px 10px;font-size:11px;font-weight:700;cursor:pointer;flex-shrink:0;white-space:nowrap;}
  .pv-pdf:hover{background:#991b1b;border-color:#991b1b;}
  .pv-open{background:#2563eb;color:#ffffff;border:1px solid #2563eb;border-radius:6px;padding:3.5px 10px;font-size:11px;font-weight:600;cursor:pointer;flex-shrink:0;white-space:nowrap;text-decoration:none;display:inline-flex;align-items:center;gap:4px;}
  .pv-open:hover{background:#1d4ed8;border-color:#1d4ed8;}
  .pv-details{background:#f8fafc;border-bottom:1px solid #e2e8f0;padding:10px 20px;display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:8px 14px;font-size:11.5px;color:#0f172a;}
  .pv-details b{display:block;font-size:10px;font-weight:600;text-transform:uppercase;letter-spacing:0.03em;color:#64748b;margin-bottom:2px;}
  .pv-wrap{padding:18px 22px 44px;}
  .pv-card{max-width:960px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:10px;box-shadow:0 8px 28px rgba(15,23,42,0.09);padding:32px 40px;font-size:14.5px;line-height:1.65;overflow:hidden;}
  .pv-raw{max-width:960px;margin:0 auto;background:#ffffff;color:#0f172a;border:1px solid #e2e8f0;border-radius:10px;box-shadow:0 4px 16px rgba(15,23,42,0.06);padding:16px 20px;overflow-x:auto;font-size:12px;line-height:1.55;white-space:pre;tab-size:2;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;display:none;}
  .pv-raw.wrap{white-space:pre-wrap;word-break:break-word;}
  #custom-article-div{max-width:100%;}
  .overview{margin-bottom:22px;}
  .overview .intro{font-size:15px;line-height:1.65;color:#111827;}
  .overview .intro::first-letter{font-size:23px;font-weight:800;color:#111827;line-height:1;}
  .section{border-top:2px dotted #333333;padding-top:14px;margin-top:24px;}
  .section:first-child{border-top:none;padding-top:0;margin-top:0;}
  .pv-card h1{font-size:18px;font-weight:800;text-transform:uppercase;letter-spacing:0.02em;color:#1f2937;margin:0 0 14px;}
  .pv-card h2{font-size:15.5px;font-weight:800;text-transform:uppercase;letter-spacing:0.02em;color:#222222;margin:0 0 14px;}
  .pv-card h3{font-size:13.5px;font-weight:800;text-transform:uppercase;letter-spacing:0.02em;color:#222222;margin:22px 0 10px;}
  .pv-card h4{font-size:13px;font-weight:700;color:#1f2937;margin:16px 0 8px;}
  .subsection{margin-top:18px;}
  p{margin:0 0 12px;}
  ol,ul{margin:8px 0 14px;padding-left:26px;}
  li{margin:6px 0;line-height:1.6;}
  em,i{font-style:italic;}
  img{max-width:100%;height:auto;border-radius:4px;}
  .tko-tbl-wrap{width:100%;max-width:100%;overflow-x:auto;margin:14px 0;}
  table{border-collapse:collapse;width:100%;max-width:100%;margin:0;font-size:13px;table-layout:auto;}
  td,th{border:1px solid #cbd5e1;padding:7px 9px;vertical-align:top;text-align:left;overflow-wrap:break-word;word-break:break-word;}
  td[align="center"],th[align="center"]{text-align:center;}
  th{background:#3d3d3d;color:#ffffff;font-weight:700;}
  tr:nth-child(even) td{background:#f8fafc;}
  .quick-box{background:#f8fafc;border:1px solid #cbd5e1;border-left:3px solid #3d3d3d;border-radius:6px;padding:10px 14px;margin:14px 0;}
  .quick-box .label{font-weight:700;font-size:12.5px;text-transform:uppercase;letter-spacing:0.03em;color:#334155;margin-bottom:6px;}
  .ref-target{display:none;}
  .ref-target.is-open{display:block;margin:10px 0 14px;padding:10px 12px;background:#f8fafc;border:1px solid #cbd5e1;border-radius:8px;}
  .ref-modal,.ref-dynamic{color:#111827;border-bottom:1.5px dotted #64748b;cursor:pointer;display:inline;padding-bottom:1px;transition:color 0.12s,border-color 0.12s;}
  .ref-modal:hover,.ref-dynamic:hover{color:#2563eb;border-bottom-color:#2563eb;}
  .ref-modal::after{content:"";display:inline-block;width:12px;height:12px;margin-left:4px;vertical-align:-1px;background:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23475569' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Crect x='9' y='9' width='13' height='13' rx='2'/%3E%3Cpath d='M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1'/%3E%3C/svg%3E") no-repeat center/contain;}
  .ref-dynamic::after{content:"";display:inline-block;width:11px;height:11px;margin-left:4px;vertical-align:-1px;transition:transform 0.15s;background:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23475569' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E") no-repeat center/contain;}
  .ref-dynamic.is-open::after{transform:rotate(180deg);}
  .tko-box{border:1.5px solid #333333;margin:16px 0;background:#ffffff;}
  .tko-box-hdr{background:#3d3d3d;color:#ffffff;font-weight:700;font-size:13.5px;padding:6px 12px;letter-spacing:0.01em;}
  .tko-box-body{padding:10px 12px;color:#111827;line-height:1.6;}
  .tko-box.is-caution{border-color:#b45309;}.tko-box.is-caution .tko-box-hdr{background:#d97706;}
  .tko-box.is-warning,.tko-box.is-danger{border-color:#b91c1c;}.tko-box.is-warning .tko-box-hdr,.tko-box.is-danger .tko-box-hdr{background:#dc2626;}
  .tko-box.is-important{border-color:#1d4ed8;}.tko-box.is-important .tko-box-hdr{background:#2563eb;}
  .pv-lb{position:fixed;inset:0;background:rgba(15,23,42,0.68);backdrop-filter:blur(2px);display:none;align-items:center;justify-content:center;padding:24px;z-index:99999;}
  .pv-lb.open{display:flex;}
  .pv-lb-card{background:#ffffff;border-radius:12px;max-width:min(92vw,960px);max-height:88vh;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 24px 60px rgba(15,23,42,0.35);border:1px solid #cbd5e1;}
  .pv-lb-top{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:10px 14px;border-bottom:1px solid #e2e8f0;background:#f8fafc;font-weight:700;font-size:13px;color:#0f172a;}
  .pv-lb-x{border:1px solid #cbd5e1;background:#ffffff;color:#334155;border-radius:7px;width:28px;height:28px;cursor:pointer;font-size:16px;line-height:1;}
  .pv-lb-body{padding:16px;overflow:auto;text-align:center;background:#ffffff;}
  .pv-lb-body img{max-width:100%;max-height:74vh;height:auto;border-radius:6px;}
  @media print{.pv-sticky,.pv-lb,.pv-raw{display:none !important;}.pv-wrap{padding:0;}.pv-card{display:block !important;border:none;box-shadow:none;padding:12px 16px;max-width:none;}.ref-target{display:block;margin:10px 0;}}
</style>
</head>
<body>
<div class="pv-sticky">
  <div class="pv-head">
    <div class="pv-title-wrap">
      <h2 class="pv-title-txt" title="${escapeHtml(artTitle)}">${escapeHtml(artTitle)}</h2>
      ${artId ? `<span class="pv-pill pv-pill-id">${escapeHtml(artId)}</span>` : ''}
      ${stage ? `<span class="pv-pill pv-pill-stage">${escapeHtml(stage)}</span>` : ''}
    </div>
    ${folderPath ? `<div class="pv-bc" title="${escapeHtml(folderPath)}">${escapeHtml(folderPath)}</div>` : ''}
  </div>
  ${detailsHtml}
  <div class="pv-bar">
    <div class="pv-vtabs">
      <button type="button" class="pv-vtab active" data-v="rendered">Rendered</button>
      <button type="button" class="pv-vtab" data-v="text">Plain Text</button>
      <button type="button" class="pv-vtab" data-v="html">Raw HTML</button>
    </div>
    <div class="pv-acts">
      <button type="button" class="pv-btn" id="pv-btn-props">Properties</button>
      <button type="button" class="pv-btn" id="pv-btn-copy-html">Copy HTML</button>
      <button type="button" class="pv-pdf" id="pv-btn-pdf">Download PDF</button>
      ${articleUrl ? `<a class="pv-open" href="${escapeHtml(articleUrl)}" target="_blank" rel="noopener">Open in eGain &#8599;</a>` : ''}
    </div>
  </div>
</div>
<div class="pv-wrap">
  <div class="pv-card" id="pv-view-rendered">${bodyHtml}</div>
  <pre class="pv-raw wrap" id="pv-view-text"></pre>
  <pre class="pv-raw" id="pv-view-html"></pre>
</div>
<div id="pv-lb" class="pv-lb"><div class="pv-lb-card"><div class="pv-lb-top"><span id="pv-lb-t"></span><button type="button" class="pv-lb-x" aria-label="Close">&times;</button></div><div class="pv-lb-body" id="pv-lb-b"></div></div></div>
<${'script'}>
(function(){
  var rawTextFallback=${JSON.stringify(plainText || '(empty)').replace(/</g, '\\u003c')};
  var rawHtml=${JSON.stringify(bodyHtml || '').replace(/</g, '\\u003c')};
  var pvTxtEl=document.getElementById('pv-view-text');
  var pvHtmlEl=document.getElementById('pv-view-html');
  var pvRendEl=document.getElementById('pv-view-rendered');
  var formatHtml=function(html){
    if(!html||!String(html).trim())return '(empty)';
    var voidTags={area:1,base:1,br:1,col:1,embed:1,hr:1,img:1,input:1,link:1,meta:1,param:1,source:1,track:1,wbr:1};
    var inlineTags={a:1,abbr:1,b:1,bdi:1,bdo:1,cite:1,code:1,em:1,i:1,kbd:1,mark:1,q:1,s:1,small:1,span:1,strong:1,sub:1,sup:1,u:1,var:1};
    var tokens=String(html).replace(/\\r\\n?/g,'\\n').replace(/>\\s+</g,'><').match(/(?:<[^>]+>|[^<]+)/g)||[];
    var indent=0,out=[],pad=function(n){return '  '.repeat(Math.max(0,n));};
    for(var i=0;i<tokens.length;i++){
      var tk=tokens[i];
      if(tk.indexOf('<'+'!--')===0){out.push(pad(indent)+tk);}
      else if(tk.indexOf('<'+'/')===0){
        var m=tk.match(/^<\\/([a-zA-Z0-9-]+)/);var tag=m?m[1].toLowerCase():'';
        if(inlineTags[tag]&&out.length){out[out.length-1]+=tk;}
        else{indent=Math.max(0,indent-1);out.push(pad(indent)+tk);}
      }else if(tk.charAt(0)==='<'){
        var m2=tk.match(/^<([a-zA-Z0-9-]+)/);var tag2=m2?m2[1].toLowerCase():'';
        var selfClose=/\\/>$/.test(tk)||!!voidTags[tag2];
        var next=tokens[i+1]||'',next2=tokens[i+2]||'';
        if(!selfClose&&next.charAt(0)!=='<'&&next2.toLowerCase()==='<'+'/'+tag2+'>'&&next.trim().length<=90){
          if(inlineTags[tag2]&&out.length)out[out.length-1]+=tk+next.trim()+next2;
          else out.push(pad(indent)+tk+next.trim()+next2);
          i+=2;continue;
        }
        if(inlineTags[tag2]&&out.length){out[out.length-1]+=tk;}
        else{out.push(pad(indent)+tk);if(!selfClose)indent++;}
      }else{
        var txt=tk.replace(/\\s+/g,' ').trim();if(!txt)continue;
        if(out.length&&/<(a|b|em|i|span|strong|sub|sup|u|code|small)\\b[^>]*>$/i.test(out[out.length-1]))out[out.length-1]+=txt;
        else out.push(pad(indent)+txt);
      }
    }
    return out.join('\\n');
  };
  document.querySelectorAll('.note,.caution,.warning,.danger,.important').forEach(function(el){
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
  var rawText=(pvRendEl?(pvRendEl.innerText||''):'').replace(/\\r\\n/g,'\\n').replace(/\\n{3,}/g,'\\n\\n').trim()||rawTextFallback;
  if(pvTxtEl)pvTxtEl.textContent=rawText;
  if(pvHtmlEl)pvHtmlEl.textContent=formatHtml(rawHtml);
  document.querySelectorAll('.pv-vtab').forEach(function(b){
    b.addEventListener('click',function(){
      var v=b.getAttribute('data-v');
      document.querySelectorAll('.pv-vtab').forEach(function(x){x.classList.toggle('active',x===b);});
      if(pvRendEl)pvRendEl.style.display=v==='rendered'?'block':'none';
      if(pvTxtEl)pvTxtEl.style.display=v==='text'?'block':'none';
      if(pvHtmlEl)pvHtmlEl.style.display=v==='html'?'block':'none';
    });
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
    var orig=btn.getAttribute('data-orig')||btn.textContent;
    btn.setAttribute('data-orig',orig);
    var ok=function(){
      btn.textContent='\u2713 Copied!';
      btn.style.background='#ecfdf5';
      btn.style.color='#047857';
      btn.style.borderColor='#6ee7b7';
      clearTimeout(btn._ct);
      btn._ct=setTimeout(function(){btn.textContent=orig;btn.style.background='';btn.style.color='';btn.style.borderColor='';},1400);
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
  if(cHtml)cHtml.addEventListener('click',function(){copyWithFlash(rawHtml,cHtml);});
  var pdfBtn=document.getElementById('pv-btn-pdf');
  if(pdfBtn)pdfBtn.addEventListener('click',function(){window.print();});
  var lb=document.getElementById('pv-lb');
  var closeLb=function(){lb.classList.remove('open');};
  lb.addEventListener('click',function(e){if(e.target===lb||e.target.classList.contains('pv-lb-x'))closeLb();});
  document.addEventListener('keydown',function(e){if(e.key==='Escape')closeLb();});
  var openLb=function(t,h){document.getElementById('pv-lb-t').textContent=t||'Figure';document.getElementById('pv-lb-b').innerHTML=h||'';lb.classList.add('open');};
  document.querySelectorAll('.pv-card table').forEach(function(tb){if(tb.parentElement&&tb.parentElement.classList.contains('tko-tbl-wrap'))return;var w=document.createElement('div');w.className='tko-tbl-wrap';tb.parentNode.insertBefore(w,tb);w.appendChild(tb);});
  var targets=Array.from(document.querySelectorAll('.ref-target'));
  var findTarget=function(el,idx){
    var sib=el.nextElementSibling;while(sib){if(sib.classList&&sib.classList.contains('ref-target'))return sib;if(sib.classList&&(sib.classList.contains('ref-modal')||sib.classList.contains('ref-dynamic')))break;sib=sib.nextElementSibling;}
    var cur=el.parentElement;
    if(cur){var ps=cur.nextElementSibling;while(ps){if(ps.classList&&ps.classList.contains('ref-target'))return ps;if(ps.querySelector&&ps.querySelector('.ref-modal,.ref-dynamic'))break;ps=ps.nextElementSibling;}}
    return targets[idx]||targets[0]||null;
  };
  Array.from(document.querySelectorAll('.ref-modal,.ref-dynamic')).forEach(function(m,idx){
    if(m.classList.contains('ref-dynamic')){
      m.title='Click to expand/collapse figure';
      m.addEventListener('click',function(){var t=findTarget(m,idx);if(!t)return;var open=t.classList.toggle('is-open');m.classList.toggle('is-open',open);});
    }else{
      m.title='Click to view figure';
      m.addEventListener('click',function(){var t=findTarget(m,idx);if(t)openLb(m.textContent.trim()||'Figure',t.innerHTML);});
    }
  });
  document.querySelectorAll('.pv-card img').forEach(function(im){
    if(im.closest('.ref-target'))return;
    im.style.cursor='zoom-in';
    im.title=im.alt||'Click to enlarge';
    im.addEventListener('click',function(){openLb(im.alt||'Figure',im.outerHTML);});
  });
  document.querySelectorAll('.pv-card a[href]').forEach(function(a){
    var href=a.getAttribute('href')||'';
    if(!href||href.startsWith('#')||href.startsWith('javascript:'))return;
    a.setAttribute('target','_blank');
    a.setAttribute('rel','noopener');
    if(/\\/media-server\\/v1\\/asset\\//i.test(href)){
      a.addEventListener('click',function(e){
        e.preventDefault();
        var w=window.open('about:blank','_blank');
        if(w){w.document.body.innerHTML='<div style="font-family:system-ui,sans-serif;padding:28px;color:#334155;font-size:14px;line-height:1.5;"><b style="color:#be123c;">Protected eGain Portal File</b><p style="margin:8px 0 0;">This legacy /media-server/v1/asset/ link requires eGain Portal runtime authentication and cannot be opened directly outside eGain Portal. Public /media-server/public/ links open directly in a new tab.</p></div>';}
      });
    }
  });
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

  // Drag vs click handling
  let down = false;
  let dragged = false;
  let startX = 0;
  let startY = 0;
  let offX = 0;
  let offY = 0;

  closeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    orb.remove();
    styleEl.remove();
  });

  orb.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || e.target.closest('.ev-x')) return;
    e.preventDefault();
    down = true;
    dragged = false;
    const r = orb.getBoundingClientRect();
    startX = e.clientX;
    startY = e.clientY;
    offX = e.clientX - r.left;
    offY = e.clientY - r.top;
  });

  window.addEventListener('mousemove', (e) => {
    if (!down) return;
    if (!dragged && Math.hypot(e.clientX - startX, e.clientY - startY) > 5) {
      dragged = true;
      orb.classList.add('is-dragging');
    }
    if (dragged) {
      applyPos(e.clientX - offX, e.clientY - offY);
    }
  });

  window.addEventListener('mouseup', () => {
    if (!down) return;
    down = false;
    if (dragged) {
      orb.classList.remove('is-dragging');
      const r = orb.getBoundingClientRect();
      try { localStorage.setItem(POS_KEY, JSON.stringify({ x: Math.round(r.left), y: Math.round(r.top) })); } catch (_) {}
    } else {
      openArticlePreview();
    }
  });
})();
