import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import type { ReactNode } from 'react';
import Svg, { Line, Polyline } from 'react-native-svg';
import type { Activity, HeadingFrame } from '../core/activity.ts';
import { DIRECTION_LABELS, favoriteDirection } from '../core/activity.ts';
import { useAppearance } from './AppearanceProvider.tsx';
import { AppText, Button, commonStyles, SectionTitle } from './components.tsx';
import { HeadingReplay } from './HeadingReplay.tsx';
import { useDesktopLayout } from './useDesktopLayout.ts';

function HistoryChart({ headings }: { headings: number[] }) {
  const { palette } = useAppearance();
  const desktop = useDesktopLayout();
  // Break at north instead of drawing a false full rotation from 359° to 0°.
  const paths: string[][] = [[]];
  headings.forEach((heading, index) => {
    if (index > 0 && Math.abs(heading - headings[index - 1]) > 180) paths.push([]);
    const x = 8 + index / Math.max(1, headings.length - 1) * 284;
    const y = 112 - heading / 360 * 100;
    paths[paths.length - 1].push(x + ',' + y);
  });
  return (
    <Svg width="100%" height={desktop ? 210 : 125} viewBox="0 0 300 125" aria-hidden>
      {[12, 62, 112].map(y => (
        <Line key={y} x1={8} x2={292} y1={y} y2={y} stroke={palette.colors.border} />
      ))}
      {paths.map((points, index) => (
        <Polyline key={index} points={points.join(' ')} fill="none" stroke={palette.colors.accent} strokeWidth={2} />
      ))}
    </Svg>
  );
}

export function ActivityScreen({ activity, sourceLabel, collecting, onToggleCollection, onReset, onBackToLive, renderDetails = details => details }: {
  activity: Activity;
  sourceLabel: string;
  collecting: boolean;
  onToggleCollection?: () => void;
  onReset: () => void;
  onBackToLive: () => void;
  renderDetails?: (details: ReactNode) => ReactNode;
}) {
  const { palette } = useAppearance();
  const desktop = useDesktopLayout();
  const { colors } = palette;
  const pageStyle = [commonStyles.page, desktop && commonStyles.desktopPage];
  const [replay, setReplay] = useState<HeadingFrame[] | null>(null);
  const source = <AppText style={[commonStyles.body, { color: colors.secondary }]}>{sourceLabel}</AppText>;

  if (replay && collecting) {
    return <HeadingReplay frames={replay} onBackToLive={() => {
      setReplay(null);
      onBackToLive();
    }} />;
  }

  if (!collecting) {
    return (
      <ScrollView contentContainerStyle={pageStyle} testID="activity-page">
        {source}
        <View style={commonStyles.section}>
          <SectionTitle>Activity is off</SectionTitle>
          <AppText style={[commonStyles.body, { color: colors.secondary }]}>
            {onToggleCollection
              ? 'Collect direction counts and the last 60 readings in memory for this connection.'
              : 'Connect a device to enable activity collection.'}
          </AppText>
          {onToggleCollection && (
            <View style={desktop && commonStyles.buttonRow}>
              <Button label="Start collecting activity" onPress={onToggleCollection} />
            </View>
          )}
        </View>
      </ScrollView>
    );
  }

  return (
    <ScrollView contentContainerStyle={pageStyle} testID="activity-page">
      {source}
      <View style={[styles.summary, { borderColor: colors.border }]}>
        <View style={styles.metric}>
          <SectionTitle>Most faced</SectionTitle>
          <AppText style={[styles.number, { color: colors.accent }]}>{favoriteDirection(activity)}</AppText>
        </View>
        <View style={styles.metric}>
          <SectionTitle>Samples observed</SectionTitle>
          <AppText testID="sample-count" style={styles.number}>{activity.samples}</AppText>
        </View>
      </View>

      {activity.samples === 0 && (
        <AppText style={[commonStyles.body, { color: colors.secondary }]}>Waiting for usable readings. Expired or unavailable readings are not counted.</AppText>
      )}

      {activity.recent.length > 1 && (
        <View style={desktop && commonStyles.buttonRow}>
          <Button label="Replay recent headings" onPress={() => setReplay(activity.recent)} />
        </View>
      )}

      {renderDetails(
        <View style={[commonStyles.section, desktop && styles.analysisColumns]}>
          <View style={[commonStyles.section, desktop && styles.analysisPanel]}>
            <View style={styles.sectionRow}>
              <SectionTitle>Direction breakdown</SectionTitle>
            </View>
            {activity.bins.map((count, index) => {
              const percentage = activity.samples === 0 ? 0 : Math.round(count / activity.samples * 100);
              return (
                <View key={index} style={styles.barRow} accessible accessibilityLabel={DIRECTION_LABELS[index] + ': ' + percentage + '% of samples'}>
                  <AppText style={styles.barLabel}>{DIRECTION_LABELS[index]}</AppText>
                  <View style={[styles.track, { backgroundColor: colors.surfaceMuted }]}>
                    <View style={[styles.bar, { backgroundColor: colors.accent, width: percentage + '%' }]} />
                  </View>
                  <AppText style={[styles.percentage, { color: colors.secondary }]}>{percentage}%</AppText>
                </View>
              );
            })}
            <AppText style={[styles.note, { color: colors.secondary }]}>Share of observed samples, not time spent facing each direction.</AppText>
          </View>
          <View style={[commonStyles.section, desktop && styles.analysisPanel]}>
            <SectionTitle>Last 60 readings</SectionTitle>
            {activity.recent.length > 1 ? (
              <View accessible accessibilityLabel={'Heading history, ' + activity.recent.length + ' readings, latest ' + activity.recent.at(-1)?.heading.toFixed(1) + ' degrees.'}>
                <HistoryChart headings={activity.recent.map(frame => frame.heading)} />
              </View>
            ) : <AppText style={commonStyles.body}>Waiting for more readings.</AppText>}
            <View style={styles.sectionRow}>
              <AppText style={[styles.note, { color: colors.secondary }]}>Older</AppText>
              <AppText style={[styles.note, { color: colors.secondary }]}>Latest · 0–360°</AppText>
            </View>
          </View>
        </View>
      )}
      <View style={desktop ? commonStyles.buttonRow : commonStyles.section}>
        {onToggleCollection && <Button label="Stop and clear activity" onPress={onToggleCollection} secondary />}
        <Button label="Reset session statistics" onPress={onReset} secondary disabled={activity.samples === 0} />
      </View>
      <AppText style={[styles.note, { color: colors.secondary }]}>Stored in memory only. Changing source or device starts new statistics.</AppText>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  summary: { flexDirection: 'row', flexWrap: 'wrap', gap: 24, paddingVertical: 20, borderTopWidth: 1, borderBottomWidth: 1 },
  analysisColumns: { flexDirection: 'row', alignItems: 'flex-start', gap: 48 },
  analysisPanel: { flex: 1, minWidth: 0 },
  metric: { flex: 1, minWidth: 120, gap: 12 },
  number: { fontSize: 40, lineHeight: 50, fontWeight: '400', fontVariant: ['tabular-nums'] },
  sectionRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  barRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 24 },
  barLabel: { width: 26, fontSize: 12 },
  track: { flex: 1, height: 6, borderRadius: 3, overflow: 'hidden' },
  bar: { height: '100%', borderRadius: 3 },
  percentage: { width: 36, textAlign: 'right', fontSize: 12, fontVariant: ['tabular-nums'] },
  note: { fontSize: 12, lineHeight: 18 },
});
