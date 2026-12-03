import test from 'node:test';
import assert from 'node:assert/strict';
import { initialStorefrontState, storefrontReducer } from '../src/optional/storefront/state.ts';

test('product previews toggle independently and reset with appearance', () => {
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
