import { Image, StyleSheet, View } from 'react-native';
import { useAppearance } from '../../ui/AppearanceProvider.tsx';
import { AppText, Button, commonStyles } from '../../ui/components.tsx';
import { useDesktopLayout } from '../../ui/useDesktopLayout.ts';
import { previewCatalog } from './catalog.ts';
import type { ProductId } from './catalog.ts';
import { goldPhoto } from './GoldFoil.tsx';
import { PriceTag } from './PriceTag.tsx';

export function FeaturedExtras({ previews, onToggle }: {
  previews: Record<ProductId, boolean>;
  onToggle: (product: ProductId) => void;
}) {
  const { palette: { colors } } = useAppearance();
  const desktop = useDesktopLayout();
  return (
    <View style={commonStyles.section} testID="shop-extras">
      <AppText accessibilityRole="header" style={commonStyles.heading}>Featured extras</AppText>
      <AppText style={[commonStyles.body, { color: colors.secondary }]}>No refunds. No returns. No exchanges.</AppText>
      <View style={[styles.products, desktop && styles.grid]}>
        {previewCatalog.map(product => {
          const enabled = previews[product.id];
          return (
            <View key={product.id} style={[styles.card, desktop && styles.column,
              { backgroundColor: colors.surface, borderColor: enabled ? colors.accent : colors.border }]}>
              <View style={[styles.art, { backgroundColor: product.id === 'plus' ? '#402644' : '#D9E4DD' }]}>
                {product.id === 'gold'
                  ? <Image source={goldPhoto} resizeMode="cover" accessible={false} style={styles.gold} />
                  : <AppText aria-hidden style={[styles.mark, product.id === 'plus' ? styles.plus : styles.lowercase]}>
                      {product.id === 'plus' ? 'Guy⁺' : 'Aa → aa'}
                    </AppText>}
                <PriceTag price={product.price} />
              </View>
              <View style={styles.caption}>
                <AppText style={styles.name}>{product.name}</AppText>
                <AppText style={[commonStyles.body, styles.description, { color: colors.secondary }]}>{product.description}</AppText>
                <Button label={enabled ? 'Stop ' + product.name + ' preview' : 'Preview ' + product.name}
                  testID={'preview-' + product.id} selected={enabled} secondary={enabled} onPress={() => onToggle(product.id)} />
              </View>
            </View>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  products: { gap: 16 },
  grid: { flexDirection: 'row' },
  card: { borderWidth: 1, borderRadius: 14, overflow: 'hidden' },
  column: { flex: 1, minWidth: 0 },
  art: { height: 96, justifyContent: 'center', paddingHorizontal: 18 },
  gold: { position: 'absolute', width: '100%', height: '100%', left: 0, top: 0 },
  mark: { fontSize: 34, fontWeight: '700', letterSpacing: -1.5 },
  plus: { color: '#F8D5A0', fontFamily: 'Georgia' },
  lowercase: { color: '#2C473B' },
  caption: { flex: 1, padding: 16, gap: 9 },
  name: { fontSize: 21, fontWeight: '600' },
  description: { flexGrow: 1 },
});
