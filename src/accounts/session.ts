import { AccountApiError, THE_GUY_DEVICE_ID } from './api.ts';
import type { AccountApi, AccountDevice, SignedInAccount } from './api.ts';
import { ConnectionSetupError } from '../sources/connection.ts';
import { MqttFeed } from '../sources/mqtt.ts';
import type { MqttClientFactory } from '../sources/mqtt.ts';
import type { HeadingFeed } from '../sources/types.ts';

export const SIMULATOR_ID = 'demo-001';
type ActiveSource = { feed: HeadingFeed; deviceId: string; name: string };
type Account = SignedInAccount & { devices: AccountDevice[] | null };
type SignInAction = 'sign-in' | 'register';
type Pending = SignInAction | 'devices' | 'sign-out' | null;

type SourceState = {
  active: ActiveSource | null;
  scope: number;
  account: Account | null;
  pending: Pending;
  error: string;
};

const expiredMessage = 'Your session expired. Sign in again.';
const lostAccessMessage = 'You no longer have access to that device.';

function accountError(reason: unknown) {
  return reason instanceof ConnectionSetupError ? reason.message : 'Could not complete the account request.';
}

// Owns account requests and feed selection for this app instance.
export class SourceSession {
  private readonly entryApi: AccountApi | null;
  private readonly simulator: HeadingFeed;
  private readonly createClient: MqttClientFactory;
  private state: SourceState = { active: null, scope: 0, account: null, pending: null, error: '' };
  private listeners = new Set<() => void>();
  private request: AbortController | null = null;
  private expiryTimer: ReturnType<typeof setTimeout> | null = null;
  private autoConnectAfterSignIn = false;

  constructor(
    entryApi: AccountApi | null,
    simulator: HeadingFeed,
    createClient: MqttClientFactory,
  ) {
    this.entryApi = entryApi;
    this.simulator = simulator;
    this.createClient = createClient;
  }

  getSnapshot = () => this.state;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  private update(change: Partial<SourceState>): void {
    this.state = { ...this.state, ...change };
    for (const listener of this.listeners) listener();
  }

  private select(active: ActiveSource | null): void {
    if (active?.feed === this.state.active?.feed) return;
    this.state.active?.feed.stop();
    this.update({ active, scope: this.state.scope + 1 });
  }

  useSimulator = () => {
    this.autoConnectAfterSignIn = false;
    this.select({ feed: this.simulator, deviceId: SIMULATOR_ID, name: 'Local simulator' });
  };

  disconnect = () => {
    this.autoConnectAfterSignIn = false;
    this.select(null);
  };

  private beginRequest(pending: Exclude<Pending, null>, error = ''): AbortController {
    this.request?.abort();
    const request = new AbortController();
    this.request = request;
    this.update({ pending, error });
    return request;
  }

  private isCurrent(request: AbortController): boolean {
    return this.request === request && !request.signal.aborted;
  }

  private finishRequest(request: AbortController): void {
    if (!this.isCurrent(request)) return;
    this.request = null;
    this.update({ pending: null });
  }

  private clearAccount(error = ''): void {
    this.request?.abort();
    this.request = null;
    this.clearExpiryTimer();
    this.autoConnectAfterSignIn = false;
    let active = this.state.active;
    if (active?.feed.kind === 'mqtt') {
      active.feed.stop();
      active = null;
    }
    this.update({ active, scope: this.state.scope + 1, account: null, pending: null, error });
  }

  private clearExpiryTimer(): void {
    if (this.expiryTimer !== null) clearTimeout(this.expiryTimer);
    this.expiryTimer = null;
  }

  checkSessionExpiry = (): boolean => {
    this.clearExpiryTimer();
    const { account } = this.state;
    if (!account) return false;
    const remaining = account.expiresAt - Date.now();
    if (remaining <= 0) {
      this.clearAccount(expiredMessage);
      return false;
    }
    this.expiryTimer = setTimeout(this.checkSessionExpiry, Math.min(remaining, 2_147_483_647));
    return true;
  };

  authenticate = async (login: string, password: string, action: SignInAction): Promise<void> => {
    if (!this.entryApi || this.state.account || this.state.pending) return;
    this.autoConnectAfterSignIn = true;
    const request = this.beginRequest(action);
    try {
      if (action === 'register') {
        await this.entryApi.register(login, password, request.signal);
        if (!this.isCurrent(request)) return;
      }
      const signedIn = await this.entryApi.login(login, password, request.signal);
      if (!this.isCurrent(request)) return;
      const account = { ...signedIn, devices: null };
      this.update({ account, scope: this.state.scope + 1, pending: 'devices' });
      if (this.checkSessionExpiry()) await this.loadDevices(account, request);
    } catch (reason) {
      if (!this.isCurrent(request)) return;
      this.handleAccountFailure(reason);
    } finally {
      this.finishRequest(request);
    }
  };

  private handleAccountFailure(reason: unknown): void {
    if (this.state.account && reason instanceof AccountApiError && reason.status === 401) {
      this.clearAccount(expiredMessage);
      return;
    }
    this.update({ error: accountError(reason) });
  }

  private async loadDevices(account: Account, request: AbortController): Promise<void> {
    const devices = await account.api.devices(request.signal);
    if (!this.isCurrent(request)) return;
    const active = this.state.active;
    if (active?.feed.kind === 'mqtt' && !devices.some(device => device.id === active.deviceId)) {
      this.select(null);
      this.update({ error: lostAccessMessage });
    }
    this.update({ account: { ...account, devices } });
    // Consume the sign-in choice on the first device list. Refresh never revives a disconnected source.
    const autoConnect = this.autoConnectAfterSignIn;
    this.autoConnectAfterSignIn = false;
    if (autoConnect && devices.length === 1 && devices[0].id === THE_GUY_DEVICE_ID) {
      this.connectDevice(THE_GUY_DEVICE_ID);
    }
  }

  refreshDevices = async (message = ''): Promise<void> => {
    const { account } = this.state;
    if (!account || !this.checkSessionExpiry()) return;
    const request = this.beginRequest('devices', message);
    try {
      await this.loadDevices(account, request);
    } catch (reason) {
      if (this.isCurrent(request)) this.handleAccountFailure(reason);
    } finally {
      this.finishRequest(request);
    }
  };

  connectDevice = (deviceId: string): boolean => {
    const { account } = this.state;
    const device = account?.devices?.find(item => item.id === deviceId);
    if (!account || !device || !this.checkSessionExpiry()) return false;
    this.autoConnectAfterSignIn = false;

    const feed = new MqttFeed(device.id, async signal => {
      const stillSelected = () => !signal.aborted && this.state.active?.feed === feed &&
        this.state.account?.api === account.api;
      if (!stillSelected() || !this.checkSessionExpiry()) {
        throw new ConnectionSetupError('Select an authorized device to connect.');
      }
      try {
        return await account.api.mqttSession(device.id, signal);
      } catch (reason) {
        if (stillSelected()) this.handleGrantFailure(device.id, reason);
        throw reason;
      }
    }, this.createClient);
    this.select({ feed, deviceId: device.id, name: device.name });
    this.update({ error: '' });
    return true;
  };

  private handleGrantFailure(deviceId: string, reason: unknown): void {
    if (!(reason instanceof AccountApiError)) return;
    if (reason.status === 401) {
      this.clearAccount(expiredMessage);
    } else if (reason.status === 403 && this.state.account) {
      const { account } = this.state;
      this.select(null);
      this.update({ account: { ...account, devices: account.devices?.filter(device => device.id !== deviceId) ?? null } });
      void this.refreshDevices(lostAccessMessage);
    }
  }

  sharingFailed = (api: AccountApi, reason: unknown): void => {
    if (this.state.account?.api !== api) return;
    if (reason instanceof AccountApiError && reason.status === 403) {
      // Denial of owner actions can still leave viewing access.
      void this.refreshDevices(reason.message);
    } else {
      this.handleAccountFailure(reason);
    }
  };

  signOut = async (): Promise<void> => {
    const { account } = this.state;
    if (!account) return;
    this.clearAccount();
    const request = this.beginRequest('sign-out');
    try {
      await account.api.logout(request.signal);
    } catch (reason) {
      if (!this.isCurrent(request)) return;
      const status = reason instanceof AccountApiError ? reason.status : null;
      if (status === 503) {
        this.update({ error: 'Signed out here. The server is still revoking broker access.' });
      } else if (status !== 401) {
        this.update({ error: 'Signed out here. The server could not confirm sign-out.' });
      }
    } finally {
      this.finishRequest(request);
    }
  };

  dispose = (): void => {
    this.request?.abort();
    this.clearExpiryTimer();
    this.state.active?.feed.stop();
  };
}
