/**
 * Trusted-Types-safe renderer script for Antigravity Large File Drop (v1.1.0).
 *
 * - Stages oversized (>10MB general, >1MB text, >20MB audio), directory, Office/archive/data
 *   files (or Shift+Drop files) as native-styled attachment cards at the top of the composer
 *   (matching Antigravity's native PDF/file attachment cards, with removable × button).
 * - Injects the local path reference cleanly ONCE right on send (fixing the Lexical async-paste
 *   double-insertion bug) so the composer never gets cluttered with long file paths.
 * - Visually upgrades `[本地文件引用]` / `[Local file]` lines inside sent user message bubbles
 *   into matching read-only file cards without disturbing React's DOM nodes.
 */

import {
  ALWAYS_PATH_REF_EXTENSIONS,
  AUDIO_EXTENSIONS,
  LIMITS,
  TEXT_EXTENSIONS,
} from './policy.mjs';

export function buildInjectedScript({ version = '1.1.0' } = {}) {
  const cfg = {
    version,
    limits: LIMITS,
    textExts: [...TEXT_EXTENSIONS],
    audioExts: [...AUDIO_EXTENSIONS],
    alwaysPathExts: [...ALWAYS_PATH_REF_EXTENSIONS],
  };

  return `(() => {
  'use strict';

  const CFG = ${JSON.stringify(cfg)};
  const STYLE_ID = 'agy-large-file-drop-style';
  const TOAST_ID = 'agy-large-file-drop-toast';
  const TEXT_EXTS = new Set(CFG.textExts);
  const AUDIO_EXTS = new Set(CFG.audioExts);
  const ALWAYS_PATH_EXTS = new Set(CFG.alwaysPathExts);
  const REF_LINE_RE = /^\\[(?:本地文件引用|Local file)\\]\\s+(.+?)(?:\\s+\\(([^()]+)\\))?\\s*$/;

  if (typeof window.__agyLargeFileDropDispose === 'function') {
    try { window.__agyLargeFileDropDispose(); } catch {}
  }

  let disposed = false;
  let bypassOwnEvent = false;
  let bypassSubmit = false;
  let toastTimer = null;
  let scanScheduled = false;
  let lastPathName = location.pathname;

  // Per-composer staged large files
  const stagedByBox = new WeakMap();
  const activeBoxes = new Set();
  // Short-window dedup against double OS drop/change events
  const recentDrops = new Map();
  // Preserve original text nodes for clean dispose() restoration
  const sentOriginals = new Map();

  function isChineseUI() {
    if (window.__AGY_I18N_CONFIG__ && /^zh/i.test(String(window.__AGY_I18N_CONFIG__.lang || window.__AGY_I18N_CONFIG__.locale || ''))) {
      return true;
    }
    if (document.querySelector('button[aria-label="添加上下文"], button[aria-label="复制"]')) {
      return true;
    }
    return /^zh/i.test(document.documentElement.lang || '');
  }

  function getExt(nameOrPath) {
    const base = String(nameOrPath || '').split(/[\\\\/]/).pop() || '';
    const idx = base.lastIndexOf('.');
    if (idx <= 0 || idx === base.length - 1) return '';
    return base.slice(idx + 1).toLowerCase();
  }

  function getBaseName(p) {
    return String(p || '').split(/[\\\\/]/).pop() || String(p || '');
  }

  function formatBytes(bytes) {
    const n = Number(bytes);
    if (!Number.isFinite(n) || n < 0) return '';
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    if (n < 1024 * 1024 * 1024) return (n / (1024 * 1024)).toFixed(1) + ' MB';
    return (n / (1024 * 1024 * 1024)).toFixed(2) + ' GB';
  }

  function getBadge(ext, isDirectory) {
    if (isDirectory) return { label: 'DIR', color: '#b7791f' };
    const e = String(ext || '').toLowerCase();
    if (e === 'pdf') return { label: 'PDF', color: '#dc4c4c' };
    if (['doc', 'docx', 'pages', 'rtf'].includes(e)) return { label: e.toUpperCase().slice(0, 4), color: '#2b6cb0' };
    if (['xls', 'xlsx', 'xlsm', 'xlsb', 'ods', 'csv', 'tsv', 'numbers'].includes(e)) return { label: e.toUpperCase().slice(0, 4), color: '#2f855a' };
    if (['ppt', 'pptx', 'pptm', 'key'].includes(e)) return { label: e.toUpperCase().slice(0, 4), color: '#c05621' };
    if (['zip', 'tar', 'gz', 'tgz', 'bz2', 'xz', '7z', 'rar'].includes(e)) return { label: e.toUpperCase().slice(0, 4), color: '#6b46c1' };
    if (['npz', 'npy', 'pt', 'pth', 'ckpt', 'safetensors', 'onnx', 'parquet', 'h5', 'hdf5', 'sqlite', 'db'].includes(e)) {
      return { label: e.toUpperCase().slice(0, 4), color: '#0f766e' };
    }
    if (['mp4', 'mov', 'mkv', 'webm', 'avi'].includes(e)) return { label: e.toUpperCase().slice(0, 4), color: '#97266d' };
    if (['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg'].includes(e)) return { label: e.toUpperCase().slice(0, 4), color: '#b83280' };
    if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'tiff', 'svg'].includes(e)) return { label: 'IMG', color: '#3182ce' };
    if (e) return { label: e.toUpperCase().slice(0, 4), color: '#4a5568' };
    return { label: 'FILE', color: '#4a5568' };
  }

  function getLocalPath(file) {
    try {
      if (window.electronNative && typeof window.electronNative.getPathForFile === 'function') {
        const p = window.electronNative.getPathForFile(file);
        if (typeof p === 'string' && p.trim()) return p.trim();
      }
    } catch {}
    try {
      if (file && typeof file.path === 'string' && file.path.trim()) {
        return file.path.trim();
      }
    } catch {}
    return '';
  }

  function classifyFile(file, isDirectory, forcePath) {
    const localPath = getLocalPath(file);
    if (!localPath) return { convert: false, localPath: '', reason: 'no_local_path' };
    if (forcePath) return { convert: true, localPath, reason: 'shift_force_path' };
    if (isDirectory) return { convert: true, localPath, reason: 'directory' };

    const ext = getExt(file.name || localPath);
    const mime = String(file.type || '').toLowerCase();
    const size = Number(file.size) || 0;

    if (ALWAYS_PATH_EXTS.has(ext)) return { convert: true, localPath, reason: 'non_inline_format' };
    if (TEXT_EXTS.has(ext) || mime.startsWith('text/')) {
      return size > CFG.limits.textBytes
        ? { convert: true, localPath, reason: 'exceeds_1mb_text_limit' }
        : { convert: false, localPath, reason: 'native_small_text' };
    }
    if (AUDIO_EXTS.has(ext) || mime.startsWith('audio/')) {
      return size > CFG.limits.audioBytes
        ? { convert: true, localPath, reason: 'exceeds_20mb_audio_limit' }
        : { convert: false, localPath, reason: 'native_audio' };
    }
    if (size > CFG.limits.defaultBytes) {
      return { convert: true, localPath, reason: 'exceeds_10mb_limit' };
    }
    return { convert: false, localPath, reason: 'native_inline' };
  }

  // ---------- Native Card Styles ----------
  function ensureStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = [
      '/* Antigravity Large File Drop v' + CFG.version + ' */',
      '[data-agy-lfd-tray="1"] {',
      '  display: flex;',
      '  flex-wrap: wrap;',
      '  align-items: center;',
      '  gap: 8px;',
      '  padding: 10px 12px 9px 12px;',
      '  border-bottom: 1px solid var(--border, rgba(0, 0, 0, 0.12));',
      '}',
      '.agy-lfd-card {',
      '  position: relative;',
      '  display: inline-flex;',
      '  align-items: center;',
      '  gap: 8px;',
      '  max-width: 235px;',
      '  min-height: 40px;',
      '  padding: 6px 12px 6px 8px;',
      '  border-radius: 12px;',
      '  border: 1px solid var(--border, rgba(0, 0, 0, 0.22));',
      '  background: var(--secondary, rgba(0, 0, 0, 0.035));',
      '  color: var(--foreground, #1f1e1d);',
      '  font-size: 13px;',
      '  line-height: 1.25;',
      '  box-sizing: border-box;',
      '  user-select: none;',
      '  transition: background-color 120ms ease, border-color 120ms ease;',
      '}',
      '.agy-lfd-card:hover {',
      '  border-color: var(--foreground, rgba(0, 0, 0, 0.38));',
      '}',
      '.agy-lfd-badge {',
      '  flex-shrink: 0;',
      '  display: inline-flex;',
      '  align-items: center;',
      '  justify-content: center;',
      '  min-width: 34px;',
      '  height: 22px;',
      '  padding: 0 5px;',
      '  border-radius: 6px;',
      '  color: #ffffff;',
      '  font-size: 10px;',
      '  font-weight: 700;',
      '  letter-spacing: 0.03em;',
      '  font-family: ui-sans-serif, -apple-system, BlinkMacSystemFont, sans-serif;',
      '}',
      '.agy-lfd-info {',
      '  display: flex;',
      '  flex-direction: column;',
      '  min-width: 0;',
      '  gap: 1px;',
      '}',
      '.agy-lfd-name {',
      '  font-size: 13px;',
      '  font-weight: 500;',
      '  white-space: nowrap;',
      '  overflow: hidden;',
      '  text-overflow: ellipsis;',
      '}',
      '.agy-lfd-meta {',
      '  font-size: 11px;',
      '  opacity: 0.65;',
      '  white-space: nowrap;',
      '  overflow: hidden;',
      '  text-overflow: ellipsis;',
      '}',
      '.agy-lfd-remove {',
      '  position: absolute;',
      '  top: -6px;',
      '  right: -6px;',
      '  width: 19px;',
      '  height: 19px;',
      '  padding: 0;',
      '  border-radius: 9999px;',
      '  border: 1px solid var(--border, rgba(0, 0, 0, 0.2));',
      '  background: var(--background, #fcfcfb);',
      '  color: var(--foreground, #1f1e1d);',
      '  display: inline-flex;',
      '  align-items: center;',
      '  justify-content: center;',
      '  font-size: 13px;',
      '  line-height: 1;',
      '  cursor: pointer;',
      '  opacity: 0.85;',
      '  transition: opacity 100ms ease, transform 100ms ease;',
      '}',
      '.agy-lfd-remove:hover {',
      '  opacity: 1;',
      '  transform: scale(1.06);',
      '}',
      '[data-agy-lfd-sent-tray="1"] {',
      '  display: flex;',
      '  flex-wrap: wrap;',
      '  gap: 6px;',
      '  margin-bottom: 6px;',
      '}',
      '[data-agy-lfd-sent-tray="1"] .agy-lfd-card {',
      '  min-height: 36px;',
      '  padding: 5px 10px 5px 7px;',
      '  max-width: 260px;',
      '  cursor: pointer;',
      '}',
      '#' + TOAST_ID + ' {',
      '  position: fixed;',
      '  right: 20px;',
      '  bottom: 64px;',
      '  z-index: 99999;',
      '  max-width: 420px;',
      '  padding: 8px 12px;',
      '  border-radius: 10px;',
      '  font-size: 12.5px;',
      '  line-height: 1.4;',
      '  background: var(--background, #fcfcfb);',
      '  color: var(--foreground, #1f1e1d);',
      '  border: 1px solid var(--border, rgba(0, 0, 0, 0.16));',
      '  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.14);',
      '  opacity: 0;',
      '  transform: translateY(6px);',
      '  transition: opacity 150ms ease, transform 150ms ease;',
      '  pointer-events: none;',
      '}',
      '#' + TOAST_ID + '[data-open="1"] {',
      '  opacity: 1;',
      '  transform: translateY(0);',
      '}',
    ].join('\\n');
    (document.head || document.documentElement).appendChild(style);
  }

  function showToast(text, durationMs = 3400) {
    ensureStyles();
    let el = document.getElementById(TOAST_ID);
    if (!el) {
      el = document.createElement('div');
      el.id = TOAST_ID;
      el.setAttribute('data-agy-large-file-drop', '1');
      el.setAttribute('role', 'status');
      document.body.appendChild(el);
    }
    el.textContent = text;
    el.setAttribute('data-open', '1');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      if (el) el.setAttribute('data-open', '0');
    }, durationMs);
  }

  function createCardEl(item, onRemove) {
    const zh = isChineseUI();
    const badgeInfo = getBadge(item.ext || getExt(item.name || item.localPath), item.isDirectory);

    const card = document.createElement('div');
    card.className = 'agy-lfd-card';
    card.setAttribute('data-agy-large-file-drop', '1');
    const sizeText = item.meta || (item.isDirectory ? (zh ? '目录' : 'folder') : formatBytes(item.size));
    card.title = (sizeText ? sizeText + ' · ' : '') + item.localPath;

    const badge = document.createElement('span');
    badge.className = 'agy-lfd-badge';
    badge.style.backgroundColor = badgeInfo.color;
    badge.textContent = badgeInfo.label;
    card.appendChild(badge);

    const info = document.createElement('div');
    info.className = 'agy-lfd-info';

    const nameEl = document.createElement('span');
    nameEl.className = 'agy-lfd-name';
    nameEl.textContent = item.name || getBaseName(item.localPath);
    info.appendChild(nameEl);

    if (sizeText) {
      const metaEl = document.createElement('span');
      metaEl.className = 'agy-lfd-meta';
      metaEl.textContent = sizeText + (zh ? ' · 本地引用' : ' · Local ref');
      info.appendChild(metaEl);
    }
    card.appendChild(info);

    if (typeof onRemove === 'function') {
      const rm = document.createElement('button');
      rm.type = 'button';
      rm.className = 'agy-lfd-remove';
      rm.setAttribute('aria-label', zh ? '移除附件' : 'Remove attachment');
      rm.textContent = '×';
      rm.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        onRemove(item);
      });
      card.appendChild(rm);
    } else {
      card.addEventListener('click', () => {
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(item.localPath);
            showToast(zh ? '已复制本地路径：' + item.name : 'Copied local path: ' + item.name, 2200);
          }
        } catch {}
      });
    }

    return card;
  }

  // ---------- Composer Card Tray Management ----------
  function getStaged(box) {
    let list = stagedByBox.get(box);
    if (!list) {
      list = [];
      stagedByBox.set(box, list);
    }
    return list;
  }

  function findComposerInnerHost(box) {
    const surface = box.querySelector('.surface-composer');
    if (surface && surface.firstElementChild) return surface.firstElementChild;
    return surface || box;
  }

  function renderComposerTray(box) {
    ensureStyles();
    const list = getStaged(box);
    let tray = box.querySelector('[data-agy-lfd-tray="1"]');

    if (!list.length) {
      if (tray) tray.remove();
      activeBoxes.delete(box);
      return;
    }

    activeBoxes.add(box);
    if (!tray) {
      tray = document.createElement('div');
      tray.setAttribute('data-agy-lfd-tray', '1');
      tray.setAttribute('data-agy-large-file-drop', '1');
      const host = findComposerInnerHost(box);
      host.insertBefore(tray, host.firstChild);
    }
    while (tray.firstChild) tray.removeChild(tray.firstChild);

    for (const item of list) {
      tray.appendChild(
        createCardEl(item, (target) => {
          const cur = getStaged(box);
          const idx = cur.indexOf(target);
          if (idx >= 0) cur.splice(idx, 1);
          renderComposerTray(box);
        })
      );
    }
  }

  function stageItems(box, converted) {
    const list = getStaged(box);
    const now = Date.now();
    // Clean expired dedup entries
    for (const [k, ts] of recentDrops) {
      if (now - ts > 600) recentDrops.delete(k);
    }
    let added = 0;
    for (const it of converted) {
      const dedupKey = it.localPath;
      if (recentDrops.has(dedupKey)) continue;
      recentDrops.set(dedupKey, now);
      if (list.some((x) => x.localPath === it.localPath)) continue;
      list.push(it);
      added++;
    }
    renderComposerTray(box);
    return added;
  }

  function findActiveComposerBox(eventTarget) {
    if (eventTarget instanceof Element) {
      const direct = eventTarget.closest('[data-testid="agent-input-box"]');
      if (direct) return direct;
      const convView = eventTarget.closest('[data-testid="conversation-view"]');
      if (convView) {
        const inView = convView.querySelector('[data-testid="agent-input-box"]');
        if (inView) return inView;
      }
    }
    const active = document.activeElement instanceof Element ? document.activeElement.closest('[data-testid="agent-input-box"]') : null;
    if (active) return active;
    return document.querySelector('[data-testid="agent-input-box"]');
  }

  function isInChatDropScope(eventTarget) {
    if (!(eventTarget instanceof Element)) return true;
    if (eventTarget.closest('[data-testid="conversation-list-sidebar"]')) return false;
    if (eventTarget.closest('.monaco-editor')) return false;
    if (eventTarget.closest('[data-testid="agent-input-box"], [data-testid="conversation-view"]')) return true;
    return Boolean(document.querySelector('[data-testid="agent-input-box"]'));
  }

  // Strictly SINGLE-PATH insertion into Lexical (never fires both paste and execCommand!)
  function insertTextOnce(box, textToInsert) {
    if (!box || !textToInsert) return false;
    const editable = box.querySelector('[contenteditable="true"], textarea');
    if (!editable) return false;

    const existing = (editable.tagName === 'TEXTAREA' ? editable.value : editable.textContent) || '';
    const prefix = existing.trim().length > 0 && !/\\n$/.test(existing) ? '\\n' : '';
    const payload = prefix + textToInsert;

    editable.focus();
    if (editable.tagName === 'TEXTAREA') {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
      const next = existing + payload;
      if (setter) setter.call(editable, next);
      else editable.value = next;
      editable.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    }

    try {
      const sel = window.getSelection();
      if (sel) {
        const range = document.createRange();
        range.selectNodeContents(editable);
        range.collapse(false);
        sel.removeAllRanges();
        sel.addRange(range);
      }
    } catch {}

    bypassOwnEvent = true;
    try {
      if (editable.getAttribute('data-lexical-editor') === 'true') {
        const dt = new DataTransfer();
        dt.setData('text/plain', payload);
        editable.dispatchEvent(
          new ClipboardEvent('paste', {
            bubbles: true,
            cancelable: true,
            clipboardData: dt,
          })
        );
      } else {
        document.execCommand('insertText', false, payload);
      }
    } catch {} finally {
      bypassOwnEvent = false;
    }
    return true;
  }

  function forwardNativeFilesToInput(box, nativeFiles) {
    if (!box || !nativeFiles.length) return;
    const fileInput = box.querySelector('input[type="file"]');
    if (!fileInput) return;
    try {
      const dt = new DataTransfer();
      for (const f of nativeFiles) dt.items.add(f);
      bypassOwnEvent = true;
      fileInput.files = dt.files;
      fileInput.dispatchEvent(new Event('change', { bubbles: true }));
    } catch {} finally {
      bypassOwnEvent = false;
    }
  }

  function dismissDropOverlay(target) {
    try {
      const evt = new DragEvent('dragleave', { bubbles: true, cancelable: true });
      if (target && typeof target.dispatchEvent === 'function') target.dispatchEvent(evt);
      document.body.dispatchEvent(new DragEvent('dragleave', { bubbles: true, cancelable: true }));
    } catch {}
  }

  function formatRefs(items) {
    const zh = isChineseUI();
    const prefix = zh ? '[本地文件引用]' : '[Local file]';
    const dirTag = zh ? '目录' : 'folder';
    return items
      .map((item) => {
        const meta = item.isDirectory ? dirTag : formatBytes(item.size);
        return meta ? prefix + ' ' + item.localPath + ' (' + meta + ')' : prefix + ' ' + item.localPath;
      })
      .join('\\n');
  }

  function partitionFiles(fileList, dataTransferItems, forcePath) {
    const converted = [];
    const nativeFiles = [];
    const files = [...(fileList || [])];
    const items = dataTransferItems ? [...dataTransferItems] : [];

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      let isDirectory = false;
      try {
        const item = items[i];
        if (item && typeof item.webkitGetAsEntry === 'function') {
          const entry = item.webkitGetAsEntry();
          if (entry && entry.isDirectory) isDirectory = true;
        }
      } catch {}
      const info = classifyFile(file, isDirectory, forcePath);
      if (info.convert) {
        converted.push({
          localPath: info.localPath,
          name: file.name || getBaseName(info.localPath),
          ext: isDirectory ? '' : getExt(file.name || info.localPath),
          size: file.size,
          isDirectory,
          reason: info.reason,
        });
      } else {
        nativeFiles.push(file);
      }
    }
    return { converted, nativeFiles };
  }

  // ---------- Flush Staged Cards on Submit (Enter or Send Button) ----------
  function findSendButton(box) {
    const btns = [...box.querySelectorAll('button')];
    for (const b of btns) {
      if (b.getAttribute('data-agy-large-file-drop') === '1') continue;
      const tid = String(b.getAttribute('data-testid') || '');
      const lbl = String(b.getAttribute('aria-label') || '');
      if (/cancel|stop|voice|model|permission/i.test(tid)) continue;
      if (/取消|停止|语音|模型|权限|添加上下文|Add context/i.test(lbl)) continue;
      if (/send|submit/i.test(tid) || /^(发送|Send|提交|Queue|排队)/i.test(lbl) || b.type === 'submit') {
        return b;
      }
    }
    return null;
  }

  function flushAndSubmit(box, preferSendBtn) {
    const list = getStaged(box);
    if (!list.length) return false;
    const items = list.splice(0, list.length);
    renderComposerTray(box);

    insertTextOnce(box, formatRefs(items));

    // Wait for Lexical's async editor.update to flush, then submit natively
    setTimeout(() => {
      if (disposed) return;
      bypassSubmit = true;
      try {
        const sendBtn = findSendButton(box);
        if (preferSendBtn && sendBtn && !sendBtn.disabled) {
          sendBtn.click();
          return;
        }
        if (sendBtn && !sendBtn.disabled) {
          sendBtn.click();
          return;
        }
        const editable = box.querySelector('[contenteditable="true"], textarea');
        if (editable) {
          editable.dispatchEvent(
            new KeyboardEvent('keydown', {
              key: 'Enter',
              code: 'Enter',
              keyCode: 13,
              which: 13,
              bubbles: true,
              cancelable: true,
            })
          );
        }
      } finally {
        setTimeout(() => { bypassSubmit = false; }, 60);
      }
    }, 60);
    return true;
  }

  function onKeyDown(ev) {
    if (disposed || bypassSubmit) return;
    if (ev.key !== 'Enter' || ev.shiftKey || ev.altKey || ev.ctrlKey || ev.metaKey || ev.isComposing) return;
    const target = ev.target instanceof Element ? ev.target : null;
    if (!target) return;
    const box = target.closest('[data-testid="agent-input-box"]');
    if (!box) return;
    if (!getStaged(box).length) return;

    ev.preventDefault();
    ev.stopImmediatePropagation();
    flushAndSubmit(box, false);
  }

  function onPointerDownOrClick(ev) {
    if (disposed || bypassSubmit) return;
    const target = ev.target instanceof Element ? ev.target : null;
    if (!target) return;
    const box = target.closest('[data-testid="agent-input-box"]');
    if (!box || !getStaged(box).length) return;

    // Detect click on Send button (including when Send is still disabled because text box is empty)
    const sendBtn = findSendButton(box);
    if (!sendBtn) return;
    const hitSend =
      target.closest('button') === sendBtn ||
      (() => {
        const r = sendBtn.getBoundingClientRect();
        return r.width > 0 && ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom;
      })();
    if (!hitSend) return;

    ev.preventDefault();
    ev.stopImmediatePropagation();
    if (ev.type === 'pointerdown') {
      flushAndSubmit(box, true);
    }
  }

  // ---------- 1. Drag & Drop ----------
  function onDrop(ev) {
    if (disposed || bypassOwnEvent) return;
    const dt = ev.dataTransfer;
    if (!dt || !dt.files || dt.files.length === 0) return;
    if (!isInChatDropScope(ev.target)) return;

    const { converted, nativeFiles } = partitionFiles(dt.files, dt.items, Boolean(ev.shiftKey));
    if (!converted.length) return;

    const box = findActiveComposerBox(ev.target);
    if (!box) return;

    ev.preventDefault();
    ev.stopImmediatePropagation();
    dismissDropOverlay(ev.target);

    const added = stageItems(box, converted);
    if (nativeFiles.length > 0) {
      setTimeout(() => forwardNativeFilesToInput(box, nativeFiles), 40);
    }
    if (added > 0 && nativeFiles.length > 0) {
      const zh = isChineseUI();
      showToast(
        zh
          ? '已添加 ' + added + ' 个大文件卡片（其余 ' + nativeFiles.length + ' 个小文件走原生附件）'
          : 'Staged ' + added + ' local file card(s) (' + nativeFiles.length + ' small file(s) attached natively)'
      );
    }
  }

  // ---------- 2. Finder Cmd+C / Cmd+V File Paste ----------
  function onPaste(ev) {
    if (disposed || bypassOwnEvent) return;
    const dt = ev.clipboardData;
    if (!dt || !dt.files || dt.files.length === 0) return;

    const box = findActiveComposerBox(ev.target);
    if (!box) return;

    const { converted, nativeFiles } = partitionFiles(dt.files, dt.items, false);
    if (!converted.length) return;

    ev.preventDefault();
    ev.stopImmediatePropagation();

    stageItems(box, converted);
    if (nativeFiles.length > 0) {
      setTimeout(() => forwardNativeFilesToInput(box, nativeFiles), 40);
    }
  }

  // ---------- 3. '+' Context Picker (<input type="file">) ----------
  function onFileInputChange(ev) {
    if (disposed || bypassOwnEvent) return;
    const target = ev.target;
    if (!(target instanceof HTMLInputElement) || target.type !== 'file') return;
    const box = target.closest('[data-testid="agent-input-box"]');
    if (!box || !target.files || target.files.length === 0) return;

    const { converted, nativeFiles } = partitionFiles(target.files, null, false);
    if (!converted.length) return;

    ev.stopImmediatePropagation();
    stageItems(box, converted);
    if (nativeFiles.length > 0) {
      forwardNativeFilesToInput(box, nativeFiles);
    } else {
      try { target.value = ''; } catch {}
    }
  }

  // ---------- 4. Render Read-Only Cards Inside Sent User Messages ----------
  function enhanceSentMessages() {
    if (location.pathname !== lastPathName) {
      lastPathName = location.pathname;
      for (const box of [...activeBoxes]) {
        const list = getStaged(box);
        list.length = 0;
        renderComposerTray(box);
      }
    }

    const contents = document.querySelectorAll('[data-testid="user-message-content"]');
    for (const content of contents) {
      const bubble = content.closest('[data-testid="user-message-bubble"]') || content.parentElement;
      if (!bubble) continue;
      if (bubble.querySelector('[data-agy-lfd-sent-tray="1"]')) continue;

      const textHost = content.querySelector('[data-quotable="true"]') || content;
      const walker = document.createTreeWalker(textHost, NodeFilter.SHOW_TEXT);
      const parsedItems = [];
      const seenPaths = new Set();
      const textUpdates = [];

      let node;
      while ((node = walker.nextNode())) {
        const raw = node.nodeValue || '';
        if (!raw.includes('[本地文件引用]') && !raw.includes('[Local file]')) continue;
        const lines = raw.split(/\\r?\\n/);
        const kept = [];
        let changed = false;
        for (const ln of lines) {
          const m = ln.trim().match(REF_LINE_RE);
          if (m) {
            changed = true;
            const localPath = m[1].trim();
            const meta = (m[2] || '').trim();
            if (!seenPaths.has(localPath)) {
              seenPaths.add(localPath);
              const isDirectory = /^(?:目录|folder)$/i.test(meta);
              const name = getBaseName(localPath);
              parsedItems.push({
                localPath,
                name,
                meta,
                isDirectory,
                ext: isDirectory ? '' : getExt(name),
              });
            }
          } else {
            kept.push(ln);
          }
        }
        if (changed) {
          textUpdates.push({ node, orig: raw, next: kept.join('\\n').replace(/^\\n+|\\n+$/g, '') });
        }
      }

      if (!parsedItems.length) continue;

      ensureStyles();
      for (const u of textUpdates) {
        if (!sentOriginals.has(u.node)) sentOriginals.set(u.node, u.orig);
        u.node.nodeValue = u.next;
      }

      const tray = document.createElement('div');
      tray.setAttribute('data-agy-lfd-sent-tray', '1');
      tray.setAttribute('data-agy-large-file-drop', '1');
      for (const item of parsedItems) {
        tray.appendChild(createCardEl(item, null));
      }
      bubble.insertBefore(tray, content);
    }
  }

  function scheduleScan() {
    if (disposed || scanScheduled) return;
    scanScheduled = true;
    requestAnimationFrame(() => {
      scanScheduled = false;
      if (!disposed) enhanceSentMessages();
    });
  }

  const observer = new MutationObserver(scheduleScan);
  observer.observe(document.documentElement || document.body, { childList: true, subtree: true });

  window.addEventListener('drop', onDrop, true);
  window.addEventListener('paste', onPaste, true);
  document.addEventListener('change', onFileInputChange, true);
  document.addEventListener('keydown', onKeyDown, true);
  document.addEventListener('pointerdown', onPointerDownOrClick, true);
  document.addEventListener('click', onPointerDownOrClick, true);

  ensureStyles();
  enhanceSentMessages();

  window.__AGY_LARGE_FILE_DROP__ = {
    version: CFG.version,
    active: true,
    limits: CFG.limits,
  };

  window.__agyLargeFileDropDispose = () => {
    disposed = true;
    if (toastTimer) clearTimeout(toastTimer);
    observer.disconnect();
    window.removeEventListener('drop', onDrop, true);
    window.removeEventListener('paste', onPaste, true);
    document.removeEventListener('change', onFileInputChange, true);
    document.removeEventListener('keydown', onKeyDown, true);
    document.removeEventListener('pointerdown', onPointerDownOrClick, true);
    document.removeEventListener('click', onPointerDownOrClick, true);
    for (const [node, orig] of sentOriginals) {
      try { if (node && node.isConnected) node.nodeValue = orig; } catch {}
    }
    sentOriginals.clear();
    for (const el of document.querySelectorAll('[data-agy-large-file-drop="1"]')) {
      el.remove();
    }
    const st = document.getElementById(STYLE_ID);
    if (st) st.remove();
  };
})();`;
}
