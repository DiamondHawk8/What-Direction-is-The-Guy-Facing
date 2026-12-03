import { useReducer, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import App from '../../../App.tsx';
import type { PreferenceAction } from '../../core/preferences.ts';
import { AppShell } from '../../ui/AppShell.tsx';
import { AppearanceOverride, useAppearance } from '../../ui/AppearanceProvider.tsx';
import { AppText, Button, commonStyles } from '../../ui/components.tsx';
import { goldPalette } from './goldPalette.ts';
import { GoldFoil } from './GoldFoil.tsx';
import { figureForSkin } from './SkinShop.tsx';
import { FreshnessControl } from './FreshnessControl.tsx';
import { initialStorefrontState, storefrontReducer } from './state.ts';
import { OffersButton, OffersOverlay } from './OffersMenu.tsx';
import type { OffersView } from './OffersMenu.tsx';

function StorefrontShell() {
  const appearance = useAppearance();
  const [storefront, dispatch] = useReducer(storefrontReducer, initialStorefrontState);
  const [offersView, setOffersView] = useState<OffersView>(null);
  const palette = storefront.previews.gold ? goldPalette : appearance.palette;
  const plus = storefront.previews.plus;

  function changeAppearance(action: PreferenceAction) {
    appearance.dispatch(action);
    if (action.type === 'theme') dispatch({ type: 'change-theme' });
    if (action.type === 'reset') dispatch({ type: 'reset-appearance' });
  }

  function openOffers(view: Exclude<OffersView, null>) {
    setOffersView(view);
    dispatch({ type: 'read-offer' });
  }

  return (
    <AppearanceOverride
      palette={palette}
      formatText={text => storefront.previews.lowercase ? text.toLowerCase() : text}
      dispatch={changeAppearance}
      Figure={figureForSkin(storefront.skin)}
    >
      <AppShell
        backgroundArt={storefront.previews.gold ? <GoldFoil /> : undefined}
        maxHeadingAgeMs={plus ? storefront.maxHeadingAgeMs : undefined}
        settingsExtras={
          <View style={commonStyles.section}>
            <Button label="Cosmetic shop" secondary onPress={() => setOffersView('skins')} />
            {plus && <FreshnessControl limit={storefront.maxHeadingAgeMs}
              onLimit={limit => dispatch({ type: 'set-heading-age', limit })} />}
          </View>
        }
        headerAction={
          <OffersButton unread={storefront.offerUnread} onPress={() => openOffers('menu')} />
        }
        renderActivityDetails={details => plus ? (
          <View style={commonStyles.section}>
            <AppText style={{ color: palette.colors.accent, fontSize: 11 }}>PLUS PREVIEW</AppText>
            {details}
          </View>
        ) : (
          <View style={[styles.plusPanel, { backgroundColor: palette.colors.surface }]}>
            <AppText style={styles.plusTitle}>Guy Plus</AppText>
            <AppText style={[commonStyles.body, { color: palette.colors.secondary }]}>
              Direction breakdown and recent heading history.
            </AppText>
            <Button label="Explore Plus preview" onPress={() => openOffers('extras')} secondary />
          </View>
        )}
      />
      <OffersOverlay
        view={offersView}
        state={storefront}
        onClose={() => setOffersView(null)}
        onBrowse={() => openOffers('extras')}
        onShop={() => openOffers('skins')}
        onBack={() => openOffers('menu')}
        onDismissOffer={() => dispatch({ type: 'dismiss-offer' })}
        onToggle={product => dispatch({ type: 'toggle', product })}
        onEquip={skin => dispatch({ type: 'equip-skin', skin })}
        onShowOffer={() => {
          dispatch({ type: 'show-offer' });
          setOffersView(null);
        }}
      />
    </AppearanceOverride>
  );
}

// The only integration point is index.ts. App.tsx remains a standalone base app.
export default function PreviewApp() {
  return <App Shell={StorefrontShell} />;
}

const styles = StyleSheet.create({
  plusPanel: { padding: 20, borderRadius: 14, gap: 14 },
  plusTitle: { fontSize: 22, fontWeight: '600' },
});
