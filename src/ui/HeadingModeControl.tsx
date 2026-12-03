import { StyleSheet, View } from 'react-native';
import type { Snapshot } from '../core/viewer.ts';
import type { HeadingMode } from '../core/relativeHeading.ts';
import { liveRelative } from '../core/relativeHeading.ts';
import { useAppearance } from './AppearanceProvider.tsx';
import { AppText, Button, commonStyles } from './components.tsx';

export function HeadingModeControl({ mode, onChange, view }: {
  mode: HeadingMode;
  onChange: (mode: HeadingMode) => void;
  view: Snapshot;
}) {
  const { palette: { colors } } = useAppearance();
  const relative = liveRelative(view);
  let detail = 'Click the B2 joystick straight down, release, and keep the board level and still for 2–3 seconds. B1 resets the board.';
  if (view.state !== 'LIVE') detail = 'Waiting for a fresh reading from the board.';
  else if (!relative) detail = 'This source does not provide relative readings. Magnetic mode is available.';
  else if (relative.zero_state === 'pending') detail = 'Hold still — setting zero.';
  else if (relative.zero_state === 'retry') detail = 'Zero not changed. Click B2 straight down, release, and keep the board still to try again.';
  else if (relative.zero_state === 'ready') detail = 'Clockwise from start. Press center again to set a new start.';

  return (
    <View style={styles.section} testID="heading-mode-control">
      <View style={commonStyles.buttonRow} accessibilityLabel="Heading display">
        <Button label="Magnetic" selected={mode === 'magnetic'} secondary={mode !== 'magnetic'}
          onPress={() => onChange('magnetic')} testID="heading-mode-magnetic" />
        <Button label="Relative" selected={mode === 'relative'} secondary={mode !== 'relative'}
          onPress={() => onChange('relative')} testID="heading-mode-relative" />
      </View>
      {mode === 'relative' && (
        <AppText accessibilityLiveRegion="polite" style={[styles.detail, { color: colors.secondary }]}
          testID="zero-guidance">{detail}</AppText>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 10, alignItems: 'center' },
  detail: { fontSize: 13, lineHeight: 19, textAlign: 'center', maxWidth: 420 },
});
