import { useEffect, useState, useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';
import * as Crypto from 'expo-crypto';
import { fetch as expoFetch } from 'expo/fetch';
import { AccountApi } from './accounts/api.ts';
import { desktopAccountFetch } from './accounts/desktop.ts';
import { SIMULATOR_ID, SourceSession } from './accounts/session.ts';
import { createMqttClient } from './sources/mqttClient.ts';
import { SimulatorFeed } from './sources/simulator.ts';
import type { MotionProfile } from './sources/motion.ts';

function configuredApi(): AccountApi | null {
  const url = process.env.EXPO_PUBLIC_API_BASE_URL;
  if (!url) return null;
  try {
    const useDesktopRelay = Platform.OS === 'web' && process.env.EXPO_PUBLIC_WDITGF_DESKTOP === '1';
    const request = useDesktopRelay ? desktopAccountFetch(url, window.location.origin, expoFetch) : expoFetch;
    return new AccountApi(url, null, request);
  } catch {
    return null;
  }
}

export function useSources() {
  const [{ api, simulator, session }] = useState(() => {
    const api = configuredApi();
    const simulator = new SimulatorFeed(SIMULATOR_ID, () => Crypto.randomUUID());
    return { api, simulator, session: new SourceSession(api, simulator, createMqttClient) };
  });
  const state = useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot);
  const [profile, setProfile] = useState<MotionProfile>('everyday');

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') session.checkSessionExpiry();
    });
    return () => {
      subscription.remove();
      session.dispose();
    };
  }, [session]);

  return {
    ...state,
    accountAvailable: api !== null,
    authenticate: session.authenticate,
    refreshDevices: session.refreshDevices,
    connectDevice: session.connectDevice,
    sharingFailed: session.sharingFailed,
    signOut: session.signOut,
    useSimulator: session.useSimulator,
    disconnect: session.disconnect,
    profile,
    changeProfile(next: MotionProfile) {
      simulator.setMotionProfile(next);
      setProfile(next);
    },
    pause: () => simulator.setScenario('paused'),
    resume: () => simulator.setScenario('live'),
  };
}

export type SourceController = ReturnType<typeof useSources>;
