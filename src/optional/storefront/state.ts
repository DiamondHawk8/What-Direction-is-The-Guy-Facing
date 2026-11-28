import type { ProductId } from './catalog.ts';

export type StorefrontState = {
  previews: Record<ProductId, boolean>;
  offerVisible: boolean;
  offerUnread: boolean;
};

export const initialStorefrontState: StorefrontState = {
  previews: { gold: false, lowercase: false, plus: false },
  offerVisible: true,
  offerUnread: true,
};

export type StorefrontAction =
  | { type: 'toggle'; product: ProductId }
  | { type: 'read-offer' }
  | { type: 'dismiss-offer' }
  | { type: 'show-offer' }
  | { type: 'change-theme' }
  | { type: 'reset-appearance' };

export function storefrontReducer(state: StorefrontState, action: StorefrontAction): StorefrontState {
  switch (action.type) {
    case 'toggle':
      return {
        ...state,
        previews: { ...state.previews, [action.product]: !state.previews[action.product] },
      };
    case 'read-offer':
      return { ...state, offerUnread: false };
    case 'dismiss-offer':
      return { ...state, offerVisible: false, offerUnread: false };
    case 'show-offer':
      return { ...state, offerVisible: true, offerUnread: true };
    case 'change-theme':
      return { ...state, previews: { ...state.previews, gold: false } };
    case 'reset-appearance':
      return { ...state, previews: { ...initialStorefrontState.previews } };
  }
}
