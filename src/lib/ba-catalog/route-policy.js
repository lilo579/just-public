/**
 * Pure policy for BA vs shared products catalog branching.
 *
 * Payload field `meta.baCatalog` (Hub):
 * - true → on
 * - "unknown" → unknown (must not be treated as off)
 * - unset / other → off (proven disabled or not applicable)
 *
 * Surface status:
 * - disabled — only proven off may use shared products
 * - unavailable — unknown selection OR BA selected with transport/parse failure
 * - ok — BA offers loaded
 *
 * unavailable must NEVER fall through to products.
 */

export function baCatalogDecisionFromMeta(meta) {
  const value = meta?.baCatalog;
  if (value === true) return 'on';
  if (value === 'unknown') return 'unknown';
  return 'off';
}

/** Map selection to surface status before/without loading offers. */
export function selectionToSurfaceStatus(selection) {
  if (selection === 'on') return 'ok';
  if (selection === 'unknown') return 'unavailable';
  return 'disabled';
}

export function shouldLoadSharedProductsCatalog(baStatus) {
  return baStatus === 'disabled';
}

export function isBaCatalogSurfaceUnavailable(baStatus) {
  return baStatus === 'unavailable';
}

export function isBaCatalogSurfaceActive(baStatus) {
  return baStatus === 'ok';
}
