import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import type { AccountApi, AccountDevice, DeviceShare } from '../accounts/api.ts';
import { useAppearance } from './AppearanceProvider.tsx';
import { AppText, Button, commonStyles, SectionTitle } from './components.tsx';
import { ConnectionField } from './ConnectionField.tsx';

export function DeviceSharing({ api, device, onFailure }: {
  api: AccountApi;
  device: AccountDevice;
  onFailure: (api: AccountApi, reason: unknown) => void;
}) {
  const { palette } = useAppearance();
  const [shares, setShares] = useState<DeviceShare[]>([]);
  const [viewerId, setViewerId] = useState('');
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  const failure = useRef(onFailure);
  failure.current = onFailure;

  useEffect(() => {
    const controller = new AbortController();
    request.current = controller;
    setShares([]);
    setBusy(true);
    api.shares(device.id, controller.signal).then(result => {
      if (!controller.signal.aborted) setShares(result);
    }).catch(reason => {
      if (!controller.signal.aborted) failure.current(api, reason);
    }).finally(() => {
      if (!controller.signal.aborted) setBusy(false);
    });
    return () => {
      controller.abort();
      request.current?.abort();
    };
  }, [api, device.id]);

  async function changeSharing(action: (signal: AbortSignal) => Promise<void>) {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    try {
      await action(controller.signal);
      const result = await api.shares(device.id, controller.signal);
      if (!controller.signal.aborted) {
        setShares(result);
        setViewerId('');
      }
    } catch (reason) {
      if (!controller.signal.aborted) failure.current(api, reason);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  if (device.role !== 'owner') return null;
  return (
    <View style={commonStyles.section}>
      <SectionTitle>Sharing · {device.name}</SectionTitle>
      <AppText style={[commonStyles.body, { color: palette.colors.secondary }]}>
        View-only access. The server and broker enforce permissions.
      </AppText>
      {busy && <AppText>Updating sharing…</AppText>}
      {!busy && shares.length === 0 && <AppText>No shared viewers.</AppText>}
      {shares.map(share => (
        <View key={share.id} style={commonStyles.section}>
          <AppText>{share.viewerId}</AppText>
          <Button label="Remove access" secondary disabled={busy} onPress={() =>
            void changeSharing(signal => api.removeShare(device.id, share.id, signal))
          } />
        </View>
      ))}
      <ConnectionField label="Viewer account ID" value={viewerId} onChange={setViewerId} maximum={128} />
      <Button label="Grant viewer access" disabled={busy || !viewerId.trim()} onPress={() =>
        void changeSharing(signal => api.addShare(device.id, viewerId, signal))
      } />
    </View>
  );
}
