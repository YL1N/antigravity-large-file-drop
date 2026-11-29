/**
 * Pure classification and formatting helpers for Antigravity Large File Drop.
 *
 * Keeps native inline multimodal attachments (small images/PDFs/audio/text)
 * completely untouched, while converting oversized files (>10MB general,
 * >1MB text, >20MB audio), directories, and unsupported Office/archive/data
 * binaries into Claude-Code-style local path references.
 */

export const LIMITS = {
  // Slightly conservative safety margins below Antigravity's native caps (1MB / 10MB / 20MB)
  textBytes: Math.floor(0.95 * 1024 * 1024),
  defaultBytes: Math.floor(9.5 * 1024 * 1024),
  audioBytes: Math.floor(19.5 * 1024 * 1024),
};

export const TEXT_EXTENSIONS = new Set([
  'txt', 'md', 'markdown', 'csv', 'tsv', 'json', 'jsonl', 'ndjson',
  'yaml', 'yml', 'xml', 'html', 'htm', 'css', 'scss', 'less',
  'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'py', 'ipynb', 'tex', 'bib',
  'log', 'sql', 'sh', 'zsh', 'bash', 'fish', 'toml', 'ini', 'cfg', 'conf',
  'c', 'cc', 'cpp', 'cxx', 'h', 'hpp', 'rs', 'go', 'java', 'kt', 'swift',
  'r', 'rmd', 'rb', 'php', 'pl', 'lua', 'dart', 'vue', 'svelte', 'svg', 'rtf',
]);

export const AUDIO_EXTENSIONS = new Set([
  'mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg', 'opus', 'wma', 'aiff',
]);

export const ALWAYS_PATH_REF_EXTENSIONS = new Set([
  // Office / Documents that Antigravity inline uploader does not handle natively
  'docx', 'doc', 'xlsx', 'xls', 'xlsm', 'xlsb', 'ods', 'pptx', 'ppt', 'pptm',
  'pages', 'numbers', 'key', 'epub',
  // Archives
  'zip', 'tar', 'gz', 'tgz', 'bz2', 'xz', '7z', 'rar',
  // Scientific / ML / DB binaries
  'parquet', 'feather', 'arrow', 'h5', 'hdf5', 'npz', 'npy',
  'pt', 'pth', 'ckpt', 'safetensors', 'onnx', 'pkl', 'pickle',
  'sqlite', 'sqlite3', 'db',
]);

export function getExtension(nameOrPath = '') {
  const base = String(nameOrPath).split(/[\\/]/).pop() || '';
  const idx = base.lastIndexOf('.');
  if (idx <= 0 || idx === base.length - 1) return '';
  return base.slice(idx + 1).toLowerCase();
}

export function formatBytes(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n < 0) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

/**
 * Decides whether a dropped/pasted/selected file should be inserted as a
 * Claude-Code-style local path reference instead of an inline upload.
 */
export function classifyFileAction(fileInfo, { forcePath = false } = {}) {
  const localPath = String(fileInfo?.localPath || '').trim();
  if (!localPath) {
    return { convert: false, reason: 'no_local_path' };
  }
  if (forcePath) {
    return { convert: true, reason: 'shift_force_path' };
  }
  if (fileInfo?.isDirectory) {
    return { convert: true, reason: 'directory' };
  }

  const ext = getExtension(fileInfo?.name || localPath);
  const mime = String(fileInfo?.type || '').toLowerCase();
  const size = Number(fileInfo?.size) || 0;

  if (ALWAYS_PATH_REF_EXTENSIONS.has(ext)) {
    return { convert: true, reason: 'non_inline_format' };
  }
  if (TEXT_EXTENSIONS.has(ext) || mime.startsWith('text/')) {
    if (size > LIMITS.textBytes) {
      return { convert: true, reason: 'exceeds_1mb_text_limit' };
    }
    return { convert: false, reason: 'native_small_text' };
  }
  if (AUDIO_EXTENSIONS.has(ext) || mime.startsWith('audio/')) {
    if (size > LIMITS.audioBytes) {
      return { convert: true, reason: 'exceeds_20mb_audio_limit' };
    }
    return { convert: false, reason: 'native_audio' };
  }
  if (size > LIMITS.defaultBytes) {
    return { convert: true, reason: 'exceeds_10mb_limit' };
  }
  return { convert: false, reason: 'native_inline' };
}

export function formatPathReferences(items, { zh = true } = {}) {
  const prefix = zh ? '[本地文件引用]' : '[Local file]';
  const dirTag = zh ? '目录' : 'folder';
  return items
    .map((it) => {
      const meta = it.isDirectory ? dirTag : formatBytes(it.size);
      return meta ? `${prefix} ${it.localPath} (${meta})` : `${prefix} ${it.localPath}`;
    })
    .join('\n');
}

export const REF_LINE_RE = /^\[(?:本地文件引用|Local file)\]\s+(.+?)(?:\s+\(([^()]+)\))?\s*$/;

export function parsePathReferenceLine(line) {
  const m = String(line || '').trim().match(REF_LINE_RE);
  if (!m) return null;
  const localPath = m[1].trim();
  const meta = (m[2] || '').trim();
  const name = localPath.split(/[\\/]/).pop() || localPath;
  const isDirectory = /^(?:目录|folder)$/i.test(meta);
  return {
    localPath,
    name,
    meta,
    isDirectory,
    ext: isDirectory ? '' : getExtension(name),
  };
}

export function getFileBadge(ext, isDirectory = false) {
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
