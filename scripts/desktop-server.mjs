import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { DESKTOP_ACCOUNT_PATH, DESKTOP_ORIGIN } from '../src/accounts/desktop.ts';
import { secureUrl } from '../src/sources/connection.ts';

const apiRequestBytes = 16_384;
const apiResponseBytes = 131_072;
const desktopHost = new URL(DESKTOP_ORIGIN).host;

const mimeTypes = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.webp': 'image/webp',
};

const device = 'v1/devices/[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}';
const allowedRoutes = {
  GET: new RegExp(`^(?:v1/(?:me|devices)|${device}/(?:shares|viewers))$`),
  POST: new RegExp(`^(?:v1/auth/(?:login|register|logout)|${device}/(?:mqtt-session|shares))$`),
  PUT: new RegExp(`^${device}/viewers/[a-z0-9][a-z0-9._-]{2,63}$`),
  DELETE: new RegExp(`^${device}/shares/[a-zA-Z0-9_-]{1,128}$`),
};

function json(response, status, body) {
  response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  response.end(body);
}

async function boundedBody(stream, limit) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of stream ?? []) {
    bytes += chunk.length;
    if (bytes > limit) throw new RangeError('Body limit exceeded.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, bytes);
}

async function serveAccount(request, response, url, upstream, send) {
  const { headers, method } = request;
  if ((headers.origin && headers.origin !== DESKTOP_ORIGIN) ||
      (headers['sec-fetch-site'] && headers['sec-fetch-site'] !== 'same-origin')) {
    return json(response, 403, '{"error":"Open the desktop viewer on this laptop."}');
  }
  const path = url.pathname.slice(DESKTOP_ACCOUNT_PATH.length);
  if (!Object.hasOwn(allowedRoutes, method) || !allowedRoutes[method].test(path) || url.search) {
    return json(response, 404, '{"error":"Unknown desktop account route."}');
  }
  if (!upstream) return json(response, 503, '{"error":"The account API is unconfigured."}');
  if (Number(headers['content-length']) > apiRequestBytes) {
    request.resume();
    return json(response, 413, '{"error":"Account request is too large."}');
  }

  const abort = new AbortController();
  response.once('close', () => abort.abort());
  try {
    const body = method === 'GET' ? undefined : await boundedBody(request, apiRequestBytes);
    const forwarded = { Accept: 'application/json' };
    if (headers.authorization) forwarded.Authorization = headers.authorization;
    if (body?.length) forwarded['Content-Type'] = 'application/json';

    const result = await send(new URL(path, upstream), {
      method, headers: forwarded, body: body?.length ? body : undefined, redirect: 'error',
      signal: AbortSignal.any([abort.signal, AbortSignal.timeout(9_000)]),
    });
    if (result.status >= 300 && result.status < 400) throw new Error('Account API redirect.');
    const data = await boundedBody(result.body, apiResponseBytes);
    if (!response.destroyed) json(response, result.status, data);
  } catch {
    if (!response.destroyed) json(response, 502, '{"error":"Could not reach the HTTPS account API."}');
  }
}

export async function desktopRequestHandler(directory, apiBase, send = fetch) {
  const root = await realpath(directory);
  const upstream = apiBase && secureUrl(apiBase, 'https:').replace(/\/+$/, '') + '/';

  return async (request, response) => {
    if (request.headers.host !== desktopHost) {
      return json(response, 403, '{"error":"Use the printed desktop viewer address."}');
    }

    try {
      const url = new URL(request.url, DESKTOP_ORIGIN);
      if (url.origin !== DESKTOP_ORIGIN) throw new Error('Invalid request URL.');
      if (url.pathname.startsWith(DESKTOP_ACCOUNT_PATH)) {
        await serveAccount(request, response, url, upstream, send);
        return;
      }

      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return json(response, 405, '{"error":"Unsupported request method."}');
      }
      const pathname = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname);
      const resolved = resolve(root, '.' + pathname);
      if (!resolved.startsWith(root + sep)) throw new Error('Invalid file path.');
      const file = await realpath(resolved);
      if (!file.startsWith(root + sep)) throw new Error('Invalid file path.');
      const info = await stat(file);
      if (!info.isFile()) throw new Error('Expected a file.');
      response.writeHead(200, {
        'Content-Type': mimeTypes[extname(file)] ?? 'application/octet-stream',
        'Content-Length': info.size,
        'Cache-Control': 'no-cache',
      });
      if (request.method === 'HEAD') return response.end();
      const stream = createReadStream(file);
      stream.on('error', () => response.destroy());
      response.once('close', () => stream.destroy());
      stream.pipe(response);
    } catch {
      if (!response.headersSent) json(response, 404, '{"error":"Desktop viewer resource not found."}');
    }
  };
}
