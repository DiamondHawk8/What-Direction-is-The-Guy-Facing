import { useEffect } from 'react';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle } from 'react-native-svg';
import { useAppearance } from '../../ui/AppearanceProvider.tsx';
import { AppText, Button, commonStyles } from '../../ui/components.tsx';
import { useDesktopLayout } from '../../ui/useDesktopLayout.ts';
import type { ProductId } from './catalog.ts';
import type { SkinId, StorefrontState } from './state.ts';
import { ExtrasScreen } from './ExtrasScreen.tsx';
import { SkinShop } from './SkinShop.tsx';

export type OffersView = 'menu' | 'extras' | 'skins' | null;

export function OffersButton({ unread, onPress }: { unread: boolean; onPress: () => void }) {
  const { palette } = useAppearance();
  return (
    <Pressable
      testID="offers-button"
      accessibilityRole="button"
      accessibilityLabel={unread ? 'Offers and extras, 1 unread notification' : 'Offers and extras'}
      accessibilityHint="Opens the offers menu"
      onPress={onPress}
      style={({ pressed }) => [
        styles.trigger,
        { backgroundColor: palette.colors.surfaceMuted, opacity: pressed ? 0.65 : 1 },
      ]}
    >
      <Svg width={24} height={24} viewBox="0 0 24 24" aria-hidden>
        {[5, 12, 19].map(x => <Circle key={x} cx={x} cy={12} r={1.6} fill={palette.colors.ink} />)}
      </Svg>
      {unread && (
        <View testID="offer-badge" style={[styles.badge, { backgroundColor: palette.colors.accent }]}>
          <AppText style={[styles.badgeText, { color: palette.colors.onAccent }]}>1</AppText>
        </View>
      )}
    </Pressable>
  );
}

type OffersOverlayProps = {
  view: OffersView;
  state: StorefrontState;
  onClose: () => void;
  onBrowse: () => void;
  onShop: () => void;
  onBack: () => void;
  onDismissOffer: () => void;
  onToggle: (product: ProductId) => void;
  onEquip: (skin: SkinId) => void;
  onShowOffer: () => void;
};

export function OffersOverlay({
  view, state, onClose, onBrowse, onShop, onBack, onDismissOffer, onToggle, onEquip, onShowOffer,
}: OffersOverlayProps) {
  const { palette } = useAppearance();
  const { colors } = palette;
  const { height } = useWindowDimensions();
  const desktop = useDesktopLayout();
  const menu = view === 'menu';
  const shop = view === 'skins';

  useEffect(() => {
    if (Platform.OS !== 'web' || view === null) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [view, onClose]);

  return (
    <Modal visible={view !== null} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Dismiss offers"
          onPress={onClose}
          style={styles.backdrop}
          testID="offers-backdrop"
        />
        <SafeAreaView style={styles.safeArea} pointerEvents="box-none">
          <View
            pointerEvents="box-none"
            style={[
              styles.modalColumn, desktop && styles.desktopColumn,
              { justifyContent: menu ? 'flex-start' : desktop ? 'center' : 'flex-end' },
            ]}
          >
            <View
              testID={menu ? 'offers-menu' : shop ? 'cosmetic-shop-dialog' : 'extras-sheet'}
              accessibilityViewIsModal
              style={[
                styles.panel,
                { backgroundColor: colors.surface, borderColor: colors.border },
                menu ? [styles.menu, { marginTop: height < 500 ? 8 : 64 }] : styles.sheet,
                desktop && !menu && styles.desktopSheet,
              ]}
            >
              <View style={[styles.panelHeader, { borderBottomColor: colors.border }]}>
                {!menu && (
                  <Pressable accessibilityRole="button" accessibilityLabel="Back to offers" onPress={onBack} style={styles.close}>
                    <AppText style={[styles.backText, { color: colors.secondary }]}>‹</AppText>
                  </Pressable>
                )}
                <AppText accessibilityRole="header" style={styles.panelTitle}>
                  {menu ? 'Offers & extras' : shop ? 'Cosmetic shop' : 'Extras'}
                </AppText>
                <Pressable accessibilityRole="button" accessibilityLabel="Close offers" onPress={onClose} style={styles.close}>
                  <AppText style={[styles.closeText, { color: colors.secondary }]}>×</AppText>
                </Pressable>
              </View>

              {menu ? (
                <ScrollView contentContainerStyle={styles.menuContent}>
                  {state.offerVisible ? (
                    <View style={[styles.offer, { borderColor: colors.border }]} testID="sample-offer">
                      <AppText style={[styles.offerLabel, { color: colors.accent }]}>SAMPLE NOTIFICATION</AppText>
                      <AppText style={styles.offerTitle}>Gold mode. Now 0% off.</AppText>
                      <AppText style={[commonStyles.body, { color: colors.secondary }]}>Same price. Louder announcement.</AppText>
                      <AppText style={[styles.note, { color: colors.secondary }]}>UI preview only. No real promotion or payment.</AppText>
                      <Button label="Dismiss notification" secondary onPress={onDismissOffer} />
                    </View>
                  ) : (
                    <AppText style={[commonStyles.body, { color: colors.secondary }]}>No new offers.</AppText>
                  )}
                  <Button label="Browse extras" onPress={onBrowse} />
                  <Button label="Cosmetic shop" secondary onPress={onShop} />
                </ScrollView>
              ) : shop ? (
                <SkinShop equipped={state.skin} onEquip={onEquip} />
              ) : (
                <ExtrasScreen previews={state.previews} onToggle={onToggle} onShowOffer={onShowOffer} />
              )}
            </View>
          </View>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  trigger: {
    width: 44, height: 44, borderRadius: 22,
    alignItems: 'center', justifyContent: 'center',
  },
  badge: {
    position: 'absolute', top: -2, right: -2,
    minWidth: 17, height: 17, borderRadius: 9,
    alignItems: 'center', justifyContent: 'center',
  },
  badgeText: { fontSize: 10, lineHeight: 14, fontWeight: '700' },
  overlay: { flex: 1 },
  backdrop: {
    position: 'absolute', top: 0, right: 0, bottom: 0, left: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
  },
  safeArea: { flex: 1 },
  modalColumn: {
    flex: 1, width: '100%', maxWidth: 520, alignSelf: 'center',
    paddingHorizontal: 16, paddingVertical: 12,
  },
  panel: { borderWidth: 1, borderRadius: 18, overflow: 'hidden', maxHeight: '90%' },
  desktopColumn: { maxWidth: 1240, paddingHorizontal: 36 },
  menu: { width: 320, maxWidth: '100%', alignSelf: 'flex-end' },
  sheet: { width: '100%', height: '90%' },
  desktopSheet: { alignSelf: 'center', maxWidth: 960, height: 560 },
  panelHeader: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    paddingLeft: 18, paddingRight: 6, minHeight: 58,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  panelTitle: { flex: 1, fontSize: 18, lineHeight: 24, fontWeight: '600' },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  closeText: { fontSize: 26, lineHeight: 32 },
  backText: { fontSize: 32, lineHeight: 36 },
  menuContent: { padding: 16, gap: 16 },
  offer: { borderWidth: 1, borderRadius: 12, padding: 14, gap: 12 },
  offerLabel: { fontSize: 9, lineHeight: 14, fontWeight: '700', letterSpacing: 0.6 },
  offerTitle: { fontSize: 21, lineHeight: 27, fontWeight: '600' },
  note: { fontSize: 11, lineHeight: 17 },
});
