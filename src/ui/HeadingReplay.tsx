import { useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import type { HeadingFrame } from '../core/activity.ts';
import { replayDelay } from '../core/activity.ts';
import { AppText, Button, commonStyles } from './components.tsx';
import { HeadingReading } from './HeadingReading.tsx';
import { HeadingWorkspace } from './HeadingWorkspace.tsx';
import { useDesktopLayout } from './useDesktopLayout.ts';

export function HeadingReplay({ frames, onBackToLive }: { frames: HeadingFrame[]; onBackToLive: () => void }) {
  const desktop = useDesktopLayout();
  const [index, setIndex] = useState(0);
  const frame = frames[index];
  const next = frames[index + 1];

  useEffect(() => {
    if (!next) return;
    const timer = setTimeout(() => setIndex(index + 1), replayDelay(frame, next));
    return () => clearTimeout(timer);
  }, [frame, index, next]);

  return (
    <ScrollView contentContainerStyle={[commonStyles.page, desktop && commonStyles.desktopPage]} testID="heading-replay">
      <HeadingWorkspace heading={frame.heading} compact intro={
        <View style={commonStyles.section}>
          <AppText accessibilityRole="header" style={commonStyles.heading}>Replay</AppText>
          <AppText style={commonStyles.body}>
            {frame.source === 'simulator' ? 'Simulated heading' : 'Recorded heading'} · {index + 1} of {frames.length}
          </AppText>
        </View>
      }>
        <HeadingReading heading={frame.heading} />
        <View style={commonStyles.buttonRow}>
          <Button label="Back to live" onPress={onBackToLive} />
          {!next && <Button label="Replay again" secondary onPress={() => setIndex(0)} />}
        </View>
      </HeadingWorkspace>
    </ScrollView>
  );
}
