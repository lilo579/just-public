import test from 'node:test';
import assert from 'node:assert/strict';
import {
  baCatalogDecisionFromMeta,
  isBaCatalogSurfaceActive,
  isBaCatalogSurfaceUnavailable,
  selectionToSurfaceStatus,
  shouldLoadSharedProductsCatalog,
} from '../src/lib/ba-catalog/route-policy.js';

test('BA disabled preserves shared products path; ok uses BA; unavailable never products', () => {
  assert.equal(shouldLoadSharedProductsCatalog('disabled'), true);
  assert.equal(shouldLoadSharedProductsCatalog('ok'), false);
  assert.equal(shouldLoadSharedProductsCatalog('unavailable'), false);
  assert.equal(isBaCatalogSurfaceActive('ok'), true);
  assert.equal(isBaCatalogSurfaceActive('disabled'), false);
  assert.equal(isBaCatalogSurfaceUnavailable('unavailable'), true);
  assert.equal(isBaCatalogSurfaceUnavailable('ok'), false);
});

test('simulated BA transport failure must not authorize products RPC', async () => {
  let productsCalls = 0;
  const baStatus = 'unavailable'; // e.g. timeout / invalid response after opt-in
  if (isBaCatalogSurfaceUnavailable(baStatus)) {
    // page returns 503 — products must not run
  } else if (shouldLoadSharedProductsCatalog(baStatus)) {
    productsCalls += 1;
  }
  assert.equal(productsCalls, 0);
});

test('payload meta tri-state: true/on, unset/off, unknown≠off', () => {
  assert.equal(baCatalogDecisionFromMeta({ baCatalog: true }), 'on');
  assert.equal(baCatalogDecisionFromMeta({}), 'off');
  assert.equal(baCatalogDecisionFromMeta(undefined), 'off');
  assert.equal(baCatalogDecisionFromMeta({ baCatalog: 'unknown' }), 'unknown');
  assert.equal(baCatalogDecisionFromMeta({ baCatalog: false }), 'off');
  assert.equal(selectionToSurfaceStatus('on'), 'ok');
  assert.equal(selectionToSurfaceStatus('off'), 'disabled');
  assert.equal(selectionToSurfaceStatus('unknown'), 'unavailable');
  assert.equal(shouldLoadSharedProductsCatalog(selectionToSurfaceStatus('unknown')), false);
  assert.equal(shouldLoadSharedProductsCatalog(selectionToSurfaceStatus('off')), true);
});
