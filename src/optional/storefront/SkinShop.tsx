import type { ComponentType } from 'react';
import { StyleSheet, View } from 'react-native';
import { useAppearance } from '../../ui/AppearanceProvider.tsx';
import { AppText, Button, commonStyles } from '../../ui/components.tsx';
import { GuyHologram } from '../../ui/hologram/GuyHologram.tsx';
import { useDesktopLayout } from '../../ui/useDesktopLayout.ts';
import { RetroGuy, StandeeGuy } from './CosmeticFigures.tsx';
import type { SkinId } from './state.ts';
import { PriceTag } from './PriceTag.tsx';

type FigureProps = { heading: number | null };
type Skin = { name: string; price: string; description: string; backdrop: string; Figure: ComponentType<FigureProps> };

const skins: Record<SkinId, Skin> = {
  standee: { name: 'The Original', price: 'Free', description: 'The Guy, photographed once. Circa 1783',
    backdrop: '#BCAB94', Figure: StandeeGuy },
  ivory: { name: 'Ivory Reserve', price: '$2.99', description: 'An archival cream finish. Hypnotically Modern.',
    backdrop: '#897768', Figure: props => <StandeeGuy {...props} print="ivory" /> },
  cerulean: { name: 'Cerulean No. 1', price: '$4.99', description: 'Hand-dyed by moving the blue slider a financially irresponsible distance.',
    backdrop: '#A7BECA', Figure: props => <StandeeGuy {...props} print="cerulean" /> },
  garnet: { name: 'Garnet Regalia', price: '$5.99', description: 'This one just looks really bad.',
    backdrop: '#CBA5A0', Figure: props => <StandeeGuy {...props} print="garnet" /> },
  malachite: { name: 'Malachite Estate', price: '$3.99', description: 'The exact green of a country club that declined his application.',
    backdrop: '#B6CAB4', Figure: props => <StandeeGuy {...props} print="malachite" /> },
  orchid: { name: 'Orchid After Hours', price: '$7.99', description: 'Eveningwear. The evening is optional. The purple is compulsory.',
    backdrop: '#C9B2CF', Figure: props => <StandeeGuy {...props} print="orchid" /> },
  classic: { name: 'Classic Guy', price: 'Free', description: 'Standard-issue geometry.',
    backdrop: '#393A39', Figure: GuyHologram },
  retro: { name: 'Retro hologram', price: '$1.99', description: 'The original teal scan lines.',
    backdrop: '#092123', Figure: RetroGuy },
};
const collections: { name: string; pieces: SkinId[] }[] = [
  { name: 'The Real Guy collection', pieces: ['standee', 'ivory', 'cerulean', 'garnet', 'malachite', 'orchid'] },
  { name: 'From the archive', pieces: ['classic', 'retro'] },
];

export function figureForSkin(id: SkinId) {
  return skins[id].Figure;
}

export function SkinShop({ equipped, onEquip }: {
  equipped: SkinId; onEquip: (skin: SkinId) => void;
}) {
  const { palette: { colors } } = useAppearance();
  const desktop = useDesktopLayout();
  return (
    <View style={styles.stack} testID="skin-shop">
      <View style={styles.intro}>
        <AppText accessibilityRole="header" style={commonStyles.heading}>Cosmetics</AppText>
        <AppText style={[commonStyles.body, { color: colors.secondary }]}>Equip a look for Figure and Both layouts.</AppText>
      </View>
      {collections.map(collection => (
        <View key={collection.name} style={commonStyles.section}>
          <AppText accessibilityRole="header" style={styles.collection}>{collection.name}</AppText>
          <View style={desktop ? styles.grid : styles.stack}>
            {collection.pieces.map(id => {
              const { name, price, description, backdrop, Figure } = skins[id];
              const selected = equipped === id;
              return (
                <View key={id} style={[styles.card, desktop && styles.desktopCard,
                  { backgroundColor: colors.surface, borderColor: selected ? colors.accent : colors.border }]}>
                  <View style={[styles.preview, { backgroundColor: backdrop }]}>
                    <View style={styles.figure} aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                      <Figure heading={163} />
                    </View>
                    <PriceTag price={price} />
                  </View>
                  <View style={styles.caption}>
                    <AppText style={styles.name}>{name}</AppText>
                    <AppText style={[commonStyles.body, styles.description, { color: colors.secondary }]}>{description}</AppText>
                    <Button label={selected ? 'Equipped' : 'Equip ' + name} disabled={selected}
                      secondary={!selected} selected={selected} onPress={() => onEquip(id)} testID={'skin-' + id} />
                  </View>
                </View>
              );
            })}
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  intro: { gap: 4 },
  collection: { fontSize: 20, fontWeight: '600' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 16 },
  stack: { gap: 16 },
  card: { borderWidth: 1, borderRadius: 14, overflow: 'hidden' },
  desktopCard: { width: '31.8%' },
  preview: { height: 195, alignItems: 'stretch', justifyContent: 'center' },
  figure: { flex: 1 },
  caption: { flex: 1, padding: 16, gap: 9 },
  description: { flexGrow: 1 },
  name: { fontSize: 21, fontWeight: '600' },
});
