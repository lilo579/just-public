import test from 'node:test';
import assert from 'node:assert/strict';
import { baCatalogDeliveryHost } from '../src/lib/ba-catalog/deliveryHost.js';

const base = {
  result: 'ok',
  tenantId: 'tenant-a',
  requestHost: 'bons.example',
  canonical: { host: 'bons.example' },
  safeMode: false,
};

test('primary visitor host returns delivery host', () => {
  assert.equal(baCatalogDeliveryHost(base), 'bons.example');
});

test('production mismatch fails closed', () => {
  assert.equal(
    baCatalogDeliveryHost({
      ...base,
      requestHost: 'alias.example',
      safeMode: false,
    }),
    null,
  );
});

test('staging safeMode secondary visitor uses canonical primary', () => {
  assert.equal(
    baCatalogDeliveryHost({
      ...base,
      requestHost: 'just-public-staging.example.workers.dev',
      safeMode: true,
    }),
    'bons.example',
  );
});

test('missing authority fields fail closed', () => {
  assert.equal(baCatalogDeliveryHost(null), null);
  assert.equal(baCatalogDeliveryHost({ ...base, result: 'skipped' }), null);
  assert.equal(baCatalogDeliveryHost({ ...base, tenantId: null }), null);
  assert.equal(baCatalogDeliveryHost({ ...base, canonical: null }), null);
});

test('safeMode must be strict boolean true — visitor-shaped values never open mismatch', () => {
  const mismatch = {
    ...base,
    requestHost: 'just-public-staging.example.workers.dev',
  };
  for (const safeMode of ['true', 'staging', 1, {}, [], '1', false, undefined, null]) {
    assert.equal(
      baCatalogDeliveryHost({ ...mismatch, safeMode }),
      null,
      `safeMode=${JSON.stringify(safeMode)}`,
    );
  }
});

test('safeMode alone cannot skip host authority or invent cross-tenant delivery', () => {
  assert.equal(
    baCatalogDeliveryHost({
      result: 'host_not_resolved',
      tenantId: null,
      requestHost: 'evil.example',
      canonical: { host: 'victim.example' },
      safeMode: true,
    }),
    null,
  );
  // Authority ok for alias, but canonical primary belongs to same proven tenant only.
  assert.equal(
    baCatalogDeliveryHost({
      result: 'ok',
      tenantId: 'tenant-a',
      requestHost: 'alias.example',
      canonical: { host: 'bons.example' },
      safeMode: true,
    }),
    'bons.example',
  );
});
