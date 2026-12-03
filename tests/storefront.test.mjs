import test from 'node:test';
import assert from 'node:assert/strict';
import { initialStorefrontState, storefrontReducer } from '../src/optional/storefront/state.ts';

test('reading an offer clears its badge without dismissing the offer', () => {
  const state = storefrontReducer(initialStorefrontState, { type: 'read-offer' });
  assert.equal(state.offerUnread, false);
  assert.equal(state.offerVisible, true);
  assert.equal(initialStorefrontState.offerUnread, true);
});

test('dismissed offers stay gone until a new sample notification is requested', () => {
  let state = storefrontReducer(initialStorefrontState, { type: 'dismiss-offer' });
  assert.equal(state.offerVisible, false);
  state = storefrontReducer(state, { type: 'read-offer' });
  assert.equal(state.offerVisible, false);
  state = storefrontReducer(state, { type: 'show-offer' });
  assert.equal(state.offerVisible, true);
  assert.equal(state.offerUnread, true);
});

test('product previews toggle independently and reset without changing notifications', () => {
  let state = storefrontReducer(initialStorefrontState, { type: 'toggle', product: 'gold' });
  state = storefrontReducer(state, { type: 'toggle', product: 'lowercase' });
  state = storefrontReducer(state, { type: 'change-theme' });
  assert.equal(state.previews.gold, false);
  assert.equal(state.previews.lowercase, true);
  state = storefrontReducer(state, { type: 'toggle', product: 'plus' });
  state = storefrontReducer(state, { type: 'toggle', product: 'plus' });
  assert.equal(state.previews.plus, false);
  state = storefrontReducer(state, { type: 'reset-appearance' });
  assert.deepEqual(state.previews, initialStorefrontState.previews);
  assert.equal(state.offerUnread, true);
});

test('skin and freshness previews can be picked independently and reset with appearance', () => {
  let state = storefrontReducer(initialStorefrontState, { type: 'equip-skin', skin: 'retro' });
  state = storefrontReducer(state, { type: 'set-heading-age', limit: 500 });
  assert.equal(state.skin, 'retro');
  assert.equal(state.maxHeadingAgeMs, 500);
  assert.equal(storefrontReducer(state, { type: 'set-heading-age', limit: 3_001 }), state);
  state = storefrontReducer(state, { type: 'reset-appearance' });
  assert.equal(state.skin, 'classic');
  assert.equal(state.maxHeadingAgeMs, 3_000);
});
