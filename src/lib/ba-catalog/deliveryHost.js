import { catalogHost } from './contract.js';

/**
 * Host used for BA catalog RPC / media once publicRequestContext is ok.
 *
 * Production: visitor host must equal canonical primary (fail closed on mismatch).
 * Staging/preview (safeMode): visitor may be a verified secondary/alias (e.g. Worker
 * `*.workers.dev`) while canonical stays the tenant primary — delivery uses the
 * primary host so home/catalogo/peca/ba-media share one catalog context without
 * `?host=` simulation.
 *
 * Security (callers must pass server-built PublicRequestContext only):
 * - `safeMode` is a strict boolean from Worker `DEPLOY_ENV` (preview|staging).
 *   Visitors cannot set it via query, headers, or Host.
 * - Secondary-host relaxation still requires `result === "ok"` + `tenantId` from
 *   host authority for *this* requestHost — never invents another tenant's catalog.
 * - Cross-tenant: a forged mismatch without authority stays null; chrome/load still
 *   bind payload.tenantId to context.tenantId.
 *
 * @param {{
 *   result?: string,
 *   tenantId?: string | null,
 *   requestHost?: string,
 *   canonical?: { host?: string } | null,
 *   safeMode?: boolean,
 * } | null | undefined} context
 * @returns {string | null}
 */
export function baCatalogDeliveryHost(context) {
  if (!context || context.result !== 'ok' || !context.tenantId || !context.canonical?.host) {
    return null;
  }
  try {
    const primary = catalogHost(context.canonical.host);
    const request = catalogHost(context.requestHost);
    if (request === primary) return primary;
    // Strict true only — string "true" / 1 / from visitor-shaped objects must not open.
    if (context.safeMode === true) return primary;
    return null;
  } catch {
    return null;
  }
}
