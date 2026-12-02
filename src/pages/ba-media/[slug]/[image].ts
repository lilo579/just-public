import { deliverBaCatalogMedia } from '../../../lib/ba-catalog/media.server.js';

export const prerender = false;

/**
 * Production BA media delivery (authorized, revocable, private originals).
 * Local preview harness must not be imported here — keep preview routes separate
 * from the product package.
 */
export async function GET({ request, params, locals }) {
  return deliverBaCatalogMedia({ request, params, locals });
}
