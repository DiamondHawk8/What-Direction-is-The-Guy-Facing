import { ScrollView, StyleSheet, View } from 'react-native';
import type { ComponentType } from 'react';
import { useAppearance } from '../../ui/AppearanceProvider.tsx';
import { AppText, Button, commonStyles } from '../../ui/components.tsx';
import { GuyHologram } from '../../ui/hologram/GuyHologram.tsx';
import { RetroGuy, StandeeGuy } from './CosmeticFigures.tsx';
import type { SkinId } from './state.ts';

const skins: { id: SkinId; name: string; description: string; Figure: ComponentType<{ heading: number | null }> }[] = [
  { id: 'classic', name: 'Classic Guy', description: 'The standard issue Guy.', Figure: GuyHologram },
  { id: 'retro', name: 'Retro hologram', description: 'The original teal scan lines.', Figure: RetroGuy },
  { id: 'standee', name: 'Photo standee', description: 'One flat PNG doing its best impression of 3D.', Figure: StandeeGuy },
];

export function figureForSkin(id: SkinId) {
  return skins.find(skin => skin.id === id)?.Figure ?? GuyHologram;
}

export function SkinShop({ equipped, onEquip }: { equipped: SkinId; onEquip: (skin: SkinId) => void }) {
  const { palette: { colors } } = useAppearance();
  return (
    <ScrollView contentContainerStyle={commonStyles.page} testID="skin-shop">
      <AppText style={[commonStyles.body, { color: colors.secondary }]}>Skins appear in Figure and Both layouts.</AppText>
      {skins.map(({ id, name, description, Figure }) => (
        <View key={id} style={[styles.row, { borderColor: colors.border }]}>
          <View style={styles.preview} aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <Figure heading={153} />
          </View>
          <View style={styles.description}>
            <AppText style={styles.name}>{name}</AppText>
            <AppText style={[commonStyles.body, { color: colors.secondary }]}>{description}</AppText>
            <Button label={equipped === id ? 'Equipped' : 'Equip ' + name} disabled={equipped === id}
              selected={equipped === id} onPress={() => onEquip(id)} testID={'skin-' + id} />
          </View>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12, borderTopWidth: StyleSheet.hairlineWidth },
  preview: { width: 96, height: 142 },
  description: { flex: 1, gap: 8 },
  name: { fontSize: 17, fontWeight: '600' },
});
