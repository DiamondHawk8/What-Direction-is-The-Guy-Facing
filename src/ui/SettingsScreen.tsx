import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useState } from 'react';
import type { ReactNode } from 'react';
import type { Snapshot } from '../core/viewer.ts';
import type { LayoutId, ThemeId } from '../core/preferences.ts';
import type { MotionProfile } from '../sources/motion.ts';
import type { SourceDescription } from '../core/source.ts';
import type { SourceController } from '../useSources.ts';
import { SourceSettings } from './SourceSettings.tsx';
import { ConnectionField } from './ConnectionField.tsx';
import { adjustedHeading, parseHeadingOffset } from '../core/headingOffset.ts';
import { useAppearance } from './AppearanceProvider.tsx';
import { AppText, Button, commonStyles, DetailRow, SectionTitle } from './components.tsx';
import { palettes } from './theme.ts';
import { formatHeading, readingStatus } from './viewerPresentation.ts';
import { useDesktopLayout } from './useDesktopLayout.ts';

const themeOptions: ThemeId[] = ['ink', 'paper', 'blue'];
const layoutOptions: { id: LayoutId; label: string }[] = [
  { id: 'figure', label: 'Figure' },
  { id: 'compass', label: 'Compass' },
  { id: 'split', label: 'Both' },
];
const motionOptions: { id: MotionProfile; label: string }[] = [
  { id: 'everyday', label: 'Everyday' },
  { id: 'restless', label: 'Restless' },
  { id: 'still', label: 'Still' },
];

type SettingsProps = {
  view: Snapshot | null;
  source: SourceDescription | null;
  sources: SourceController;
  onView: () => void;
  extras?: ReactNode;
  offset: number;
  onOffset: (degrees: number) => void;
};

export function SettingsScreen({ view, source, sources, onView, extras, offset, onOffset }: SettingsProps) {
  const { profile, changeProfile: onProfile, pause: onPause, resume: onResume } = sources;
  const { palette, preferences, dispatch } = useAppearance();
  const { colors } = palette;
  const desktop = useDesktopLayout();
  const [offsetText, setOffsetText] = useState(String(offset));
  const enteredOffset = parseHeadingOffset(offsetText);
  const raw = view?.heading ?? null;
  const corrected = adjustedHeading(raw, offset);

  function applyOffset(value: number) {
    onOffset(value);
    setOffsetText(String(value));
  }

  const adjustment = (
    <View style={commonStyles.section} testID="heading-adjustment">
      <SectionTitle>Heading adjustment</SectionTitle>
      <AppText style={[commonStyles.body, { color: colors.secondary }]}>
        Point the tracker and phone in the same direction. Enter the phone bearing minus the tracker bearing.
      </AppText>
      <DetailRow label="Tracker bearing" value={raw === null ? '—' : formatHeading(raw) + '°'} />
      <DetailRow label="Adjusted bearing" value={corrected === null ? '—' : formatHeading(corrected) + '°'} />
      <ConnectionField label="Offset in degrees" value={offsetText} onChange={setOffsetText}
        placeholder="e.g. −15 or +20" keyboardType={Platform.OS === 'ios' ? 'numbers-and-punctuation' : 'default'}
        onSubmitEditing={() => { if (enteredOffset !== null) applyOffset(enteredOffset); }} />
      {enteredOffset === null && <AppText style={{ color: colors.secondary }}>Enter a number from −360 to +360.</AppText>}
      <View style={styles.options}>
        <Button label="Apply offset" disabled={enteredOffset === null || enteredOffset === offset}
          onPress={() => { if (enteredOffset !== null) applyOffset(enteredOffset); }} />
        <Button label="Reset to 0°" secondary disabled={offset === 0 && offsetText === '0'} onPress={() => applyOffset(0)} />
      </View>
    </View>
  );
  const appearance = (
    <>
      <View style={commonStyles.section}>
        <SectionTitle>Appearance</SectionTitle>
        <View style={styles.options}>
          {themeOptions.map(id => {
            const option = palettes[id];
            const selected = preferences.theme === id && palette.name === option.name;
            return (
              <Pressable
                key={id}
                accessibilityRole="button"
                accessibilityLabel={option.name + ' theme'}
                accessibilityState={{ selected }}
                testID={'theme-' + id}
                onPress={() => dispatch({ type: 'theme', value: id })}
                style={[styles.themeOption, { borderColor: selected ? colors.accent : colors.border }]}
              >
                <View style={[styles.swatch, { backgroundColor: option.colors.background }]}>
                  <View style={[styles.swatchLine, { backgroundColor: option.colors.accent }]} />
                  <View style={[styles.swatchShort, { backgroundColor: option.colors.ink }]} />
                </View>
                <AppText style={styles.optionLabel}>{option.name}{selected ? ' ✓' : ''}</AppText>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={commonStyles.section}>
        <SectionTitle>Viewer layout</SectionTitle>
        <View style={styles.options}>
          {layoutOptions.map(option => (
            <Button
              key={option.id}
              label={option.label}
              testID={'layout-' + option.id}
              secondary={preferences.layout !== option.id}
              selected={preferences.layout === option.id}
              onPress={() => dispatch({ type: 'layout', value: option.id })}
            />
          ))}
        </View>
      </View>

      {extras}
    </>
  );

  const simulator = sources.active?.feed.kind === 'simulation' && view && source && (
    <View style={[styles.section, { borderColor: colors.border }]}>
      <SectionTitle>Simulator movement</SectionTitle>
      <View style={styles.options}>
        {motionOptions.map(option => (
          <Button
            key={option.id}
            label={option.label}
            testID={'motion-' + option.id}
            secondary={profile !== option.id}
            selected={profile === option.id}
            onPress={() => onProfile(option.id)}
          />
        ))}
      </View>
      <AppText style={[styles.note, { color: colors.secondary }]}>
        {profile === 'everyday' ? 'Holds, quick turns, and small corrections.'
          : profile === 'restless' ? 'More frequent and sharper turns.' : 'A steady bearing with slight sensor noise.'}
      </AppText>
      <View style={styles.options}>
        <Button label="Pause samples" onPress={onPause} secondary disabled={view.connection !== 'connected'} />
        <Button label="Resume samples" onPress={onResume} secondary disabled={view.connection !== 'connected'} />
      </View>
      <AppText accessibilityLiveRegion="polite" style={[styles.note, { color: colors.secondary }]}>{readingStatus(view.state, source).label}</AppText>
      <AppText style={[styles.note, { color: colors.secondary }]}>Pausing samples lets the heading expire while the simulator is connected.</AppText>
    </View>
  );

  const about = (
    <View style={[styles.section, { borderColor: colors.border }]}>
      <SectionTitle>About</SectionTitle>
      <DetailRow label="Version" value="0.1.0" />
      <Button label="Reset appearance" secondary onPress={() => dispatch({ type: 'reset' })} />
    </View>
  );
  const account = <SourceSettings sources={sources} onView={onView} />;

  return (
    <ScrollView contentContainerStyle={[commonStyles.page, desktop && commonStyles.desktopPage]}
      keyboardShouldPersistTaps="handled" testID="settings-page">
      {desktop ? (
        <View style={styles.desktopColumns} testID="desktop-settings">
          <View style={styles.desktopSection}>{account}{simulator}</View>
          <View style={styles.desktopSection}>{adjustment}{appearance}{about}</View>
        </View>
      ) : <>{adjustment}{account}{appearance}{simulator}{about}</>}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  desktopColumns: { flexDirection: 'row', gap: 48 },
  desktopSection: { flex: 1, minWidth: 0, gap: 22 },
  themeOption: { flex: 1, minWidth: 74, borderWidth: 1.5, borderRadius: 10, padding: 7, gap: 10 },
  swatch: { height: 62, borderRadius: 5, padding: 12, justifyContent: 'center', gap: 7 },
  swatchLine: { width: '60%', height: 5, borderRadius: 2 },
  swatchShort: { width: '40%', height: 3, borderRadius: 2 },
  optionLabel: { fontSize: 12, lineHeight: 18, textAlign: 'center', paddingBottom: 3 },
  section: { gap: 12, paddingTop: 22, borderTopWidth: 1 },
  note: { fontSize: 12, lineHeight: 19 },
});
