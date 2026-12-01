import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isBaCatalogSurfaceActive,
  isBaCatalogSurfaceUnavailable,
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
