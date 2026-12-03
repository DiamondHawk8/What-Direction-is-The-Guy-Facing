import { useState } from 'react';
import { View } from 'react-native';
import { parseHeadingAge } from '../../core/headingAge.ts';
import { useAppearance } from '../../ui/AppearanceProvider.tsx';
import { AppText, Button, commonStyles, SectionTitle } from '../../ui/components.tsx';
import { ConnectionField } from '../../ui/ConnectionField.tsx';

export function FreshnessControl({ limit, onLimit }: { limit: number; onLimit: (milliseconds: number) => void }) {
  const { palette: { colors } } = useAppearance();
  const [text, setText] = useState(String(limit / 1_000));
  const parsed = parseHeadingAge(text);

  function apply(milliseconds: number) {
    onLimit(milliseconds);
    setText(String(milliseconds / 1_000));
  }

  return (
    <View style={commonStyles.section} testID="plus-freshness">
      <SectionTitle>Guy Plus · Freshness</SectionTitle>
      <AppText style={[commonStyles.body, { color: colors.secondary }]}>
        Accept headings younger than your limit. Choose 0.1 to 3 seconds.
      </AppText>
      <View style={commonStyles.buttonRow}>
        <Button label="0.5 s" secondary={limit !== 500} selected={limit === 500} onPress={() => apply(500)} />
        <Button label="1 s" secondary={limit !== 1_000} selected={limit === 1_000} onPress={() => apply(1_000)} />
        <Button label="3 s" secondary={limit !== 3_000} selected={limit === 3_000} onPress={() => apply(3_000)} />
      </View>
      <ConnectionField label="Maximum age in seconds" value={text} onChange={setText} maximum={6} keyboardType="decimal-pad" />
      <Button label="Apply limit" secondary disabled={parsed === null || limit === parsed} onPress={() => {
        if (parsed !== null) apply(parsed);
      }} />
    </View>
  );
}
