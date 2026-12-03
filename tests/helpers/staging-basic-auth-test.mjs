/** Local workerd/wrangler test credential — not used in remote staging. */
export const TEST_STAGING_BASIC_AUTH = "workerd-test:workerd-test-credential"

export function stagingBasicAuthHeader() {
  return `Basic ${Buffer.from(TEST_STAGING_BASIC_AUTH, "utf8").toString("base64")}`
}

/**
 * When DEPLOY_ENV is staging, inject the test Basic Auth secret (fail-closed gate).
 * @param {Record<string, string>} vars
 */
export function withStagingAuthVars(vars) {
  const out = { ...vars }
  if (String(out.DEPLOY_ENV ?? "").trim().toLowerCase() === "staging") {
    out.STAGING_BASIC_AUTH = TEST_STAGING_BASIC_AUTH
  }
  return out
}
