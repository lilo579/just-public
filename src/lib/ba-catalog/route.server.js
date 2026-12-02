import {
  getPublicRequestContext,
  resolvePublicRequestContext,
} from '../publicRequestContext.js';
import { createPublicSupabaseClient } from '../publicSupabase.js';
import { resolveDeployEnv } from '../runtimeEnv.js';
import { loadBaSiteIntegration } from './request.server.js';
import {
  baCatalogDecisionFromMeta,
  selectionToSurfaceStatus,
} from './route-policy.js';

/**
 * Hub payload selection (`meta.baCatalog`):
 * - true → on
 * - "unknown" → unknown (never treat as off)
 * - unset / other → off (proven or not applicable)
 */
export function readBaCatalogDecision(locals) {
  return baCatalogDecisionFromMeta(locals?.publicSitePayload?.source?.meta);
}

/** @deprecated Prefer readBaCatalogDecision; kept for call sites that need boolean on. */
export function isBaCatalogOptIn(locals) {
  return readBaCatalogDecision(locals) === 'on';
}

/**
 * Ensure verified host/tenant/canonical context for BA HTML pages.
 * Pages are public_page — middleware usually already resolved; fall back to full resolve.
 */
export async function ensureBaPublicRequestContext(request, url, locals, options = {}) {
  const existing = getPublicRequestContext(locals);
  if (existing?.result === 'ok' && !options.force) return existing;
  return resolvePublicRequestContext(request, url, locals, options);
}

/**
 * Authority for BA same-origin media under /ba-media/.../*.webp.
 *
 * Those paths classify as `asset`, so the default resolver returns `skipped` and
 * middleware never attaches payload. This path explicitly requests authority for
 * the route without changing global asset classification or inventing an `ok`
 * context — it still loads host/canonical/payload via JUST helpers.
 */
export async function ensureBaMediaRequestContext(request, url, locals) {
  const ctx = await resolvePublicRequestContext(request, url, locals, {
    force: true,
    includeAuthorityForRoute: true,
  });
  if (ctx?.result === 'ok' && ctx.payload) {
    locals.publicSitePayload = ctx.payload;
    locals.publicSitePayloadHost = ctx.requestHost;
  }
  return ctx;
}

/**
 * Resolve BA selection without calling the heavy catalog RPC on disabled hosts.
 * Prefer payload meta (Hub stamp). In non-production, allow a boolean peek RPC
 * only when the payload decision is already proven off/unset — never to override
 * unknown, and never mapping peek errors to off.
 */
export async function resolveBaCatalogSelection(locals, client) {
  const fromPayload = readBaCatalogDecision(locals);
  if (fromPayload === 'on' || fromPayload === 'unknown') return fromPayload;

  const deploy = resolveDeployEnv(locals);
  if (deploy === 'production') return 'off';

  const host =
    locals?.publicRequestContext?.canonical?.host ||
    locals?.publicRequestContext?.requestHost ||
    locals?.publicSitePayloadHost;
  if (!client || !host) return 'off';
  try {
    const { data, error } = await client.rpc('public_ba_catalog_opt_in_for_host', {
      p_host: host,
    });
    if (error) return 'unknown';
    // Strict booleans only — null/object/string/other never become off.
    if (data === true) return 'on';
    if (data === false) return 'off';
    return 'unknown';
  } catch {
    return 'unknown';
  }
}

/** @deprecated Use resolveBaCatalogSelection. */
export async function resolveBaCatalogEnabled(locals, client) {
  return (await resolveBaCatalogSelection(locals, client)) === 'on';
}

/**
 * Load BA catalog only when selection is on. Skips public_get_ba_catalog_by_host
 * for every other tenant.
 *
 * status:
 * - disabled — proven off (preserve prior tenant catalog path)
 * - ok — BA catalog loaded
 * - unavailable — on but context/RPC/parse failed, OR selection unknown
 *   (never fall back to products)
 */
export async function loadBaCatalogForRequest(Astro) {
  const locals = Astro.locals;
  await ensureBaPublicRequestContext(Astro.request, Astro.url, locals);
  const client = createPublicSupabaseClient(locals);
  const selection = await resolveBaCatalogSelection(locals, client);
  const status = selectionToSurfaceStatus(selection);
  if (status === 'disabled') {
    return {
      status: 'disabled',
      offers: [],
      chrome: null,
      context: getPublicRequestContext(locals),
      selection,
    };
  }
  if (status === 'unavailable') {
    return {
      status: 'unavailable',
      offers: [],
      chrome: null,
      context: getPublicRequestContext(locals),
      selection,
    };
  }
  const loaded = await loadBaSiteIntegration({
    enabled: true,
    locals,
    client,
  });
  return { ...loaded, selection: 'on' };
}

export function availabilityLabel(availability) {
  if (availability === 'available') return 'Disponível';
  if (availability === 'reserved') return 'Reservado';
  if (availability === 'sold') return 'Vendido';
  return 'Disponibilidade não confirmada';
}
