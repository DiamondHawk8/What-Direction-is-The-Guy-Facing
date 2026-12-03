import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { THE_GUY_DEVICE_ID } from '../accounts/api.ts';
import type { SourceController } from '../useSources.ts';
import { useAppearance } from './AppearanceProvider.tsx';
import { AccountForm } from './AccountForm.tsx';
import { AppText, Button, commonStyles, SectionTitle } from './components.tsx';
import { DeviceSharing } from './DeviceSharing.tsx';
import { DeviceViewers } from './DeviceViewers.tsx';

export function SourceSettings({ sources, onView }: {
  sources: SourceController;
  onView: () => void;
}) {
  const { palette } = useAppearance();
  const { colors } = palette;
  const { account, active, pending } = sources;
  const [sharingDeviceId, setSharingDeviceId] = useState<string | null>(null);
  const sharingDevice = account?.devices?.find(device => device.id === sharingDeviceId && device.role === 'owner');

  return (
    <View style={[styles.panel, { borderColor: colors.border }]} testID="source-settings">
      <SectionTitle>Source & devices</SectionTitle>
      <View style={commonStyles.buttonRow}>
        {active?.feed.kind !== 'simulation' && <Button label="Try a simulation" secondary onPress={() => {
          sources.useSimulator();
          onView();
        }} />}
        {active && <Button label="Disconnect" secondary onPress={() => {
          sources.disconnect();
          onView();
        }} />}
      </View>

      {account ? (
        <View style={commonStyles.section}>
          <AppText style={styles.deviceName}>{account.user.login}</AppText>
          <View style={styles.accountId}>
            <SectionTitle>Account ID</SectionTitle>
            <AppText selectable style={[styles.note, { color: colors.secondary }]}>{account.user.id}</AppText>
          </View>
          <View style={commonStyles.buttonRow}>
            <Button
              label={pending === 'devices' ? 'Loading devices…' : 'Refresh devices'}
              onPress={() => void sources.refreshDevices()}
              disabled={pending !== null}
              secondary
            />
            <Button label="Sign out" secondary onPress={() => {
              setSharingDeviceId(null);
              void sources.signOut();
            }} />
          </View>
          <SectionTitle>Authorized devices</SectionTitle>
          {account.devices?.length === 0 && <AppText>No trackers are available to this account.</AppText>}
          {account.devices?.map(device => (
            <View key={device.id} style={[styles.device, { borderColor: colors.border }]}>
              <AppText style={styles.deviceName}>{device.name}</AppText>
              <AppText style={[styles.note, { color: colors.secondary }]}>
                {device.role === 'owner' ? 'Owner' : device.id === THE_GUY_DEVICE_ID ? 'Viewer' : 'Shared viewer'}
              </AppText>
              <View style={commonStyles.buttonRow}>
                <Button label={'View ' + device.name} disabled={pending !== null} onPress={() => {
                  if (sources.connectDevice(device.id)) onView();
                }} />
                {device.role === 'owner' && (
                  <Button
                    label={sharingDeviceId === device.id ? 'Close access settings' :
                      device.id === THE_GUY_DEVICE_ID ? 'Manage viewers' : 'Manage sharing'}
                    secondary
                    onPress={() => setSharingDeviceId(sharingDeviceId === device.id ? null : device.id)}
                  />
                )}
              </View>
            </View>
          ))}
          {sharingDevice?.id === THE_GUY_DEVICE_ID && (
            <DeviceViewers api={account.api} ownerLogin={account.user.login} onFailure={sources.sharingFailed} />
          )}
          {sharingDevice && sharingDevice.id !== THE_GUY_DEVICE_ID && (
            <DeviceSharing api={account.api} device={sharingDevice} onFailure={sources.sharingFailed} />
          )}
        </View>
      ) : <AccountForm sources={sources} />}

      {!!sources.error && <AppText accessibilityRole="alert" style={[styles.note, { color: colors.error }]}>{sources.error}</AppText>}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { gap: 14, paddingBottom: 22, borderBottomWidth: 1 },
  note: { fontSize: 12, lineHeight: 19 },
  accountId: { gap: 2 },
  device: { gap: 9, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  deviceName: { fontSize: 16, lineHeight: 23, fontWeight: '600' },
});
