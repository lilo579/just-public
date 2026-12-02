/**
 * Real BA media authority: empty locals (no pre-injected context).
 * Requires local Supabase with published BA offer + Edge ba-catalog-media.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createClient } from '@supabase/supabase-js';
import { deliverBaCatalogMedia } from '../src/lib/ba-catalog/media.server.js';
import { classifyPublicRoute } from '../src/lib/publicRouteKind.js';
import { resolvePublicRequestContext } from '../src/lib/publicRequestContext.js';

const API = process.env.SUPABASE_URL || 'http://127.0.0.1:54321';
const ANON = process.env.SUPABASE_ANON_KEY;
const HOST = process.env.BA_HTTP_HOST || 'ba-catalog.local.test';

function assertLocal(url) {
  const u = new URL(url);
  assert.ok(['127.0.0.1', 'localhost', '::1'].includes(u.hostname), 'remote URL refused');
}

function runtimeLocals() {
  return {
    runtime: {
      env: {
        DEPLOY_ENV: 'preview',
        PUBLIC_SUPABASE_URL: API,
        SUPABASE_ANON_KEY: ANON,
        PUBLIC_SITE_PAYLOAD_URL: `${API}/functions/v1/public-site-payload`,
      },
    },
  };
}

test('ba-media path stays classified as asset (no global asset change)', () => {
  assert.equal(
    classifyPublicRoute('/ba-media/peca-x/66f1ca41-6d72-4962-acc9-05aa3d556368.webp'),
    'asset',
  );
});

test('default resolvePublicRequestContext skips asset authority', async () => {
  const request = new Request(`http://${HOST}/ba-media/peca-x/66f1ca41-6d72-4962-acc9-05aa3d556368.webp`, {
    headers: { Host: HOST },
  });
  const ctx = await resolvePublicRequestContext(request, new URL(request.url), runtimeLocals());
  assert.equal(ctx.result, 'skipped');
  assert.equal(ctx.routeKind, 'asset');
});

test('deliverBaCatalogMedia without pre-injected context serves WebP then denies after unpublish', async (t) => {
  if (!ANON) {
    t.skip('SUPABASE_ANON_KEY required');
    return;
  }
  assertLocal(API);

  const anon = createClient(API, ANON, { auth: { persistSession: false } });
  const { data: catalog, error } = await anon.rpc('public_get_ba_catalog_by_host', { p_host: HOST });
  assert.ifError(error);
  assert.ok(catalog?.offers?.length >= 1, 'need a published offer on local fixture');
  const offer = catalog.offers[0];
  const src = offer.photos?.[0]?.src;
  assert.match(src, /^\/ba-media\/[a-z0-9-]+\/[a-f0-9-]{36}\.webp$/i);
  const [, slug, file] = src.match(/^\/ba-media\/([^/]+)\/([^/]+)$/i);

  const locals = runtimeLocals();
  const request = new Request(`http://${HOST}${src}`, {
    headers: { Host: HOST, Accept: 'image/webp,*/*' },
  });

  const published = await deliverBaCatalogMedia({
    request,
    params: { slug, image: file },
    locals,
  });
  assert.equal(published.status, 200, `expected 200 got ${published.status}`);
  assert.equal(published.headers.get('Content-Type'), 'image/webp');
  const bytes = new Uint8Array(await published.arrayBuffer());
  assert.ok(bytes.byteLength > 0 && bytes.byteLength <= 3145728);

  const email = process.env.BA_E2E_EMAIL || 'ba-catalog-e2e@local.test';
  const pass = process.env.BA_E2E_PASS || 'LocalE2e-Catalog-Only-9f3a';
  const tenant = process.env.BA_E2E_TENANT || 'ca7a109e-0000-4000-8000-00000000ba01';
  const userClient = createClient(API, ANON, { auth: { persistSession: false } });
  const { data: login, error: loginErr } = await userClient.auth.signInWithPassword({
    email,
    password: pass,
  });
  assert.ifError(loginErr);
  const authed = createClient(API, ANON, {
    global: { headers: { Authorization: `Bearer ${login.session.access_token}` } },
    auth: { persistSession: false },
  });
  const rows = await authed.rpc('ba_list_catalog_publications_internal', { p_tenant_id: tenant });
  const row =
    (rows.data || []).find((r) => r.slug === offer.slug) ||
    rows.data?.find((r) => r.published);
  assert.ok(row?.unitId, 'authoring row for published offer');
  const un = await authed.rpc('ba_unpublish_catalog_unit', {
    p_tenant_id: tenant,
    p_unit_id: row.unitId,
  });
  assert.ifError(un.error);

  const denied = await deliverBaCatalogMedia({
    request: new Request(`http://${HOST}${src}`, { headers: { Host: HOST } }),
    params: { slug, image: file },
    locals: runtimeLocals(),
  });
  assert.equal(denied.status, 404, 'unpublished media must not be delivered');
});
