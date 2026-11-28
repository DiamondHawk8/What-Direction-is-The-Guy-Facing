import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { SourceController } from '../useSources.ts';
import type { Snapshot } from '../core/viewer.ts';
import { useAppearance } from './AppearanceProvider.tsx';
import { AppText, Button, commonStyles, SectionTitle } from './components.tsx';
import { ConnectionField } from './ConnectionField.tsx';
import { DeviceSharing } from './DeviceSharing.tsx';

type Mode = 'simulation' | 'mqtt' | 'account';

export function SourceSettings({ sources, view }: { sources: SourceController; view: Snapshot }) {
  const { palette } = useAppearance();
  const { colors } = palette;
  const [mode, setMode] = useState<Mode>(sources.active.managed ? 'account' : sources.active.kind);
  const [url, setUrl] = useState(sources.lastManual?.url ?? '');
  const [deviceId, setDeviceId] = useState(sources.lastManual?.deviceId ?? '');
  const [username, setUsername] = useState(sources.lastManual?.username ?? '');
  const [password, setPassword] = useState('');
  const [apiUrl, setApiUrl] = useState('');
  const [accessToken, setAccessToken] = useState('');
  const [sharingDeviceId, setSharingDeviceId] = useState<string | null>(null);
  const sharingDevice = sources.account?.devices.find(device => device.id === sharingDeviceId && device.role === 'owner');

  return (
    <View style={[styles.panel, { borderColor: colors.border }]} testID="source-settings">
      <SectionTitle>Source & devices</SectionTitle>
      <View style={commonStyles.buttonRow}>
        {(['simulation', 'mqtt', 'account'] as const).map(value => (
          <Button
            key={value}
            label={value === 'simulation' ? 'Simulator' : value === 'mqtt' ? 'MQTT' : 'Account'}
            testID={'source-mode-' + value}
            secondary={mode !== value}
            selected={mode === value}
            onPress={() => setMode(value)}
          />
        ))}
      </View>
      <AppText style={[styles.note, { color: colors.secondary }]}>
        Active: {sources.active.name} · {view.connection}
      </AppText>

      {mode === 'simulation' && (
        <Button label="Use local simulator" onPress={sources.useSimulator} />
      )}

      {mode === 'mqtt' && (
        <View style={commonStyles.section}>
          <ConnectionField label="Broker WebSocket URL" value={url} onChange={setUrl} placeholder="wss://broker.example.com/mqtt" />
          <ConnectionField label="Device ID" value={deviceId} onChange={setDeviceId} placeholder="device-001" maximum={64} />
          {sources.recentDevices.length > 0 && (
            <>
              <SectionTitle>Recent device IDs</SectionTitle>
              <View style={commonStyles.buttonRow}>
                {sources.recentDevices.map(id => <Button key={id} label={id} secondary onPress={() => setDeviceId(id)} />)}
              </View>
            </>
          )}
          <ConnectionField label="Broker username" value={username} onChange={setUsername} maximum={256} />
          <ConnectionField label="Broker password" value={password} onChange={setPassword} secret maximum={4096} />
          <Button label="Connect MQTT" onPress={() => {
            if (sources.connectManual({ url, deviceId, username, password })) setPassword('');
          }} />
          <AppText style={[styles.note, { color: colors.secondary }]}>
            MQTT 5 over secure WebSockets. Enter viewer-only broker credentials; TLS verification stays enabled.
          </AppText>
        </View>
      )}

      {mode === 'account' && (
        <View style={commonStyles.section}>
          <AppText style={[styles.note, { color: colors.secondary }]}>
            Account API integration uses the proposed contract in the project documentation. A matching backend is required.
          </AppText>
          {!sources.account && (
            <>
              <ConnectionField label="Account API URL" value={apiUrl} onChange={setApiUrl} placeholder="https://api.example.com/" />
              <ConnectionField label="Account access token" value={accessToken} onChange={setAccessToken} secret maximum={4096} />
              <Button label={sources.accountBusy ? 'Loading devices…' : 'Connect account API'} disabled={sources.accountBusy} onPress={() => {
                const token = accessToken;
                setAccessToken('');
                void sources.connectAccount(apiUrl, token);
              }} />
            </>
          )}
          {sources.account && (
            <>
              <SectionTitle>Authorized devices</SectionTitle>
              {sources.account.devices.length === 0 && <AppText>No devices have been assigned or shared with this account.</AppText>}
              {sources.account.devices.map(device => (
                <View key={device.id} style={[styles.device, { borderColor: colors.border }]}>
                  <AppText style={styles.deviceName}>{device.name}</AppText>
                  <AppText style={[styles.note, { color: colors.secondary }]}>{device.id} · {device.role === 'owner' ? 'Owner' : 'Shared viewer'}</AppText>
                  <Button label={'View ' + device.name} secondary disabled={sources.accountBusy} onPress={() => sources.connectDevice(device)} />
                  {device.role === 'owner' && (
                    <Button label={sharingDeviceId === device.id ? 'Close sharing' : 'Manage sharing'} secondary onPress={() =>
                      setSharingDeviceId(sharingDeviceId === device.id ? null : device.id)
                    } />
                  )}
                </View>
              ))}
              <View style={commonStyles.buttonRow}>
                <Button label="Refresh devices" secondary disabled={sources.accountBusy} onPress={() => void sources.refreshDevices()} />
                <Button label="Disconnect account" secondary onPress={sources.signOut} />
              </View>
              {sharingDevice && <DeviceSharing api={sources.account.api} device={sharingDevice} onFailure={sources.handleAccountError} />}
            </>
          )}
        </View>
      )}

      {!!sources.error && <AppText accessibilityRole="alert" style={[styles.note, { color: colors.error }]}>{sources.error}</AppText>}
      {!!view.detail && <AppText accessibilityLiveRegion="polite" style={[styles.note, { color: colors.secondary }]}>{view.detail}</AppText>}
      <Button label="Disconnect source" secondary disabled={!sources.active.feed} onPress={sources.disconnect} />
      <AppText style={[styles.note, { color: colors.secondary }]}>
        Connection credentials stay in memory for this app session. Changing source or device clears the current reading and statistics.
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { gap: 14, paddingBottom: 22, borderBottomWidth: 1 },
  note: { fontSize: 12, lineHeight: 19 },
  device: { gap: 9, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  deviceName: { fontSize: 16, lineHeight: 23, fontWeight: '600' },
});
