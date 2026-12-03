import { StyleSheet, View } from 'react-native';
import type { ReactNode } from 'react';
import { useAppearance } from './AppearanceProvider.tsx';
import { HeadingVisual } from './HeadingVisual.tsx';
import { useDesktopLayout } from './useDesktopLayout.ts';
import type { HeadingMode } from '../core/relativeHeading.ts';

export function HeadingWorkspace({ heading, compact, intro, children, mode = 'magnetic', referenceId }: {
  heading: number | null;
  mode?: HeadingMode;
  referenceId?: string | null;
  compact?: boolean;
  intro?: ReactNode;
  children: ReactNode;
}) {
  const desktop = useDesktopLayout();
  const { palette: { colors } } = useAppearance();
  // Remount any custom figure on reference changes; never interpolate the reset as a turn.
  const visual = <HeadingVisual key={`${mode}:${referenceId ?? ''}`} heading={heading} compact={compact} mode={mode} />;

  if (!desktop) return <>{intro}{visual}{children}</>;

  return (
    <View style={styles.columns} testID="desktop-heading-workspace">
      <View style={[styles.stage, { backgroundColor: colors.surface }]}>{visual}</View>
      <View style={styles.information}>
        {intro}
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  columns: { flexDirection: 'row', alignItems: 'center', gap: 48 },
  stage: { flex: 1.35, minWidth: 0, borderRadius: 18, overflow: 'hidden', padding: 14 },
  information: { flex: 1, minWidth: 0, gap: 20 },
});
