/**
 * Pure policy for BA vs shared products catalog branching.
 * unavailable must NEVER fall through to products.
 */
export function shouldLoadSharedProductsCatalog(baStatus) {
  return baStatus === 'disabled';
}

export function isBaCatalogSurfaceUnavailable(baStatus) {
  return baStatus === 'unavailable';
}

export function isBaCatalogSurfaceActive(baStatus) {
  return baStatus === 'ok';
}
