import { useEffect, useMemo, useRef, useState } from 'react';
import * as Crypto from 'expo-crypto';
import { fetch as expoFetch } from 'expo/fetch';
import { AccountApi, AccountApiError } from './accounts/api.ts';
import type { AccountDevice } from './accounts/api.ts';
import { SimulatorFeed } from './sources/simulator.ts';
import { MqttFeed } from './sources/mqtt.ts';
import { createMqttClient } from './sources/mqttClient.ts';
import { ConnectionSetupError, validateConnection } from './sources/connection.ts';
import type { MotionProfile } from './sources/motion.ts';
import type { FeedKind, HeadingFeed } from './sources/types.ts';

export type ManualConnection = { url: string; deviceId: string; username: string; password: string };
type Selection = { feed: HeadingFeed | null; kind: FeedKind; deviceId: string; name: string; scope: number; managed: boolean };
type Account = { api: AccountApi; devices: AccountDevice[] };

export function useSources() {
  const simulator = useMemo(() => new SimulatorFeed('demo-001', () => Crypto.randomUUID()), []);
  const [active, setActive] = useState<Selection>({
    feed: simulator, kind: 'simulation', deviceId: 'demo-001', name: 'Demo device', scope: 0, managed: false,
  });
  const activeRef = useRef(active);
  const [profile, setProfile] = useState<MotionProfile>('everyday');
  const [account, setAccount] = useState<Account | null>(null);
  const [accountBusy, setAccountBusy] = useState(false);
  const [error, setError] = useState('');
  const [recentDevices, setRecentDevices] = useState<string[]>([]);
  const [lastManual, setLastManual] = useState<Omit<ManualConnection, 'password'> | null>(null);
  const accountRequest = useRef<AbortController | null>(null);

  useEffect(() => () => {
    accountRequest.current?.abort();
    activeRef.current.feed?.stop();
  }, []);

  function select(next: Omit<Selection, 'scope'>) {
    if (next.feed === activeRef.current.feed && next.deviceId === activeRef.current.deviceId) return;
    activeRef.current.feed?.stop();
    const selection = { ...next, scope: activeRef.current.scope + 1 };
    activeRef.current = selection;
    setActive(selection);
    setError('');
  }

  function useSimulator() {
    select({ feed: simulator, kind: 'simulation', deviceId: 'demo-001', name: 'Demo device', managed: false });
  }

  function disconnect() {
    select({ ...activeRef.current, feed: null });
  }

  function connectManual(draft: ManualConnection) {
    try {
      const config = validateConnection({
        ...draft,
        deviceId: draft.deviceId.trim(),
        username: draft.username.trim() || undefined,
        password: draft.password || undefined,
        clientId: 'viewer-' + Crypto.randomUUID(),
      }, draft.deviceId.trim());
      const feed = new MqttFeed(config.deviceId, () => config, createMqttClient);
      select({ feed, kind: 'mqtt', deviceId: config.deviceId, name: config.deviceId, managed: false });
      setRecentDevices(previous => [config.deviceId, ...previous.filter(id => id !== config.deviceId)].slice(0, 8));
      setLastManual({ url: config.url, deviceId: config.deviceId, username: config.username ?? '' });
      return true;
    } catch (reason) {
      setError(reason instanceof ConnectionSetupError ? reason.message : 'Invalid MQTT configuration.');
      return false;
    }
  }

  async function connectAccount(url: string, token: string) {
    accountRequest.current?.abort();
    const request = new AbortController();
    accountRequest.current = request;
    // Changing identity must immediately revoke the local use of old grants.
    if (activeRef.current.managed) disconnect();
    setAccount(null);
    setAccountBusy(true);
    setError('');
    try {
      const api = new AccountApi(url, token, expoFetch);
      const devices = await api.devices(request.signal);
      if (!request.signal.aborted) setAccount({ api, devices });
    } catch (reason) {
      if (!request.signal.aborted) setError(reason instanceof ConnectionSetupError ? reason.message : 'Unable to connect the account.');
    } finally {
      if (!request.signal.aborted) setAccountBusy(false);
    }
  }

  function connectDevice(device: AccountDevice) {
    if (!account || !account.devices.some(item => item.id === device.id)) return;
    const api = account.api;
    const feed = new MqttFeed(device.id, signal => api.mqttSession(device.id, signal), createMqttClient);
    select({ feed, kind: 'mqtt', deviceId: device.id, name: device.name, managed: true });
  }

  async function refreshDevices() {
    if (!account) return;
    accountRequest.current?.abort();
    const request = new AbortController();
    accountRequest.current = request;
    setAccountBusy(true);
    setError('');
    try {
      const devices = await account.api.devices(request.signal);
      if (request.signal.aborted) return;
      if (activeRef.current.managed && !devices.some(device => device.id === activeRef.current.deviceId)) disconnect();
      setAccount({ api: account.api, devices });
    } catch (reason) {
      if (!request.signal.aborted) handleAccountError(reason);
    } finally {
      if (!request.signal.aborted) setAccountBusy(false);
    }
  }

  function signOut() {
    accountRequest.current?.abort();
    accountRequest.current = null;
    setAccount(null);
    setAccountBusy(false);
    if (activeRef.current.managed) disconnect();
  }

  function handleAccountError(reason: unknown) {
    if (reason instanceof AccountApiError && (reason.status === 401 || reason.status === 403)) {
      signOut();
    }
    setError(reason instanceof ConnectionSetupError ? reason.message : 'Unable to complete the account request.');
  }

  function changeProfile(next: MotionProfile) {
    simulator.setMotionProfile(next);
    setProfile(next);
  }

  return {
    active, account, accountBusy, error, recentDevices, lastManual, profile,
    useSimulator, disconnect, connectManual, connectAccount, connectDevice, refreshDevices, signOut, handleAccountError, changeProfile,
    pause: () => simulator.setScenario('paused'),
    resume: () => simulator.setScenario('live'),
  };
}

export type SourceController = ReturnType<typeof useSources>;
