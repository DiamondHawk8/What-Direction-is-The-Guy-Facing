import { ScrollView, StyleSheet, View } from 'react-native';
import type { ComponentType } from 'react';
import { useAppearance } from '../../ui/AppearanceProvider.tsx';
import { AppText, Button, commonStyles } from '../../ui/components.tsx';
import { useDesktopLayout } from '../../ui/useDesktopLayout.ts';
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
  const desktop = useDesktopLayout();
  return (
    <ScrollView contentContainerStyle={commonStyles.page} testID="skin-shop">
      <AppText style={[commonStyles.body, { color: colors.secondary }]}>Skins appear in Figure and Both layouts.</AppText>
      <View style={desktop ? styles.desktopGrid : styles.rows}>
        {skins.map(({ id, name, description, Figure }) => (
          <View key={id} style={[styles.row, desktop && styles.desktopCard, { borderColor: colors.border }]}>
            <View style={[styles.preview, desktop && styles.desktopPreview]} aria-hidden accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants">
              <Figure heading={153} />
            </View>
            <View style={styles.description}>
              <AppText style={styles.name}>{name}</AppText>
              <AppText style={[commonStyles.body, desktop && styles.desktopDescription, { color: colors.secondary }]}
              >{description}</AppText>
              <Button label={equipped === id ? 'Equipped' : 'Equip ' + name} disabled={equipped === id}
                selected={equipped === id} onPress={() => onEquip(id)} testID={'skin-' + id} />
            </View>
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  rows: { gap: 22 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12, borderTopWidth: StyleSheet.hairlineWidth },
  desktopGrid: { flexDirection: 'row', gap: 20 },
  desktopCard: { flex: 1, minWidth: 0, flexDirection: 'column', alignItems: 'stretch' },
  preview: { width: 96, height: 142 },
  desktopPreview: { width: '100%', height: 204 },
  description: { flex: 1, gap: 8 },
  desktopDescription: { minHeight: 42 },
  name: { fontSize: 17, fontWeight: '600' },
});
