#!/usr/bin/env node
/**
 * Cross-platform installer/uninstaller for Antigravity Large File Drop.
 *
 * Installs a self-contained native Sidecar + global Rule into:
 *   ~/.gemini/config/plugins/antigravity-large-file-drop
 * using `process.execPath` so GUI-launched Sidecars work reliably on macOS,
 * Windows, and Linux without modifying app.asar.
 *
 * Usage:
 *   node install.mjs                     # install / upgrade
 *   node install.mjs --uninstall         # remove installed plugin
 *   node install.mjs --plugin-dir <dir>  # override destination directory (for testing)
 */

import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PLUGIN_NAME = 'antigravity-large-file-drop';
const SIDECAR_ID = 'large-file-drop';

function parseNodeVersion(ver = process.versions.node) {
  const [major = 0, minor = 0] = String(ver).split('.').map(Number);
  return { major, minor };
}

export function assertSupportedNode(ver = process.versions.node) {
  const { major, minor } = parseNodeVersion(ver);
  if (major < 22 || (major === 22 && minor < 5)) {
    throw new Error(`Node.js >= 22.5.0 is required (for built-in WebSocket). Found v${ver}.`);
  }
}

export function parseArgs(argv = process.argv.slice(2)) {
  const opts = {
    uninstall: false,
    dryRun: false,
    pluginDir: join(homedir(), '.gemini', 'config', 'plugins', PLUGIN_NAME),
    nodeBin: process.execPath,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--uninstall' || a === 'uninstall') {
      opts.uninstall = true;
    } else if (a === '--dry-run') {
      opts.dryRun = true;
    } else if (a === '--plugin-dir' && argv[i + 1]) {
      opts.pluginDir = resolve(argv[++i]);
    } else if (a === '--node' && argv[i + 1]) {
      opts.nodeBin = resolve(argv[++i]);
    } else if (a === '-h' || a === '--help') {
      opts.help = true;
    }
  }
  return opts;
}

export function installPlugin(opts = {}) {
  assertSupportedNode();
  const pkg = JSON.parse(readFileSync(join(__dirname, 'package.json'), 'utf8'));
  const pluginDir = resolve(opts.pluginDir || join(homedir(), '.gemini', 'config', 'plugins', PLUGIN_NAME));
  const sidecarDir = join(pluginDir, 'sidecars', SIDECAR_ID);
  const sidecarLibDir = join(sidecarDir, 'lib');
  const rulesDir = join(pluginDir, 'rules');
  const nodeBin = opts.nodeBin || process.execPath;

  const pluginJson = {
    name: PLUGIN_NAME,
    displayName: 'Large File Path Drop',
    version: pkg.version,
    description:
      'Claude-Code-style local file path reference fallback when dropping, pasting, or picking >10MB files, >1MB text files, folders, or Office/data binaries in Antigravity Desktop.',
    author: { name: 'YL1N' },
    homepage: pkg.homepage,
    repository: pkg.repository?.url || '',
  };

  const sidecarJson = {
    display_name: 'Large File Path Drop',
    description:
      'Converts oversized (>10MB) / unsupported dropped, pasted, or picked files into Claude-Code-style local path references via read-only CDP without modifying app.asar.',
    command: nodeBin,
    args: ['index.mjs'],
    restart_policy: 'always',
  };

  const filesToCopy = [
    ['package.json', join(sidecarDir, 'package.json')],
    ['index.mjs', join(sidecarDir, 'index.mjs')],
    ['lib/policy.mjs', join(sidecarLibDir, 'policy.mjs')],
    ['lib/cdp.mjs', join(sidecarLibDir, 'cdp.mjs')],
    ['lib/injected.mjs', join(sidecarLibDir, 'injected.mjs')],
    ['rules/AGENTS.md', join(rulesDir, 'AGENTS.md')],
  ];

  if (!opts.dryRun) {
    mkdirSync(sidecarLibDir, { recursive: true });
    mkdirSync(rulesDir, { recursive: true });
    for (const [srcRel, destAbs] of filesToCopy) {
      copyFileSync(join(__dirname, srcRel), destAbs);
    }
    writeFileSync(join(pluginDir, 'plugin.json'), `${JSON.stringify(pluginJson, null, 2)}\n`, 'utf8');
    writeFileSync(join(sidecarDir, 'sidecar.json'), `${JSON.stringify(sidecarJson, null, 2)}\n`, 'utf8');
  }

  return {
    pluginDir,
    sidecarDir,
    nodeBin,
    version: pkg.version,
    files: filesToCopy.map(([, d]) => d),
  };
}

export function uninstallPlugin(opts = {}) {
  const pluginDir = resolve(opts.pluginDir || join(homedir(), '.gemini', 'config', 'plugins', PLUGIN_NAME));
  const existed = existsSync(pluginDir);
  if (existed && !opts.dryRun) {
    rmSync(pluginDir, { recursive: true, force: true });
  }
  return { pluginDir, existed };
}

function main() {
  const opts = parseArgs();
  if (opts.help) {
    console.log(`Antigravity Large File Drop installer
Usage:
  node install.mjs [--plugin-dir <dir>] [--node <path>] [--dry-run]
  node install.mjs --uninstall [--plugin-dir <dir>]`);
    return;
  }

  if (opts.uninstall) {
    const res = uninstallPlugin(opts);
    if (res.existed) {
      console.log(`Removed ${PLUGIN_NAME} from ${res.pluginDir}`);
    } else {
      console.log(`Nothing to remove at ${res.pluginDir}`);
    }
    return;
  }

  const res = installPlugin(opts);
  console.log(`Installed ${PLUGIN_NAME} v${res.version}`);
  console.log(`  Plugin dir : ${res.pluginDir}`);
  console.log(`  Node binary: ${res.nodeBin}`);
  console.log('');
  console.log('Antigravity automatically discovers and starts the Sidecar (or restart Antigravity once if needed).');
  console.log('Note: Antigravity Desktop must be launched with CDP enabled (e.g. --remote-debugging-port=0).');
}

const isMain = process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;
if (isMain) {
  try {
    main();
  } catch (err) {
    console.error(`[antigravity-large-file-drop] ${err?.message || err}`);
    process.exit(1);
  }
}
