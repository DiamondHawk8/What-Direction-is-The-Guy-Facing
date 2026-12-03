import type { ProductId } from './catalog.ts';
import { STALE_MS } from '../../core/contract.ts';
import { validHeadingAgeMs } from '../../core/headingAge.ts';

export type SkinId = 'classic' | 'retro' | 'standee';

export type StorefrontState = {
  previews: Record<ProductId, boolean>;
  offerVisible: boolean;
  offerUnread: boolean;
  skin: SkinId;
  maxHeadingAgeMs: number;
};

export const initialStorefrontState: StorefrontState = {
  previews: { gold: false, lowercase: false, plus: false },
  offerVisible: true,
  offerUnread: true,
  skin: 'classic',
  maxHeadingAgeMs: STALE_MS,
};

export type StorefrontAction =
  | { type: 'toggle'; product: ProductId }
  | { type: 'read-offer' }
  | { type: 'dismiss-offer' }
  | { type: 'show-offer' }
  | { type: 'equip-skin'; skin: SkinId }
  | { type: 'set-heading-age'; limit: number }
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
    case 'equip-skin':
      return { ...state, skin: action.skin };
    case 'set-heading-age':
      return validHeadingAgeMs(action.limit) ? { ...state, maxHeadingAgeMs: action.limit } : state;
    case 'change-theme':
      return { ...state, previews: { ...state.previews, gold: false } };
    case 'reset-appearance':
      return {
        ...state, previews: { ...initialStorefrontState.previews },
        skin: initialStorefrontState.skin, maxHeadingAgeMs: initialStorefrontState.maxHeadingAgeMs,
      };
  }
}
