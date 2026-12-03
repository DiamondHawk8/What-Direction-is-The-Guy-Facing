import { useState } from 'react';
import type { ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import type { Snapshot } from '../core/viewer.ts';
import type { SourceDescription } from '../core/source.ts';
import { useAppearance } from './AppearanceProvider.tsx';
import { AppText, commonStyles, DetailRow } from './components.tsx';
import { HeadingReading } from './HeadingReading.tsx';
import { HeadingWorkspace } from './HeadingWorkspace.tsx';
import { formatAge, readingStatus } from './viewerPresentation.ts';
import { useDesktopLayout } from './useDesktopLayout.ts';

export function ViewerScreen({ view, source, maxHeadingAgeMs, heading, children }: {
  children?: ReactNode;
  view: Snapshot;
  source: SourceDescription;
  maxHeadingAgeMs: number;
  heading: number | null;
}) {
  const { palette: { colors } } = useAppearance();
  const desktop = useDesktopLayout();
  const [showDetails, setShowDetails] = useState(false);
  const status = readingStatus(view.state, source);
  const statusColor = status.tone === 'positive' ? colors.accent
    : status.tone === 'error' ? colors.error
    : status.tone === 'warning' ? colors.warning : colors.secondary;

  return (
    <ScrollView contentContainerStyle={[commonStyles.page, styles.page, desktop && commonStyles.desktopPage]} testID="viewer-page">
      <HeadingWorkspace heading={heading}>
        <View style={[styles.reading, desktop && styles.desktopReading]}>
          <HeadingReading heading={heading} />
          <View style={styles.statusLabel}>
            {heading !== null && <View style={[styles.dot, { backgroundColor: statusColor }]} />}
            <AppText accessibilityLiveRegion="polite" style={[styles.statusText, { color: statusColor }]}>
              {status.label}
            </AppText>
          </View>
          {heading !== null && view.sample?.source === 'usb_gateway' && (
            <AppText style={[styles.statusText, { color: colors.secondary }]}>Approximate magnetic heading</AppText>
          )}
        </View>

        {children}
        <View>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: showDetails }}
            onPress={() => setShowDetails(open => !open)}
            style={styles.detailsButton}
          >
            <AppText style={{ color: colors.secondary }}>Connection details</AppText>
            <AppText style={{ color: colors.secondary }}>{showDetails ? '−' : '+'}</AppText>
          </Pressable>
          {showDetails && (
            <View testID="connection-details">
              <DetailRow label="Device ID" value={view.deviceId} />
              <DetailRow label="Source" value={source.label} />
              <DetailRow label="Transport" value={view.connection} />
              <DetailRow label="Freshness limit" value={`${maxHeadingAgeMs / 1_000} s`} />
              <DetailRow label="Last usable update" value={formatAge(view.ageMs)} />
              {view.lastUsableAt && <DetailRow label="Measured at (UTC)" value={view.lastUsableAt} />}
              {view.gateway?.timestamp && <DetailRow label="Tracker status at (UTC)" value={view.gateway.timestamp} />}
              {!!view.detail && (
                <AppText style={[commonStyles.body, styles.detail, { color: colors.secondary }]}>{view.detail}</AppText>
              )}
            </View>
          )}
        </View>
      </HeadingWorkspace>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { gap: 18 },
  reading: { alignItems: 'center', gap: 6 },
  desktopReading: { alignItems: 'flex-start' },
  statusLabel: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  dot: { width: 5, height: 5, borderRadius: 3 },
  statusText: { fontSize: 13, lineHeight: 19, fontWeight: '500', textAlign: 'center' },
  detailsButton: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 44 },
  detail: { marginTop: 12 },
});
