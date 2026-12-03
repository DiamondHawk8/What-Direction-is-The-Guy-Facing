import { StyleSheet, View } from 'react-native';
import { useAppearance } from './AppearanceProvider.tsx';
import { AppText } from './components.tsx';
import { directionName, formatHeading } from './viewerPresentation.ts';
import { useDesktopLayout } from './useDesktopLayout.ts';
import type { HeadingMode } from '../core/relativeHeading.ts';

export function HeadingReading({ heading, mode = 'magnetic' }: { heading: number | null; mode?: HeadingMode }) {
  const { palette } = useAppearance();
  const desktop = useDesktopLayout();
  const direction = mode === 'relative' ? 'Relative to start' : heading === null ? null : directionName(heading);
  const bearing = formatHeading(heading) + (heading === null ? '' : '°');

  if (desktop) {
    return (
      <View>
        {direction && <AppText style={styles.desktopDirection}>{direction}</AppText>}
        <AppText testID="heading-value" style={[styles.bearing, styles.desktopBearing, { color: palette.colors.accent }]}>
          {bearing}
        </AppText>
      </View>
    );
  }

  return (
    <View style={styles.reading}>
      {mode === 'relative' && <AppText style={styles.relativeLabel}>Relative to start</AppText>}
      <AppText style={styles.direction}>
        {mode === 'magnetic' && direction && direction + ' · '}
        <AppText testID="heading-value" style={[styles.bearing, { color: palette.colors.accent }]}>
          {bearing}
        </AppText>
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  reading: { alignItems: 'center' },
  direction: { fontSize: 32, lineHeight: 41, fontWeight: '600', letterSpacing: -0.7, textAlign: 'center' },
  bearing: { fontVariant: ['tabular-nums'] },
  relativeLabel: { fontSize: 15, lineHeight: 22, fontWeight: '500' },
  desktopDirection: { fontSize: 30, lineHeight: 38, fontWeight: '600', letterSpacing: -0.6 },
  desktopBearing: { fontSize: 92, lineHeight: 106, fontWeight: '600', letterSpacing: -5 },
});
