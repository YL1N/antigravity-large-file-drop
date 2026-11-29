/**
 * Antigravity Large File Drop — Native Sidecar Entry Point
 */

import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { CdpInjectorController } from './lib/cdp.mjs';
import { buildInjectedScript } from './lib/injected.mjs';

const VERSION = '1.1.0';

export function startDaemon() {
  console.log(`[large-file-drop] Starting v${VERSION}`);
  const script = buildInjectedScript({ version: VERSION });
  const cdp = new CdpInjectorController({ script });

  cdp.poll();
  const interval = setInterval(() => cdp.poll(), 3000);

  const shutdown = () => {
    clearInterval(interval);
    cdp.stop();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  return { cdp, shutdown };
}

const isMain = process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;
if (isMain) {
  startDaemon();
}
