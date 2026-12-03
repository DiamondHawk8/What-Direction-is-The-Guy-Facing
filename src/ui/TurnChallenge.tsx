import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import type { Snapshot } from '../core/viewer.ts';
import { advanceTurn, startTurn, TURN_TARGET } from '../core/turnChallenge.ts';
import type { Turn } from '../core/turnChallenge.ts';
import { useAppearance } from './AppearanceProvider.tsx';
import { AppText, Button, commonStyles } from './components.tsx';
import { HeadingReading } from './HeadingReading.tsx';
import { HeadingWorkspace } from './HeadingWorkspace.tsx';
import { useDesktopLayout } from './useDesktopLayout.ts';

export function TurnChallenge({ view, simulated }: { view: Snapshot; simulated: boolean }) {
  const { palette: { colors } } = useAppearance();
  const desktop = useDesktopLayout();
  const [turn, setTurn] = useState<Turn | null>(null);

  useEffect(() => {
    setTurn(current => current && advanceTurn(current, view));
  }, [view]);

  const degrees = turn?.degrees ?? 0;
  const progress = Math.max(0, Math.min(TURN_TARGET, Math.round(degrees)));
  const canStart = view.state === 'LIVE';
  let message = simulated ? 'Simulated readings drive this practice round.'
    : 'Turn the STM32 clockwise until the bar fills, then hold the board steady.';
  if (!canStart) message = 'Waiting for a fresh heading.';
  if (turn?.phase === 'paused') message = 'Paused. The next fresh heading sets a new starting point.';
  if (turn?.hold && turn.phase === 'turning') message = 'Hold it steady…';
  if (turn?.phase === 'complete') message = 'Challenge complete!';

  return (
    <ScrollView contentContainerStyle={[commonStyles.page, desktop && commonStyles.desktopPage]} testID="turn-challenge">
      <HeadingWorkspace heading={view.heading} compact intro={
        <View style={commonStyles.section}>
          <AppText accessibilityRole="header" style={commonStyles.heading}>Turn The Guy 90° clockwise</AppText>
          <AppText accessibilityLiveRegion="polite" style={[commonStyles.body, { color: colors.secondary }]}>
            {message}
          </AppText>
        </View>
      }>
        <HeadingReading heading={view.heading} />
        {turn && (
          <View style={commonStyles.section}>
            <View
              accessibilityRole="progressbar"
              accessibilityLabel="Clockwise turn"
              accessibilityValue={{ min: 0, max: TURN_TARGET, now: progress }}
              style={[styles.track, { backgroundColor: colors.surfaceMuted }]}
            >
              <View style={[styles.progress, { backgroundColor: colors.accent, width: `${progress / TURN_TARGET * 100}%` }]} />
            </View>
            <AppText style={styles.turn}>
              {Math.round(Math.abs(degrees))}° {degrees < 0 ? 'counterclockwise' : 'clockwise'}
            </AppText>
          </View>
        )}
        <Button
          label={turn?.phase === 'complete' ? 'Play again' : turn ? 'Restart challenge' : 'Start challenge'}
          disabled={!canStart}
          onPress={() => setTurn(startTurn(view))}
        />
      </HeadingWorkspace>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  track: { height: 8, borderRadius: 4, overflow: 'hidden' },
  progress: { height: '100%', borderRadius: 4 },
  turn: { textAlign: 'center', fontVariant: ['tabular-nums'] },
});
