import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { useAppearance } from './AppearanceProvider.tsx';
import { Compass } from './Compass.tsx';
import { GuyHologram } from './hologram/GuyHologram.tsx';
import { useDesktopLayout } from './useDesktopLayout.ts';
import type { HeadingMode } from '../core/relativeHeading.ts';

export function HeadingVisual({ heading, compact = false, mode = 'magnetic' }: {
  heading: number | null; compact?: boolean; mode?: HeadingMode;
}) {
  const { preferences, Figure = GuyHologram } = useAppearance();
  const { height } = useWindowDimensions();
  const desktop = useDesktopLayout();
  const narrowHeight = compact ? Math.max(150, Math.min(210, height * 0.25))
    : Math.max(190, Math.min(360, height * 0.40));
  const figureHeight = desktop ? Math.max(240, Math.min(540, height * 0.63)) : narrowHeight;

  return (
    <View style={[styles.visual, { height: figureHeight }]}
      aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {preferences.layout !== 'compass' && (
        <View style={preferences.layout === 'split' ? styles.splitFigure : styles.fullFigure} testID="guy-hologram">
          <Figure heading={heading} />
        </View>
      )}
      {preferences.layout !== 'figure' && (
        <View style={preferences.layout === 'split' ? styles.splitCompass : styles.fullCompass} testID="compass-widget">
          <Compass heading={heading} mode={mode} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  visual: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center' },
  fullFigure: { width: '100%', height: '100%' },
  fullCompass: { height: '95%', aspectRatio: 1, maxWidth: '100%' },
  splitFigure: { width: '64%', height: '100%' },
  splitCompass: { width: '36%', aspectRatio: 1 },
});
