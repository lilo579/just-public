/**
 * H1: Hub payload selection → Astro surface decision.
 * Proves error stamps ("unknown") never become products; proven off still may.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  baCatalogDecisionFromMeta,
  isBaCatalogSurfaceUnavailable,
  selectionToSurfaceStatus,
  shouldLoadSharedProductsCatalog,
} from '../src/lib/ba-catalog/route-policy.js';
import {
  loadBaCatalogForRequest,
  resolveBaCatalogSelection,
} from '../src/lib/ba-catalog/route.server.js';
import { baMediaResponseForSelection } from '../src/lib/ba-catalog/media.server.js';

function localsWithPayload(meta, { deploy = 'production', host = 'ba.example' } = {}) {
  return {
    runtime: { env: { DEPLOY_ENV: deploy } },
    publicSitePayload: {
      tenantId: 'tenant-a',
      source: { meta: { version: 'homepage_source_v1', ...(meta || {}) } },
    },
    publicSitePayloadHost: host,
    publicRequestContext: {
      result: 'ok',
      tenantId: 'tenant-a',
      requestHost: host,
      canonical: { host },
    },
  };
}

function astroStub(locals) {
  return {
    locals,
    request: new Request(`https://${locals.publicSitePayloadHost}/catalogo`, {
      headers: { Host: locals.publicSitePayloadHost },
    }),
    url: new URL(`https://${locals.publicSitePayloadHost}/catalogo`),
  };
}

test('1. Hub on stamp → BA selection on (offers path authorized)', async () => {
  const locals = localsWithPayload({ baCatalog: true });
  assert.equal(await resolveBaCatalogSelection(locals, null), 'on');
  const loaded = await loadBaCatalogForRequest(astroStub(locals));
  // Without RPC client, on → unavailable (fail closed), never disabled/products
  assert.equal(loaded.selection, 'on');
  assert.equal(loaded.status, 'unavailable');
  assert.equal(shouldLoadSharedProductsCatalog(loaded.status), false);
});

test('2. Proven off (settings disabled / unset) → prior catalog path allowed', async () => {
  const locals = localsWithPayload({});
  assert.equal(baCatalogDecisionFromMeta(locals.publicSitePayload.source.meta), 'off');
  assert.equal(await resolveBaCatalogSelection(locals, null), 'off');
  const loaded = await loadBaCatalogForRequest(astroStub(locals));
  assert.equal(loaded.status, 'disabled');
  assert.equal(shouldLoadSharedProductsCatalog(loaded.status), true);
});

test('3. Non-BA tenant unset meta → previous behaviour (disabled/products allowed)', async () => {
  const locals = localsWithPayload({}, { host: 'studio.example' });
  locals.publicSitePayload.tenantId = 'tenant-f3';
  locals.publicRequestContext.tenantId = 'tenant-f3';
  const loaded = await loadBaCatalogForRequest(astroStub(locals));
  assert.equal(loaded.status, 'disabled');
  assert.equal(shouldLoadSharedProductsCatalog(loaded.status), true);
});

test('4. Eligible BA settings read error (Hub unknown) → unavailable, zero products', async () => {
  let productsCalls = 0;
  const locals = localsWithPayload({ baCatalog: 'unknown' });
  const loaded = await loadBaCatalogForRequest(astroStub(locals));
  assert.equal(loaded.status, 'unavailable');
  assert.equal(loaded.selection, 'unknown');
  if (isBaCatalogSurfaceUnavailable(loaded.status)) {
    // controlled unavailability
  } else if (shouldLoadSharedProductsCatalog(loaded.status)) {
    productsCalls += 1;
  }
  assert.equal(productsCalls, 0);
  assert.equal(shouldLoadSharedProductsCatalog(loaded.status), false);
});

test('5. Eligibility determination error (module read) stamps unknown, not silent off', () => {
  assert.equal(baCatalogDecisionFromMeta({ baCatalog: 'unknown' }), 'unknown');
  assert.notEqual(baCatalogDecisionFromMeta({ baCatalog: 'unknown' }), 'off');
  assert.equal(selectionToSurfaceStatus('unknown'), 'unavailable');
});

test('6. Non-prod peek RPC error/timeout → unknown, never off/products', async () => {
  const locals = localsWithPayload({}, { deploy: 'preview' });
  assert.equal(
    await resolveBaCatalogSelection(locals, {
      rpc: async () => ({ data: null, error: { message: 'timeout' } }),
    }),
    'unknown',
  );
  assert.equal(
    await resolveBaCatalogSelection(locals, {
      rpc: async () => {
        throw new Error('network');
      },
    }),
    'unknown',
  );
  assert.equal(
    shouldLoadSharedProductsCatalog(selectionToSurfaceStatus('unknown')),
    false,
  );
});

test('7. Module absent/off stays unset→off; inactive path does not activate BA', async () => {
  assert.equal(baCatalogDecisionFromMeta(undefined), 'off');
  assert.equal(baCatalogDecisionFromMeta({}), 'off');
  const locals = localsWithPayload({});
  assert.equal(await resolveBaCatalogSelection(locals, null), 'off');
});

test('8. Legitimate absence vs failure absence are distinct signals', () => {
  assert.equal(baCatalogDecisionFromMeta({}), 'off');
  assert.equal(baCatalogDecisionFromMeta({ baCatalog: 'unknown' }), 'unknown');
  assert.notEqual(
    baCatalogDecisionFromMeta({}),
    baCatalogDecisionFromMeta({ baCatalog: 'unknown' }),
  );
});

test('9. Home/catalog/piece/media respect the same unknown decision', async () => {
  const locals = localsWithPayload({ baCatalog: 'unknown' });
  const loaded = await loadBaCatalogForRequest(astroStub(locals));
  assert.equal(loaded.status, 'unavailable');
  assert.equal(shouldLoadSharedProductsCatalog(loaded.status), false);

  const selection = await resolveBaCatalogSelection(locals, null);
  assert.equal(selection, 'unknown');
  const mediaUnknown = baMediaResponseForSelection(selection);
  assert.equal(mediaUnknown.status, 503);
  assert.match(await mediaUnknown.text(), /unavailable/i);
  assert.equal(baMediaResponseForSelection('off').status, 404);
  assert.equal(baMediaResponseForSelection('on'), null);
});

test('10. Isolation: BA-control unknown blocks products; non-BA catalog stays disabled', async () => {
  const baControl = await loadBaCatalogForRequest(
    astroStub(localsWithPayload({ baCatalog: 'unknown' }, { host: 'ba-control.example' })),
  );
  const nonBa = await loadBaCatalogForRequest(
    astroStub(localsWithPayload({}, { host: 'catalog-tenant.example' })),
  );
  assert.equal(baControl.status, 'unavailable');
  assert.equal(shouldLoadSharedProductsCatalog(baControl.status), false);
  assert.equal(nonBa.status, 'disabled');
  assert.equal(shouldLoadSharedProductsCatalog(nonBa.status), true);
});

test('non-prod peek accepts only strict booleans; invalid never becomes off', async () => {
  const locals = localsWithPayload({}, { deploy: 'preview' });
  assert.equal(
    await resolveBaCatalogSelection(locals, {
      rpc: async () => ({ data: true, error: null }),
    }),
    'on',
  );
  assert.equal(
    await resolveBaCatalogSelection(locals, {
      rpc: async () => ({ data: false, error: null }),
    }),
    'off',
  );
  for (const data of [null, undefined, 'true', 1, 0, {}, []]) {
    assert.equal(
      await resolveBaCatalogSelection(locals, {
        rpc: async () => ({ data, error: null }),
      }),
      'unknown',
      `peek data=${JSON.stringify(data)}`,
    );
  }
});

test('peek never overrides authoritative unknown with off', async () => {
  const locals = localsWithPayload({ baCatalog: 'unknown' }, { deploy: 'preview' });
  assert.equal(
    await resolveBaCatalogSelection(locals, {
      rpc: async () => ({ data: false, error: null }),
    }),
    'unknown',
  );
});

test('production ignores peek and trusts payload only', async () => {
  const locals = localsWithPayload({}, { deploy: 'production' });
  assert.equal(
    await resolveBaCatalogSelection(locals, {
      rpc: async () => ({ data: true, error: null }),
    }),
    'off',
  );
});
