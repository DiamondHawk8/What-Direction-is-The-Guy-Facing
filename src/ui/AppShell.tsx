import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { PanResponder, StyleSheet, View } from 'react-native';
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
import { AppTabs } from './AppTabs.tsx';
import { ViewerScreen } from './ViewerScreen.tsx';
import { ActivityScreen } from './ActivityScreen.tsx';
import { SettingsScreen } from './SettingsScreen.tsx';
import { SignInScreen, SourceChooser } from './SourceChooser.tsx';
import { tabs, tabAfterSwipe } from './navigation.ts';
import { TurnChallenge } from './TurnChallenge.tsx';
import { useDesktopLayout } from './useDesktopLayout.ts';

import { adjustedHeading } from '../core/headingOffset.ts';
import { useHeadingOffset } from '../useHeadingOffset.ts';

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
  const desktop = useDesktopLayout();
  const [activeTab, setActiveTab] = useState(0);
  const sources = useSources();
  const { offset, applyOffset } = useHeadingOffset();
  const { active } = sources;
  const signInScreen = !sources.account && !active;
  const tab = tabs[activeTab];
  const kind = active?.feed.kind ?? null;
  const engineView = useViewer(active?.feed ?? null, active?.deviceId ?? null);
  const view = restrictHeadingAge(engineView, maxHeadingAgeMs);
  const heading = adjustedHeading(view?.heading ?? null, offset);
  const source = kind ? describeSource(kind, view?.sample?.source) : null;
  const { activity, collecting, toggleCollection, resetActivity } = useActivity(view, sources.scope, kind, offset);
  const openViewer = () => setActiveTab(0);
  const title = signInScreen ? 'What Direction Is The Guy Facing?'
    : desktop || tab.id === 'viewer' ? active?.name ?? 'The Guy' : tab.label;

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
      <SafeAreaView style={[
        styles.shell, desktop && styles.desktopShell, { backgroundColor: backgroundArt ? 'transparent' : colors.background },
      ]}>
        <View style={[styles.header, desktop && styles.desktopHeader]}>
          <AppText accessibilityRole="header" numberOfLines={desktop && !signInScreen ? 1 : undefined} style={styles.title}>
            {title}
          </AppText>
          {desktop && !signInScreen && <AppTabs activeTab={activeTab} onSelect={setActiveTab} desktop />}
          <View style={styles.headerActions}>
            {source?.simulated && <View style={[styles.demo, { borderColor: colors.border }]}>
              <AppText style={[styles.demoText, { color: colors.secondary }]}>Simulated</AppText>
            </View>}
            {!signInScreen && headerAction}
          </View>
        </View>

        <View style={styles.content} {...(!signInScreen && !desktop && swipe.panHandlers)} testID="page-content">
          {signInScreen && <SignInScreen sources={sources} />}
          {!signInScreen && tab.id !== 'settings' && !active && <SourceChooser sources={sources} onView={openViewer} />}
          {!signInScreen && tab.id === 'viewer' && view && source && (
            <ViewerScreen key={sources.scope} view={view} source={source} maxHeadingAgeMs={maxHeadingAgeMs} heading={heading} />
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
              offset={offset} onOffset={applyOffset}
            />
          )}
        </View>

        {!desktop && !signInScreen && <AppTabs activeTab={activeTab} onSelect={setActiveTab} desktop={false} />}
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, alignItems: 'center' },
  shell: { flex: 1, width: '100%', maxWidth: 520 },
  desktopShell: { maxWidth: 1320 },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 22, paddingTop: 18, paddingBottom: 18, gap: 12,
  },
  desktopHeader: { paddingHorizontal: 40, minHeight: 84, gap: 20 },
  title: { fontSize: 28, lineHeight: 36, fontWeight: '700', letterSpacing: -0.7, flexShrink: 1 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  demo: { borderWidth: 1, borderRadius: 5, paddingHorizontal: 7, paddingVertical: 4 },
  demoText: { fontSize: 9, lineHeight: 13, letterSpacing: 1, fontWeight: '600' },
  content: { flex: 1, overflow: 'hidden' },
});
