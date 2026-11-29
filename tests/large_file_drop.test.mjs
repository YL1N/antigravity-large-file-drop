import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { classifyFileAction, formatBytes, formatPathReferences, getFileBadge, parsePathReferenceLine } from '../lib/policy.mjs';
import { isMainAntigravityPage, validDebuggerUrl } from '../lib/cdp.mjs';
import { buildInjectedScript } from '../lib/injected.mjs';
import { installPlugin, uninstallPlugin } from '../install.mjs';

test('small native media files pass through untouched', () => {
  assert.equal(
    classifyFileAction({ name: 'shot.png', size: 2 * 1024 * 1024, type: 'image/png', localPath: '/tmp/shot.png' }).convert,
    false
  );
  assert.equal(
    classifyFileAction({ name: 'paper.pdf', size: 5 * 1024 * 1024, type: 'application/pdf', localPath: '/tmp/paper.pdf' }).convert,
    false
  );
  assert.equal(
    classifyFileAction({ name: 'notes.md', size: 200 * 1024, type: 'text/markdown', localPath: '/tmp/notes.md' }).convert,
    false
  );
  // In-memory clipboard screenshot without localPath always stays native
  assert.equal(
    classifyFileAction({ name: 'image.png', size: 12 * 1024 * 1024, type: 'image/png', localPath: '' }).convert,
    false
  );
});

test('oversized PDFs, images, text files, and audio convert to local path refs', () => {
  const bigPdf = classifyFileAction({ name: 'book.pdf', size: 28 * 1024 * 1024, type: 'application/pdf', localPath: '/Users/demo/book.pdf' });
  assert.equal(bigPdf.convert, true);
  assert.equal(bigPdf.reason, 'exceeds_10mb_limit');

  const bigCsv = classifyFileAction({ name: 'train.csv', size: 2 * 1024 * 1024, type: 'text/csv', localPath: '/Users/demo/train.csv' });
  assert.equal(bigCsv.convert, true);
  assert.equal(bigCsv.reason, 'exceeds_1mb_text_limit');

  const bigAudio = classifyFileAction({ name: 'talk.mp3', size: 25 * 1024 * 1024, type: 'audio/mpeg', localPath: '/Users/demo/talk.mp3' });
  assert.equal(bigAudio.convert, true);
  assert.equal(bigAudio.reason, 'exceeds_20mb_audio_limit');
});

test('Office docs, archives, ML checkpoints, directories, and Shift+Drop convert to path refs', () => {
  for (const name of ['report.docx', 'table.xlsx', 'deck.pptx', 'weights.npz', 'bundle.zip', 'data.parquet']) {
    const r = classifyFileAction({ name, size: 500 * 1024, type: '', localPath: `/Users/demo/${name}` });
    assert.equal(r.convert, true, `${name} should convert to path ref`);
    assert.equal(r.reason, 'non_inline_format');
  }

  const dir = classifyFileAction({ name: 'dataset', size: 0, type: '', isDirectory: true, localPath: '/Users/demo/dataset' });
  assert.equal(dir.convert, true);
  assert.equal(dir.reason, 'directory');

  const forced = classifyFileAction(
    { name: 'small.png', size: 100 * 1024, type: 'image/png', localPath: '/Users/demo/small.png' },
    { forcePath: true }
  );
  assert.equal(forced.convert, true);
  assert.equal(forced.reason, 'shift_force_path');
});

test('formatBytes and formatPathReferences produce clean readable references', () => {
  assert.equal(formatBytes(28.4 * 1024 * 1024), '28.4 MB');
  const txt = formatPathReferences(
    [
      { localPath: '/tmp/big.pdf', size: 28.4 * 1024 * 1024, isDirectory: false },
      { localPath: '/tmp/folder', size: 0, isDirectory: true },
    ],
    { zh: true }
  );
  assert.equal(txt, '[本地文件引用] /tmp/big.pdf (28.4 MB)\n[本地文件引用] /tmp/folder (目录)');

  const parsedPdf = parsePathReferenceLine('[本地文件引用] /tmp/COMPASS_EPJ_Data_Science.pdf (12.0 MB)');
  assert.deepEqual(parsedPdf, {
    localPath: '/tmp/COMPASS_EPJ_Data_Science.pdf',
    name: 'COMPASS_EPJ_Data_Science.pdf',
    meta: '12.0 MB',
    isDirectory: false,
    ext: 'pdf',
  });
  assert.equal(getFileBadge('pdf').label, 'PDF');
  assert.equal(getFileBadge('docx').label, 'DOCX');
  assert.equal(getFileBadge('', true).label, 'DIR');
});

test('injected script compiles cleanly with zero innerHTML', () => {
  const src = buildInjectedScript();
  assert.equal(src.includes('innerHTML'), false);
  assert.doesNotThrow(() => new Function(src));
});

test('CDP target filter accepts only loopback Antigravity main pages', () => {
  assert.equal(validDebuggerUrl('ws://127.0.0.1:56068/devtools/page/1', 56068), true);
  assert.equal(validDebuggerUrl('ws://example.com:56068/devtools/page/1', 56068), false);
  assert.equal(
    isMainAntigravityPage(
      { type: 'page', url: 'https://127.0.0.1:53307/c/abc', webSocketDebuggerUrl: 'ws://127.0.0.1:56068/devtools/page/1' },
      56068
    ),
    true
  );
  assert.equal(
    isMainAntigravityPage(
      { type: 'page', url: 'data:text/html,<html></html>', webSocketDebuggerUrl: 'ws://127.0.0.1:56068/devtools/page/2' },
      56068
    ),
    false
  );
});

test('installPlugin and uninstallPlugin work cleanly in an isolated directory', () => {
  const tempRoot = mkdtempSync(join(tmpdir(), 'large-file-drop-test-'));
  const dest = join(tempRoot, 'antigravity-large-file-drop');
  try {
    installPlugin({ pluginDir: dest, nodeBin: '/usr/local/bin/node' });
    assert.equal(existsSync(join(dest, 'plugin.json')), true);
    assert.equal(existsSync(join(dest, 'rules', 'AGENTS.md')), true);
    assert.equal(existsSync(join(dest, 'sidecars', 'large-file-drop', 'sidecar.json')), true);
    assert.equal(existsSync(join(dest, 'sidecars', 'large-file-drop', 'index.mjs')), true);
    assert.equal(existsSync(join(dest, 'sidecars', 'large-file-drop', 'lib', 'injected.mjs')), true);

    const sidecarCfg = JSON.parse(readFileSync(join(dest, 'sidecars', 'large-file-drop', 'sidecar.json'), 'utf8'));
    assert.equal(sidecarCfg.command, '/usr/local/bin/node');
    assert.deepEqual(sidecarCfg.args, ['index.mjs']);

    const removed = uninstallPlugin({ pluginDir: dest });
    assert.equal(removed.existed, true);
    assert.equal(existsSync(dest), false);
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
});
