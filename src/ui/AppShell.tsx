import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { PanResponder, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useSources } from '../useSources.ts';
import { activitySourceLabel, describeSource } from '../core/source.ts';
import { STALE_MS } from '../core/contract.ts';
import { restrictHeadingAge } from '../core/headingAge.ts';
import { useViewer } from '../useViewer.ts';
import { useActivity } from '../useActivity.ts';
import { useAppearance } from './AppearanceProvider.tsx';
import { AppText } from './components.tsx';
import { Icon } from './Icon.tsx';
import { ViewerScreen } from './ViewerScreen.tsx';
import { ActivityScreen } from './ActivityScreen.tsx';
import { SettingsScreen } from './SettingsScreen.tsx';
import { SignInScreen, SourceChooser } from './SourceChooser.tsx';
import { tabs, tabAfterSwipe } from './navigation.ts';
import { TurnChallenge } from './TurnChallenge.tsx';

export type AppShellProps = {
  headerAction?: ReactNode;
  renderActivityDetails?: (details: ReactNode) => ReactNode;
  backgroundArt?: ReactNode;
  settingsExtras?: ReactNode;
  maxHeadingAgeMs?: number;
};

export function AppShell({
  headerAction, renderActivityDetails, backgroundArt, settingsExtras, maxHeadingAgeMs = STALE_MS,
}: AppShellProps) {
  const { palette } = useAppearance();
  const { colors } = palette;
  const [activeTab, setActiveTab] = useState(0);
  const sources = useSources();
  const { active } = sources;
  const signInScreen = !sources.account && !active;
  const tab = tabs[activeTab];
  const kind = active?.feed.kind ?? null;
  const engineView = useViewer(active?.feed ?? null, active?.deviceId ?? null);
  const view = restrictHeadingAge(engineView, maxHeadingAgeMs);
  const source = kind ? describeSource(kind, view?.sample?.source) : null;
  const { activity, collecting, toggleCollection, resetActivity } = useActivity(view, sources.scope, kind);
  const openViewer = () => setActiveTab(0);

  useEffect(() => {
    if (active?.feed.kind === 'mqtt' || signInScreen) setActiveTab(0);
  }, [active, signInScreen]);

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
      {backgroundArt}
      <StatusBar style={palette.dark ? 'light' : 'dark'} />
      <SafeAreaView style={[styles.shell, { backgroundColor: backgroundArt ? 'transparent' : colors.background }]}>
        <View style={styles.header}>
          <AppText accessibilityRole="header" style={styles.title}>
            {signInScreen ? 'What Direction Is The Guy Facing?' : tab.id === 'viewer' ? active?.name ?? 'The Guy' : tab.label}
          </AppText>
          <View style={styles.headerActions}>
            {source?.simulated && <View style={[styles.demo, { borderColor: colors.border }]}>
              <AppText style={[styles.demoText, { color: colors.secondary }]}>Simulated</AppText>
            </View>}
            {!signInScreen && headerAction}
          </View>
        </View>

        <View style={styles.content} {...(!signInScreen && swipe.panHandlers)} testID="page-content">
          {signInScreen && <SignInScreen sources={sources} />}
          {!signInScreen && tab.id !== 'settings' && !active && <SourceChooser sources={sources} onView={openViewer} />}
          {!signInScreen && tab.id === 'viewer' && view && source && (
            <ViewerScreen key={sources.scope} view={view} source={source} maxHeadingAgeMs={maxHeadingAgeMs} />
          )}
          {!signInScreen && tab.id === 'challenge' && view && source && (
            <TurnChallenge key={sources.scope} view={view} simulated={source.simulated} />
          )}
          {!signInScreen && tab.id === 'activity' && active && kind && (
            <ActivityScreen
              key={sources.scope}
              activity={activity}
              sourceLabel={activitySourceLabel(activity, kind)}
              collecting={collecting}
              onToggleCollection={kind === 'mqtt' ? toggleCollection : undefined}
              onReset={resetActivity}
              onBackToLive={openViewer}
              renderDetails={renderActivityDetails}
            />
          )}
          {!signInScreen && tab.id === 'settings' && (
            <SettingsScreen
              view={view} source={source} sources={sources} onView={openViewer} extras={settingsExtras}
            />
          )}
        </View>

        {!signInScreen && <View style={[styles.tabBar, { borderTopColor: colors.border }]} accessibilityRole="tablist">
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
        </View>}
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
