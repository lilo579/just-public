/**
 * Temporary HTTP Basic Auth for Worker env.staging only.
 * Credential comes from Worker secret binding STAGING_BASIC_AUTH ("user:pass").
 * Never log credentials. Never read Host / query / visitor-controlled env.
 */

/**
 * @param {string | undefined} authorizationHeader
 * @param {string} expectedUser
 * @param {string} expectedPass
 * @returns {boolean}
 */
export function basicAuthMatches(authorizationHeader, expectedUser, expectedPass) {
  if (typeof authorizationHeader !== "string") return false
  const m = /^Basic\s+(\S+)$/i.exec(authorizationHeader.trim())
  if (!m) return false
  let decoded
  try {
    decoded = atob(m[1])
  } catch {
    return false
  }
  const colon = decoded.indexOf(":")
  if (colon < 0) return false
  const user = decoded.slice(0, colon)
  const pass = decoded.slice(colon + 1)
  return timingSafeEqualStr(user, expectedUser) && timingSafeEqualStr(pass, expectedPass)
}

/**
 * @param {string} a
 * @param {string} b
 */
function timingSafeEqualStr(a, b) {
  const enc = new TextEncoder()
  const ba = enc.encode(a)
  const bb = enc.encode(b)
  const len = Math.max(ba.length, bb.length)
  let diff = ba.length === bb.length ? 0 : 1
  for (let i = 0; i < len; i++) {
    diff |= (ba[i] ?? 0) ^ (bb[i] ?? 0)
  }
  return diff === 0
}

/**
 * @param {string | undefined} binding
 * @returns {{ user: string, pass: string } | null}
 */
export function parseStagingBasicAuthBinding(binding) {
  if (typeof binding !== "string") return null
  const colon = binding.indexOf(":")
  if (colon <= 0) return null
  const user = binding.slice(0, colon)
  const pass = binding.slice(colon + 1)
  if (!user || !pass) return null
  return { user, pass }
}

/**
 * Staging identity MUST come only from Worker binding DEPLOY_ENV (wrangler vars).
 * @param {{ runtime?: { env?: Record<string, unknown> } } | undefined} locals
 */
export function isWorkerConfiguredStaging(locals) {
  const raw = locals?.runtime?.env?.DEPLOY_ENV
  return typeof raw === "string" && raw.trim().toLowerCase() === "staging"
}

/**
 * Fail-closed for staging: missing/malformed secret → challenge, never open.
 * @param {Request} request
 * @param {{ runtime?: { env?: Record<string, unknown> } } | undefined} locals
 * @returns {Response | null} null = allowed through
 */
export function stagingBasicAuthGate(request, locals) {
  return stagingBasicAuthGateFromEnv(request, locals?.runtime?.env)
}

/**
 * Same gate for the Worker fetch wrapper (Astro CF adapter serves manifest.assets
 * via env.ASSETS.fetch before middleware runs).
 * @param {Request} request
 * @param {Record<string, unknown> | undefined} env
 * @returns {Response | null} null = allowed through
 */
export function stagingBasicAuthGateFromEnv(request, env) {
  const raw = env?.DEPLOY_ENV
  if (!(typeof raw === "string" && raw.trim().toLowerCase() === "staging")) return null

  const binding = env?.STAGING_BASIC_AUTH
  const creds = parseStagingBasicAuthBinding(
    typeof binding === "string" ? binding : undefined,
  )
  if (!creds) {
    return unauthorized("Staging credential binding missing")
  }

  if (basicAuthMatches(request.headers.get("authorization") ?? undefined, creds.user, creds.pass)) {
    return null
  }
  return unauthorized("Authentication required")
}

/** @param {string} [_reason] unused — never include secrets */
function unauthorized(_reason) {
  return new Response("Unauthorized", {
    status: 401,
    headers: {
      "Cache-Control": "no-store",
      "WWW-Authenticate": 'Basic realm="just-public-staging"',
      "X-Content-Type-Options": "nosniff",
    },
  })
}
