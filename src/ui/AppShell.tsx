import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { PanResponder, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { THE_GUY_DEVICE_ID } from '../accounts/api.ts';
import { useSources } from '../useSources.ts';
import type { SourceController } from '../useSources.ts';
import { activitySourceLabel, describeSource } from '../core/source.ts';
import { useViewer } from '../useViewer.ts';
import { useActivity } from '../useActivity.ts';
import { useAppearance } from './AppearanceProvider.tsx';
import { AppText, Button, commonStyles } from './components.tsx';
import { Icon } from './Icon.tsx';
import { ViewerScreen } from './ViewerScreen.tsx';
import { ActivityScreen } from './ActivityScreen.tsx';
import { SettingsScreen } from './SettingsScreen.tsx';
import { tabs, tabAfterSwipe } from './navigation.ts';

export type AppShellProps = {
  headerAction?: ReactNode;
  renderActivityDetails?: (details: ReactNode) => ReactNode;
};

function ChooseSource({ sources, openSettings }: { sources: SourceController; openSettings: () => void }) {
  const { palette } = useAppearance();
  const canViewTheGuy = sources.account?.devices?.some(device => device.id === THE_GUY_DEVICE_ID) ?? false;
  return (
    <ScrollView contentContainerStyle={commonStyles.page} testID="choose-source">
      {sources.error ? (
        <AppText accessibilityRole="alert" style={[commonStyles.body, { color: palette.colors.error }]}>{sources.error}</AppText>
      ) : !canViewTheGuy && (
        <AppText style={commonStyles.body}>
          {sources.account ? 'Choose an authorized device or try the local simulator.' :
            sources.accountAvailable ? 'Sign in to see your devices, or try the local simulator.' : 'Try the local simulator.'}
        </AppText>
      )}
      <View style={commonStyles.buttonRow}>
        {sources.accountAvailable && (
          <Button
            label={canViewTheGuy ? 'View The Guy' : sources.account ? 'Choose a device' : 'Sign in'}
            disabled={canViewTheGuy && sources.pending !== null}
            onPress={canViewTheGuy ? () => { sources.connectDevice(THE_GUY_DEVICE_ID); } : openSettings}
          />
        )}
        <Button label="Use local simulator" secondary={sources.accountAvailable} onPress={sources.useSimulator} />
      </View>
    </ScrollView>
  );
}

export function AppShell({ headerAction, renderActivityDetails }: AppShellProps) {
  const { palette } = useAppearance();
  const { colors } = palette;
  const [activeTab, setActiveTab] = useState(0);
  const sources = useSources();
  const { active } = sources;
  const kind = active?.feed.kind ?? null;
  const view = useViewer(active?.feed ?? null, active?.deviceId ?? null);
  const source = kind ? describeSource(kind, view?.sample?.source) : null;
  const { activity, collecting, toggleCollection, resetActivity } = useActivity(view, sources.scope, kind);
  const swipe = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_, gesture) =>
      Math.abs(gesture.dx) > 18 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.8,
    onPanResponderRelease: (_, gesture) => {
      // React Native reuses gesture state after this callback. Capture values before React runs the state updater.
      const { dx, dy } = gesture;
      setActiveTab(current => tabAfterSwipe(current, dx, dy));
    },
  }), []);

  return (
    <View style={[styles.backdrop, { backgroundColor: colors.background }]}>
      <StatusBar style={palette.dark ? 'light' : 'dark'} />
      <SafeAreaView style={[styles.shell, { backgroundColor: colors.background }]}>
        <View style={styles.header}>
          <AppText accessibilityRole="header" style={styles.title}>
            {activeTab === 0 ? 'The Guy' : tabs[activeTab].label}
          </AppText>
          <View style={styles.headerActions}>
            {source && <View style={[styles.demo, { borderColor: colors.border }]}>
              <AppText style={[styles.demoText, { color: colors.secondary }]}>{source.badge}</AppText>
            </View>}
            {headerAction}
          </View>
        </View>

        <View style={styles.content} {...swipe.panHandlers} testID="page-content">
          {activeTab < 2 && !active && <ChooseSource sources={sources} openSettings={() => setActiveTab(2)} />}
          {activeTab === 0 && view && source && <ViewerScreen view={view} source={source} />}
          {activeTab === 1 && active && kind && (
            <ActivityScreen
              activity={activity}
              sourceLabel={activitySourceLabel(activity, kind)}
              deviceId={active.deviceId}
              collecting={collecting}
              onToggleCollection={kind === 'mqtt' ? toggleCollection : undefined}
              onReset={resetActivity}
              renderDetails={renderActivityDetails}
            />
          )}
          {activeTab === 2 && (
            <SettingsScreen
              view={view} source={source} sources={sources} onView={() => setActiveTab(0)}
            />
          )}
        </View>

        <View style={[styles.tabBar, { borderTopColor: colors.border }]} accessibilityRole="tablist">
          {tabs.map((tab, index) => {
            const selected = index === activeTab;
            const color = selected ? colors.accent : colors.secondary;
            return (
              <Pressable
                key={tab.id}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                accessibilityLabel={tab.label}
                onPress={() => setActiveTab(index)}
                style={({ pressed }) => [styles.tab, pressed && { opacity: 0.65 }]}
              >
                <Icon name={tab.id} color={color} />
                <AppText style={[styles.tabLabel, { color }]}>{tab.label}</AppText>
                {selected && <View style={[styles.selectedMark, { backgroundColor: color }]} />}
              </Pressable>
            );
          })}
        </View>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, alignItems: 'center' },
  shell: { flex: 1, width: '100%', maxWidth: 520 },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 22, paddingTop: 18, paddingBottom: 18, gap: 12,
  },
  title: { fontSize: 28, lineHeight: 36, fontWeight: '700', letterSpacing: -0.7, flexShrink: 1 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  demo: { borderWidth: 1, borderRadius: 5, paddingHorizontal: 7, paddingVertical: 4 },
  demoText: { fontSize: 9, lineHeight: 13, letterSpacing: 1, fontWeight: '600' },
  content: { flex: 1, overflow: 'hidden' },
  tabBar: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 7 },
  tab: { flex: 1, minHeight: 60, alignItems: 'center', justifyContent: 'center', gap: 4, paddingBottom: 5 },
  tabLabel: { fontSize: 10, lineHeight: 15, fontWeight: '600' },
  selectedMark: { width: 3, height: 3, borderRadius: 2, position: 'absolute', bottom: 1 },
});
