import { spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { DESKTOP_HOST, DESKTOP_ORIGIN, DESKTOP_PORT } from '../src/accounts/desktop.ts';
import { secureUrl } from '../src/sources/connection.ts';
import { desktopRequestHandler } from './desktop-server.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const expo = fileURLToPath(new URL('../node_modules/expo/bin/cli', import.meta.url));
const output = 'dist-desktop';
const configured = process.env.EXPO_PUBLIC_API_BASE_URL;

try {
  const apiBase = configured ? secureUrl(configured, 'https:') : '';
  const build = spawnSync(process.execPath, [expo, 'export', '--platform', 'web', '--output-dir', output], {
    cwd: root,
    env: { ...process.env, EXPO_PUBLIC_API_BASE_URL: apiBase, EXPO_PUBLIC_WDITGF_DESKTOP: apiBase ? '1' : '' },
    stdio: 'inherit',
  });
  if (build.status !== 0) throw new Error('Desktop web export failed. Run npm.cmd ci, then try again.');

  const handler = await desktopRequestHandler(fileURLToPath(new URL('../' + output, import.meta.url)), apiBase);
  const server = createServer(handler);
  server.once('error', () => {
    console.error(`Could not open ${DESKTOP_ORIGIN}. Check whether a preview is already running.`);
    process.exitCode = 1;
  });
  server.listen(DESKTOP_PORT, DESKTOP_HOST, () => {
    console.log(`Open ${DESKTOP_ORIGIN} in your browser. Press Ctrl+C to stop.`);
    if (!apiBase) console.log('Set EXPO_PUBLIC_API_BASE_URL for live sign-in. The simulator is available now.');
  });
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
