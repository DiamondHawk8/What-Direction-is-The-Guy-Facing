import { ConnectionSetupError, secureUrl } from '../sources/connection.ts';

export const DESKTOP_HOST = '127.0.0.1';
export const DESKTOP_PORT = 8084;
export const DESKTOP_ORIGIN = `http://${DESKTOP_HOST}:${DESKTOP_PORT}`;
export const DESKTOP_ACCOUNT_PATH = '/_presentation/account/';

export function desktopAccountFetch(baseUrl: string, origin: string, request: typeof fetch): typeof fetch {
  if (origin !== DESKTOP_ORIGIN) throw new ConnectionSetupError('Open the desktop viewer at its printed local address.');
  const base = secureUrl(baseUrl, 'https:').replace(/\/+$/, '') + '/';

  return (input, init) => {
    if (typeof input !== 'string' || !input.startsWith(base)) {
      throw new ConnectionSetupError('The desktop viewer requires its configured HTTPS account API.');
    }
    return request(DESKTOP_ORIGIN + DESKTOP_ACCOUNT_PATH + input.slice(base.length), init);
  };
}
