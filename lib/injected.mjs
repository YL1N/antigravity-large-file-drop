/**
 * Trusted-Types-safe renderer script for Antigravity Large File Drop.
 *
 * Intercepts drag-and-drop, Finder file paste, and composer file-picker selection
 * ONLY when files exceed Antigravity's inline attachment limits (>10MB general,
 * >1MB text, >20MB audio), are directories, are non-inline Office/archive/data
 * formats, or when the user holds Shift while dropping.
 *
 * Instead of triggering Antigravity's 10MB upload error, inserts Claude-Code-style
 * local file path references cleanly into the active Lexical chat composer.
 */

import {
  ALWAYS_PATH_REF_EXTENSIONS,
  AUDIO_EXTENSIONS,
  LIMITS,
  TEXT_EXTENSIONS,
} from './policy.mjs';

export function buildInjectedScript({ version = '1.0.0' } = {}) {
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

  if (typeof window.__agyLargeFileDropDispose === 'function') {
    try { window.__agyLargeFileDropDispose(); } catch {}
  }

  let disposed = false;
  let bypassOwnEvent = false;
  let toastTimer = null;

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

  function formatBytes(bytes) {
    const n = Number(bytes);
    if (!Number.isFinite(n) || n < 0) return '';
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    if (n < 1024 * 1024 * 1024) return (n / (1024 * 1024)).toFixed(1) + ' MB';
    return (n / (1024 * 1024 * 1024)).toFixed(2) + ' GB';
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

  function ensureStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = [
      '#' + TOAST_ID + ' {',
      '  position: fixed;',
      '  right: 20px;',
      '  bottom: 64px;',
      '  z-index: 99999;',
      '  max-width: 440px;',
      '  padding: 9px 13px;',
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

  function showToast(text, durationMs = 4200) {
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
    // Ignore drops explicitly inside non-chat sidebar or code editors
    if (eventTarget.closest('[data-testid="conversation-list-sidebar"]')) return false;
    if (eventTarget.closest('.monaco-editor')) return false;
    if (eventTarget.closest('[data-testid="agent-input-box"], [data-testid="conversation-view"]')) return true;
    // Antigravity renders a full-pane drop overlay when dragging over chat
    return Boolean(document.querySelector('[data-testid="agent-input-box"]'));
  }

  function insertTextIntoComposer(box, textToInsert) {
    if (!box || !textToInsert) return false;
    const editable = box.querySelector('[contenteditable="true"], textarea');
    if (!editable) return false;

    const existing = (editable.tagName === 'TEXTAREA' ? editable.value : editable.textContent) || '';
    const prefix = existing.length > 0 && !/[\\s\\n]$/.test(existing) ? '\\n' : '';
    const payload = prefix + textToInsert + '\\n';

    editable.focus();
    if (editable.tagName === 'TEXTAREA') {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
      const next = existing + payload;
      if (setter) setter.call(editable, next);
      else editable.value = next;
      editable.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    }

    // Move caret to end so pasted path reference appends cleanly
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
      const dt = new DataTransfer();
      dt.setData('text/plain', payload);
      const pasteEvt = new ClipboardEvent('paste', {
        bubbles: true,
        cancelable: true,
        clipboardData: dt,
      });
      editable.dispatchEvent(pasteEvt);
      const after = editable.textContent || '';
      if (!after.includes(textToInsert.slice(0, 24))) {
        document.execCommand('insertText', false, payload);
      }
    } catch {
      try { document.execCommand('insertText', false, payload); } catch {}
    } finally {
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

  function formatRefs(converted) {
    const zh = isChineseUI();
    const prefix = zh ? '[本地文件引用]' : '[Local file]';
    const dirTag = zh ? '目录' : 'folder';
    return converted
      .map((item) => {
        const meta = item.isDirectory ? dirTag : formatBytes(item.size);
        return meta ? prefix + ' ' + item.localPath + ' (' + meta + ')' : prefix + ' ' + item.localPath;
      })
      .join('\\n');
  }

  function notifyConverted(converted, nativeCount) {
    const zh = isChineseUI();
    if (zh) {
      const n = converted.length;
      const first = converted[0];
      const sizeStr = first.isDirectory ? '目录' : formatBytes(first.size);
      const base = n === 1
        ? '已按本地路径引用（' + sizeStr + '），绕开 10MB 附件上传限制'
        : '已将 ' + n + ' 个大文件/非内联文件转为本地路径引用';
      showToast(nativeCount > 0 ? base + '（其余 ' + nativeCount + ' 个小文件已按原生附件添加）' : base);
    } else {
      const n = converted.length;
      const base = n === 1
        ? 'Referenced local file path (' + (converted[0].isDirectory ? 'folder' : formatBytes(converted[0].size)) + ') instead of inline upload'
        : 'Referenced ' + n + ' local file paths instead of inline upload';
      showToast(nativeCount > 0 ? base + ' (' + nativeCount + ' small file(s) attached natively)' : base);
    }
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
        converted.push({ localPath: info.localPath, size: file.size, isDirectory, reason: info.reason });
      } else {
        nativeFiles.push(file);
      }
    }
    return { converted, nativeFiles };
  }

  // 1. Capture Drag & Drop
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

    insertTextIntoComposer(box, formatRefs(converted));
    if (nativeFiles.length > 0) {
      setTimeout(() => forwardNativeFilesToInput(box, nativeFiles), 40);
    }
    notifyConverted(converted, nativeFiles.length);
  }

  // 2. Capture Finder Cmd+C / Cmd+V File Paste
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

    insertTextIntoComposer(box, formatRefs(converted));
    if (nativeFiles.length > 0) {
      setTimeout(() => forwardNativeFilesToInput(box, nativeFiles), 40);
    }
    notifyConverted(converted, nativeFiles.length);
  }

  // 3. Capture '+' Context Picker (<input type="file">) for Oversized/Office Files
  function onFileInputChange(ev) {
    if (disposed || bypassOwnEvent) return;
    const target = ev.target;
    if (!(target instanceof HTMLInputElement) || target.type !== 'file') return;
    const box = target.closest('[data-testid="agent-input-box"]');
    if (!box || !target.files || target.files.length === 0) return;

    const { converted, nativeFiles } = partitionFiles(target.files, null, false);
    if (!converted.length) return;

    ev.stopImmediatePropagation();
    insertTextIntoComposer(box, formatRefs(converted));
    if (nativeFiles.length > 0) {
      forwardNativeFilesToInput(box, nativeFiles);
    } else {
      try { target.value = ''; } catch {}
    }
    notifyConverted(converted, nativeFiles.length);
  }

  window.addEventListener('drop', onDrop, true);
  window.addEventListener('paste', onPaste, true);
  document.addEventListener('change', onFileInputChange, true);

  window.__AGY_LARGE_FILE_DROP__ = {
    version: CFG.version,
    active: true,
    limits: CFG.limits,
  };

  window.__agyLargeFileDropDispose = () => {
    disposed = true;
    if (toastTimer) clearTimeout(toastTimer);
    window.removeEventListener('drop', onDrop, true);
    window.removeEventListener('paste', onPaste, true);
    document.removeEventListener('change', onFileInputChange, true);
    const toast = document.getElementById(TOAST_ID);
    if (toast) toast.remove();
    const st = document.getElementById(STYLE_ID);
    if (st) st.remove();
  };
})();`;
}
