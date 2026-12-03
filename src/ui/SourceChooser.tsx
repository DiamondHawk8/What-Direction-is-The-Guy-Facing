import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import type { SourceController } from '../useSources.ts';
import { AccountForm } from './AccountForm.tsx';
import { useAppearance } from './AppearanceProvider.tsx';
import { AppText, Button, commonStyles } from './components.tsx';
import { useDesktopLayout } from './useDesktopLayout.ts';

export function SignInScreen({ sources }: { sources: SourceController }) {
  const { palette: { colors } } = useAppearance();
  const desktop = useDesktopLayout();

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.fill}>
      <ScrollView
        contentContainerStyle={[commonStyles.page, styles.welcome, desktop && styles.desktopForm]}
        keyboardShouldPersistTaps="handled"
        testID="sign-in-screen"
      >
        <AppText style={[commonStyles.body, { color: colors.secondary }]}>
          Sign in to see which direction The Guy is facing.
        </AppText>
        <AccountForm sources={sources} />
        {!!sources.error && (
          <AppText accessibilityRole="alert" style={{ color: colors.error }}>{sources.error}</AppText>
        )}
        <Button label="Try a simulation" secondary onPress={sources.useSimulator} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

export function SourceChooser({ sources, onView }: { sources: SourceController; onView: () => void }) {
  const { palette: { colors } } = useAppearance();
  const desktop = useDesktopLayout();
  const devices = sources.account?.devices;
  const loading = sources.pending === 'devices';
  const hasDevices = !!devices?.length;
  const title = loading && !devices ? 'Finding your trackers…'
    : hasDevices ? 'Choose a tracker' : 'No trackers available';

  return (
    <ScrollView contentContainerStyle={[commonStyles.page, desktop && styles.desktopForm]} testID="choose-source">
      <View style={commonStyles.section}>
        <AppText accessibilityRole="header" style={commonStyles.heading}>{title}</AppText>
        {!!sources.error && (
          <AppText accessibilityRole="alert" style={{ color: colors.error }}>{sources.error}</AppText>
        )}
        {!loading && !hasDevices && !sources.error && (
          <AppText style={[commonStyles.body, { color: colors.secondary }]}>
            This account has no trackers to view. Refresh to check for access.
          </AppText>
        )}
        {devices?.map(device => (
          <Button key={device.id} label={'View ' + device.name} disabled={loading} onPress={() => {
            if (sources.connectDevice(device.id)) onView();
          }} />
        ))}
      </View>
      <View style={commonStyles.buttonRow}>
        <Button label={loading ? 'Refreshing…' : 'Refresh'} secondary disabled={loading}
          onPress={() => void sources.refreshDevices()} />
        <Button label="Try a simulation" secondary onPress={() => {
          sources.useSimulator();
          onView();
        }} />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  welcome: { paddingTop: 32, gap: 28 },
  desktopForm: { width: '100%', maxWidth: 520, alignSelf: 'center', paddingTop: 52 },
});
