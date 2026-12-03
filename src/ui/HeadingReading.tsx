import { StyleSheet, View } from 'react-native';
import { useAppearance } from './AppearanceProvider.tsx';
import { AppText } from './components.tsx';
import { directionName, formatHeading } from './viewerPresentation.ts';

export function HeadingReading({ heading }: { heading: number | null }) {
  const { palette } = useAppearance();
  return (
    <View style={styles.reading}>
      <AppText style={styles.direction}>
        {heading !== null && directionName(heading) + ' · '}
        <AppText testID="heading-value" style={[styles.bearing, { color: palette.colors.accent }]}>
          {formatHeading(heading)}{heading !== null ? '°' : ''}
        </AppText>
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  reading: { alignItems: 'center' },
  direction: { fontSize: 32, lineHeight: 41, fontWeight: '600', letterSpacing: -0.7, textAlign: 'center' },
  bearing: { fontVariant: ['tabular-nums'] },
});
