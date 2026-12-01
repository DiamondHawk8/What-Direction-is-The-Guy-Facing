import { DEVICE_ID, topics } from '../core/contract.ts';
import { ConnectionSetupError, RetryableConnectionSetupError, secureUrl, validateConnection } from '../sources/connection.ts';
import type { MqttConnection } from '../sources/connection.ts';

export type AccountDevice = { id: string; name: string; role: 'owner' | 'viewer' };
export type DeviceShare = { id: string; viewerId: string };
export type ViewerAccess = { username: string; blocked: boolean; cleanupPending: boolean };
export type AccountUser = { id: string; login: string };
export type SignedInAccount = { api: AccountApi; user: AccountUser; expiresAt: number };
type Fetch = typeof fetch;
export const THE_GUY_DEVICE_ID = 'demo-001';
export const ACCOUNT_LOGIN = /^[a-z0-9][a-z0-9._-]{2,63}$/;

export class AccountApiError extends ConnectionSetupError {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ConnectionSetupError('The account API returned an invalid response.');
  }
  return value as Record<string, unknown>;
}

function text(value: unknown, maximum = 128): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > maximum) {
    throw new ConnectionSetupError('The account API returned an invalid field.');
  }
  return value;
}

function devicePath(deviceId: string): string {
  if (!DEVICE_ID.test(deviceId)) throw new ConnectionSetupError('Select a valid device ID.');
  return 'v1/devices/' + encodeURIComponent(deviceId);
}

function accountUser(value: unknown): AccountUser {
  const user = object(value);
  const id = text(user.id, 36);
  const login = text(user.login, 64);
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id) ||
      !ACCOUNT_LOGIN.test(login)) {
    throw new ConnectionSetupError('The account API returned an invalid identity.');
  }
  return { id, login };
}

function viewerAccess(value: unknown): ViewerAccess {
  const viewer = object(value);
  const username = text(viewer.username, 64);
  if (!ACCOUNT_LOGIN.test(username) || typeof viewer.blocked !== 'boolean' ||
      typeof viewer.cleanupPending !== 'boolean') {
    throw new ConnectionSetupError('The account API returned invalid viewer access.');
  }
  return { username, blocked: viewer.blocked, cleanupPending: viewer.cleanupPending };
}

export class AccountApi {
  private readonly baseUrl: string;
  private readonly token: string | null;
  private readonly request: Fetch;

  constructor(baseUrl: string, token: string | null = null, request: Fetch = (input, init) => fetch(input, init)) {
    this.baseUrl = secureUrl(baseUrl, 'https:').replace(/\/$/, '') + '/';
    if (token !== null && (!token.trim() || token.length > 4096 || /[\r\n]/.test(token))) {
      throw new ConnectionSetupError('The account API returned an invalid session.');
    }
    this.token = token?.trim() ?? null;
    this.request = request;
  }

  private async call(path: string, method = 'GET', body?: unknown, signal?: AbortSignal): Promise<unknown> {
    const controller = new AbortController();
    const abort = () => controller.abort();
    if (signal?.aborted) controller.abort();
    signal?.addEventListener('abort', abort, { once: true });
    const timeout = setTimeout(abort, 10_000);
    try {
      return await this.performRequest(path, method, body, controller.signal);
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener('abort', abort);
    }
  }

  private async performRequest(path: string, method: string, body: unknown, signal: AbortSignal): Promise<unknown> {
    const headers: Record<string, string> = {};
    if (this.token) headers.Authorization = 'Bearer ' + this.token;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    let response: Response;
    try {
      response = await this.request(this.baseUrl + path, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal,
        redirect: 'error',
        cache: 'no-store',
        credentials: 'omit',
      });
    } catch {
      throw new ConnectionSetupError('Could not reach the account service. Try again when connected.');
    }
    if (!response.ok) {
      if (response.status === 503 && path.endsWith('/mqtt-session')) {
        throw new RetryableConnectionSetupError('Waiting for broker authorization.');
      }
      let message = 'The account service could not complete the request.';
      if (response.status === 401) {
        message = path === 'v1/auth/login' ? 'Invalid login or password.' : 'Your session expired. Sign in again.';
      } else if (response.status === 403) {
        message = 'Your account does not have permission for this device or action.';
      } else if (response.status === 409 && path === 'v1/auth/register') {
        message = 'That login is already in use.';
      } else if (response.status === 404 && method === 'PUT' && path.includes('/viewers/')) {
        message = 'No account with that username.';
      } else if (response.status === 429) {
        message = 'Too many attempts. Try again in a minute.';
      }
      throw new AccountApiError(response.status, message);
    }
    if (response.status === 204) return null;
    const raw = await response.text();
    if (raw.length > 131_072) throw new ConnectionSetupError('The account API response is too large.');
    try {
      return JSON.parse(raw);
    } catch {
      throw new ConnectionSetupError('The account API returned invalid JSON.');
    }
  }

  async register(login: string, password: string, signal?: AbortSignal): Promise<AccountUser> {
    const result = await this.call('v1/auth/register', 'POST', { login, password }, signal);
    return accountUser(result);
  }

  async login(login: string, password: string, signal?: AbortSignal): Promise<SignedInAccount> {
    const result = object(await this.call('v1/auth/login', 'POST', { login, password }, signal));
    const token = text(result.accessToken, 43);
    const expiresAt = Date.parse(text(result.expiresAt));
    if (!/^[a-zA-Z0-9_-]{43}$/.test(token) || !Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
      throw new ConnectionSetupError('The account API returned an invalid or expired session.');
    }
    return { api: new AccountApi(this.baseUrl, token, this.request), user: accountUser(result.user), expiresAt };
  }

  async identity(signal?: AbortSignal): Promise<AccountUser> {
    return accountUser(await this.call('v1/me', 'GET', undefined, signal));
  }

  async logout(signal?: AbortSignal): Promise<void> {
    await this.call('v1/auth/logout', 'POST', undefined, signal);
  }

  async devices(signal?: AbortSignal): Promise<AccountDevice[]> {
    const response = object(await this.call('v1/devices', 'GET', undefined, signal));
    if (!Array.isArray(response.devices) || response.devices.length > 500) {
      throw new ConnectionSetupError('The account API returned an invalid device list.');
    }
    const devices = response.devices.map(value => {
      const item = object(value);
      const id = text(item.id, 64);
      if (!DEVICE_ID.test(id) || (item.role !== 'owner' && item.role !== 'viewer')) {
        throw new ConnectionSetupError('The account API returned invalid device permissions.');
      }
      const name = text(item.name, 80);
      return { id, name: id === THE_GUY_DEVICE_ID ? 'The Guy' : name, role: item.role } as AccountDevice;
    });
    if (new Set(devices.map(device => device.id)).size !== devices.length) {
      throw new ConnectionSetupError('The account API returned duplicate devices.');
    }
    return devices;
  }

  async mqttSession(deviceId: string, signal: AbortSignal): Promise<MqttConnection> {
    const grant = object(await this.call(devicePath(deviceId) + '/mqtt-session', 'POST', {}, signal));
    const expectedTopics = Object.values(topics(deviceId));
    if (!Array.isArray(grant.topics) || grant.topics.length !== 2 ||
        !expectedTopics.every(topic => grant.topics instanceof Array && grant.topics.includes(topic))) {
      throw new ConnectionSetupError('The API grant does not match the selected device topics.');
    }
    const expiresAt = Date.parse(text(grant.expiresAt));
    if (!Number.isFinite(expiresAt) || expiresAt <= Date.now() || expiresAt > Date.now() + 15 * 60_000) {
      throw new ConnectionSetupError('The API must issue a broker grant valid for at most 15 minutes.');
    }
    return validateConnection({
      deviceId: text(grant.deviceId, 64),
      url: text(grant.url, 2048),
      clientId: text(grant.clientId),
      username: text(grant.username, 256),
      password: text(grant.password, 4096),
      expiresAt,
    }, deviceId);
  }

  async shares(deviceId: string, signal?: AbortSignal): Promise<DeviceShare[]> {
    const result = object(await this.call(devicePath(deviceId) + '/shares', 'GET', undefined, signal));
    if (!Array.isArray(result.shares) || result.shares.length > 500) {
      throw new ConnectionSetupError('The account API returned an invalid sharing list.');
    }
    return result.shares.map(value => {
      const share = object(value);
      const id = text(share.id);
      if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(id)) {
        throw new ConnectionSetupError('The account API returned an invalid share ID.');
      }
      return { id, viewerId: text(share.viewerId) };
    });
  }

  async addShare(deviceId: string, viewerId: string, signal?: AbortSignal): Promise<void> {
    if (!viewerId.trim() || viewerId.length > 128) throw new ConnectionSetupError('Enter a valid viewer account ID.');
    await this.call(devicePath(deviceId) + '/shares', 'POST', { viewerId: viewerId.trim(), role: 'viewer' }, signal);
  }

  async removeShare(deviceId: string, shareId: string, signal?: AbortSignal): Promise<void> {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(shareId)) throw new ConnectionSetupError('Invalid share ID.');
    await this.call(devicePath(deviceId) + '/shares/' + encodeURIComponent(shareId), 'DELETE', undefined, signal);
  }

  async viewers(deviceId: string, signal?: AbortSignal): Promise<ViewerAccess[]> {
    const result = object(await this.call(devicePath(deviceId) + '/viewers', 'GET', undefined, signal));
    if (!Array.isArray(result.viewers)) throw new ConnectionSetupError('The account API returned an invalid viewer list.');
    return result.viewers.map(viewerAccess);
  }

  async setViewerBlocked(deviceId: string, rawUsername: string, blocked: boolean, signal?: AbortSignal): Promise<ViewerAccess> {
    const username = rawUsername.trim().toLowerCase();
    if (!ACCOUNT_LOGIN.test(username)) throw new ConnectionSetupError('Enter a valid viewer username.');
    const path = devicePath(deviceId) + '/viewers/' + encodeURIComponent(username);
    const result = viewerAccess(await this.call(path, 'PUT', { blocked }, signal));
    if (result.username !== username) throw new ConnectionSetupError('The account API returned a different viewer.');
    return result;
  }
}
