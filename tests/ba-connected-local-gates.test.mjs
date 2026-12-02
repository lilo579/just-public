/**
 * Product-package gates for BA media route.
 * Harness-only checks (ba-local / preview) live in tests/ba-local-*.test.mjs
 * and are excluded from the product commit package.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('ba-media production route uses deliverBaCatalogMedia without ba-local harness', () => {
  const s = read('../src/pages/ba-media/[slug]/[image].ts');
  assert.match(s, /deliverBaCatalogMedia/);
  assert.doesNotMatch(s, /from ['"].*ba-local/);
  assert.doesNotMatch(s, /connectedLocalCatalog|localCatalogBridge/);
  assert.doesNotMatch(s, /storage_path|signedUrl|ba-item-media|service_role/);
  assert.match(s, /prerender = false/);
});
