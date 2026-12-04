#!/usr/bin/env node
/**
 * Fail-closed checks that a built `dist/` carries staging Basic Auth protection.
 * Used after `patch-staging-worker-first-routes.mjs` and before any staging deploy.
 *
 * Does not read secrets. Does not deploy. Exit 1 when protection is missing.
 */
import { existsSync, readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const FETCH_WRAP_MARKER = "/* staging-basic-auth-fetch-wrap */"

/**
 * @param {string} distRoot absolute path to dist/
 * @returns {{ ok: true, checks: string[] } | { ok: false, errors: string[] }}
 */
export function assertStagingAuthDist(distRoot) {
  const errors = []
  const checks = []

  const routesPath = resolve(distRoot, "_routes.json")
  const headersPath = resolve(distRoot, "_headers")
  const workerIndexPath = resolve(distRoot, "_worker.js/index.js")
  const authModulePath = resolve(distRoot, "_worker.js/stagingBasicAuth.mjs")

  if (!existsSync(routesPath)) {
    errors.push("missing dist/_routes.json")
  } else {
    let routes
    try {
      routes = JSON.parse(readFileSync(routesPath, "utf8"))
    } catch {
      errors.push("dist/_routes.json is not valid JSON")
      routes = null
    }
    if (routes) {
      const exclude = Array.isArray(routes.exclude) ? routes.exclude : null
      if (exclude === null) {
        errors.push("dist/_routes.json exclude must be an array")
      } else if (exclude.length !== 0) {
        errors.push(
          `dist/_routes.json exclude must be empty for Worker-first auth (got ${JSON.stringify(exclude)})`,
        )
      } else {
        checks.push("routes.exclude_empty")
      }
      if (exclude?.some((e) => String(e).includes("_astro"))) {
        errors.push("dist/_routes.json must not exclude /_astro (assets would bypass Worker auth)")
      }
    }
  }

  if (!existsSync(workerIndexPath)) {
    errors.push("missing dist/_worker.js/index.js")
  } else {
    const index = readFileSync(workerIndexPath, "utf8")
    if (!index.includes(FETCH_WRAP_MARKER)) {
      errors.push(
        "dist/_worker.js/index.js missing staging Basic Auth fetch wrap marker (run patch-staging-worker-first-routes.mjs)",
      )
    } else {
      checks.push("worker.fetch_wrap_marker")
    }
    if (!index.includes("stagingBasicAuthGateFromEnv")) {
      errors.push("dist/_worker.js/index.js missing stagingBasicAuthGateFromEnv call")
    } else {
      checks.push("worker.fetch_wrap_gate")
    }
  }

  if (!existsSync(authModulePath)) {
    errors.push("missing dist/_worker.js/stagingBasicAuth.mjs")
  } else {
    const auth = readFileSync(authModulePath, "utf8")
    if (!auth.includes("stagingBasicAuthGateFromEnv")) {
      errors.push("dist/_worker.js/stagingBasicAuth.mjs does not export gate helper")
    } else {
      checks.push("auth_module")
    }
  }

  if (!existsSync(headersPath)) {
    errors.push("missing dist/_headers (staging no-store headers required)")
  } else {
    const headers = readFileSync(headersPath, "utf8")
    if (!/\/_astro\/\*/.test(headers) || !/no-store/.test(headers)) {
      errors.push("dist/_headers must set Cache-Control no-store for /_astro/*")
    } else {
      checks.push("headers.astro_no_store")
    }
  }

  if (errors.length) return { ok: false, errors }
  return { ok: true, checks }
}

function main() {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..")
  const distArg = process.argv[2]
  const distRoot = distArg ? resolve(process.cwd(), distArg) : resolve(root, "dist")
  const result = assertStagingAuthDist(distRoot)
  if (!result.ok) {
    console.error(
      JSON.stringify(
        {
          ok: false,
          dist: distRoot,
          errors: result.errors,
          hint: "Use: npm run cf:build:staging-auth  (or npm run cf:deploy:staging)",
        },
        null,
        2,
      ),
    )
    process.exit(1)
  }
  console.log(JSON.stringify({ ok: true, dist: distRoot, checks: result.checks }))
}

const isCli =
  Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
if (isCli) main()
