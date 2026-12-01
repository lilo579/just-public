import {
  ensureBaMediaRequestContext,
  resolveBaCatalogSelection,
} from './route.server.js';
import { catalogHost } from './contract.js';
import { createPublicSupabaseClient } from '../publicSupabase.js';

const noStore = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Cross-Origin-Resource-Policy': 'same-origin',
};

/** Selection gate shared with HTML surfaces: off→404, unknown→503, on→continue. */
export function baMediaResponseForSelection(selection) {
  if (selection === 'off') {
    return new Response('Not found', { status: 404, headers: noStore });
  }
  if (selection === 'unknown') {
    return new Response('Media temporarily unavailable', {
      status: 503,
      headers: { ...noStore, 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }
  return null;
}

/**
 * Production BA media delivery. Caller supplies request/params/locals with no
 * pre-injected publicRequestContext required — authority is resolved here.
 */
export async function deliverBaCatalogMedia({ request, params, locals }) {
  const url = new URL(request.url);
  const ctx = await ensureBaMediaRequestContext(request, url, locals);
  if (ctx?.result !== 'ok') {
    return new Response('Not found', { status: 404, headers: noStore });
  }

  const client = createPublicSupabaseClient(locals);
  const selection = await resolveBaCatalogSelection(locals, client);
  const gated = baMediaResponseForSelection(selection);
  if (gated) return gated;

  const host = catalogHost(ctx.canonical?.host ?? ctx.requestHost);
  const slug = params.slug ?? '';
  const image = params.image ?? '';
  const match = /^([a-f0-9-]{36})\.webp$/i.exec(image);
  if (!host || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || !match) {
    return new Response('Not found', { status: 404, headers: noStore });
  }
  const derivativeId = match[1];
  if (!client) return new Response('Not found', { status: 404, headers: noStore });

  const { data: catalog, error } = await client.rpc('public_get_ba_catalog_by_host', {
    p_host: host,
  });
  if (
    error ||
    !catalog?.offers?.some(
      (o) =>
        o?.slug === slug &&
        o?.photos?.[0]?.src === `/ba-media/${slug}/${derivativeId}.webp`,
    )
  ) {
    return new Response('Not found', { status: 404, headers: noStore });
  }

  const { data, error: fnError } = await client.functions.invoke('ba-catalog-media', {
    body: { action: 'serve', host, slug, derivativeId },
  });
  if (fnError || !data?.bytesBase64 || data?.mimeType !== 'image/webp') {
    return new Response('Not found', { status: 404, headers: noStore });
  }
  const bytes = Uint8Array.from(atob(data.bytesBase64), (c) => c.charCodeAt(0));
  if (!bytes.byteLength || bytes.byteLength > 3145728) {
    return new Response('Not found', { status: 404, headers: noStore });
  }

  const again = await client.rpc('public_get_ba_catalog_by_host', { p_host: host });
  if (
    again.error ||
    !again.data?.offers?.some(
      (o) =>
        o?.slug === slug &&
        o?.photos?.[0]?.src === `/ba-media/${slug}/${derivativeId}.webp`,
    )
  ) {
    return new Response('Not found', { status: 404, headers: noStore });
  }

  return new Response(bytes, { headers: { ...noStore, 'Content-Type': 'image/webp' } });
}
