import {
  getPublicRequestContext,
  resolvePublicRequestContext,
} from '../publicRequestContext.js';
import { createPublicSupabaseClient } from '../publicSupabase.js';
import { resolveDeployEnv } from '../runtimeEnv.js';
import { loadBaSiteIntegration } from './request.server.js';

/** Sync read of verified payload meta. Default off. Never slug-based. */
export function isBaCatalogOptIn(locals) {
  return locals?.publicSitePayload?.source?.meta?.baCatalog === true;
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
 * Resolve BA opt-in without calling the heavy catalog RPC on disabled hosts.
 * Prefer payload meta (Hub stamp). In non-production, allow a boolean peek RPC
 * until the Edge payload ships meta.baCatalog. Production stays meta-only.
 */
export async function resolveBaCatalogEnabled(locals, client) {
  if (isBaCatalogOptIn(locals)) return true;
  const deploy = resolveDeployEnv(locals);
  if (deploy === 'production') return false;
  const host =
    locals?.publicRequestContext?.canonical?.host ||
    locals?.publicRequestContext?.requestHost ||
    locals?.publicSitePayloadHost;
  if (!client || !host) return false;
  try {
    const { data, error } = await client.rpc('public_ba_catalog_opt_in_for_host', {
      p_host: host,
    });
    return !error && data === true;
  } catch {
    return false;
  }
}

/**
 * Load BA catalog only when opt-in is true. Skips public_get_ba_catalog_by_host
 * for every other tenant.
 *
 * status:
 * - disabled — opt-in off (preserve prior tenant catalog path)
 * - ok — BA catalog loaded
 * - unavailable — opt-in on but context/RPC/parse failed (never fall back to products)
 */
export async function loadBaCatalogForRequest(Astro) {
  const locals = Astro.locals;
  await ensureBaPublicRequestContext(Astro.request, Astro.url, locals);
  const client = createPublicSupabaseClient(locals);
  const enabled = await resolveBaCatalogEnabled(locals, client);
  if (!enabled) {
    return {
      status: 'disabled',
      offers: [],
      chrome: null,
      context: getPublicRequestContext(locals),
    };
  }
  return loadBaSiteIntegration({
    enabled: true,
    locals,
    client,
  });
}

export function availabilityLabel(availability) {
  if (availability === 'available') return 'Disponível';
  if (availability === 'reserved') return 'Reservado';
  if (availability === 'sold') return 'Vendido';
  return 'Disponibilidade não confirmada';
}
