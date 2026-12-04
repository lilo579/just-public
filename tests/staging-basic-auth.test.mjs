import assert from "node:assert/strict"
import test from "node:test"
import { isLeadIntakeSafeMode, resolveDeployEnv } from "../src/lib/runtimeEnv.js"
import {
  basicAuthMatches,
  isWorkerConfiguredStaging,
  parseStagingBasicAuthBinding,
  stagingBasicAuthGate,
  stagingBasicAuthGateFromEnv,
} from "../src/lib/stagingBasicAuth.js"

test("safeMode / deploy env come only from Worker bindings — not visitor Host or query", () => {
  assert.equal(isLeadIntakeSafeMode("staging"), true)
  assert.equal(isLeadIntakeSafeMode("preview"), true)
  assert.equal(isLeadIntakeSafeMode("production"), false)
  assert.equal(isLeadIntakeSafeMode(undefined), false)
  // resolveDeployEnv ignores request-shaped bags without runtime.env
  assert.equal(
    resolveDeployEnv({
      // @ts-expect-error intentional visitor-shaped decoy
      url: "https://evil.example/?DEPLOY_ENV=staging&safeMode=true",
      headers: { get: () => "staging" },
    }),
    undefined,
  )
  assert.equal(
    resolveDeployEnv({ runtime: { env: { DEPLOY_ENV: "staging" } } }),
    "staging",
  )
})

test("parseStagingBasicAuthBinding accepts user:pass only", () => {
  assert.deepEqual(parseStagingBasicAuthBinding("ops:s3cret"), {
    user: "ops",
    pass: "s3cret",
  })
  assert.equal(parseStagingBasicAuthBinding(""), null)
  assert.equal(parseStagingBasicAuthBinding(":nop"), null)
  assert.equal(parseStagingBasicAuthBinding("nop:"), null)
  assert.equal(parseStagingBasicAuthBinding("noseparator"), null)
  assert.equal(parseStagingBasicAuthBinding(undefined), null)
})

test("isWorkerConfiguredStaging uses only runtime.env.DEPLOY_ENV binding", () => {
  assert.equal(
    isWorkerConfiguredStaging({ runtime: { env: { DEPLOY_ENV: "staging" } } }),
    true,
  )
  assert.equal(
    isWorkerConfiguredStaging({ runtime: { env: { DEPLOY_ENV: " production " } } }),
    false,
  )
  assert.equal(
    isWorkerConfiguredStaging({ runtime: { env: { DEPLOY_ENV: "preview" } } }),
    false,
  )
  // Visitor-controlled lookalikes must not enable the gate identity.
  assert.equal(isWorkerConfiguredStaging({}), false)
  assert.equal(isWorkerConfiguredStaging({ runtime: {} }), false)
  assert.equal(
    isWorkerConfiguredStaging({
      runtime: { env: { PUBLIC_DEPLOY_ENV: "staging" } },
    }),
    false,
  )
})

test("basicAuthMatches accepts correct header and rejects wrong/missing", () => {
  const header = `Basic ${Buffer.from("ops:s3cret", "utf8").toString("base64")}`
  assert.equal(basicAuthMatches(header, "ops", "s3cret"), true)
  assert.equal(
    basicAuthMatches(`Basic ${Buffer.from("ops:wrong", "utf8").toString("base64")}`, "ops", "s3cret"),
    false,
  )
  assert.equal(basicAuthMatches(undefined, "ops", "s3cret"), false)
  assert.equal(basicAuthMatches("Bearer nope", "ops", "s3cret"), false)
})

test("stagingBasicAuthGate: production passthrough; staging fail-closed; correct auth opens", () => {
  const req = new Request("https://just-public-staging.lilo579.workers.dev/health")

  assert.equal(
    stagingBasicAuthGate(req, { runtime: { env: { DEPLOY_ENV: "production" } } }),
    null,
  )

  const missing = stagingBasicAuthGate(req, {
    runtime: { env: { DEPLOY_ENV: "staging" } },
  })
  assert.equal(missing?.status, 401)

  const wrong = stagingBasicAuthGate(req, {
    runtime: {
      env: {
        DEPLOY_ENV: "staging",
        STAGING_BASIC_AUTH: "ops:s3cret",
      },
    },
  })
  assert.equal(wrong?.status, 401)

  const okReq = new Request("https://example.invalid/_astro/x.css", {
    headers: {
      Authorization: `Basic ${Buffer.from("ops:s3cret", "utf8").toString("base64")}`,
    },
  })
  assert.equal(
    stagingBasicAuthGate(okReq, {
      runtime: {
        env: { DEPLOY_ENV: "staging", STAGING_BASIC_AUTH: "ops:s3cret" },
      },
    }),
    null,
  )

  // Query/Host must not authenticate.
  const q = new Request(
    "https://evil.example/_astro/x.css?STAGING_BASIC_AUTH=ops:s3cret&Authorization=Basic%20x",
  )
  assert.equal(
    stagingBasicAuthGate(q, {
      runtime: {
        env: { DEPLOY_ENV: "staging", STAGING_BASIC_AUTH: "ops:s3cret" },
      },
    })?.status,
    401,
  )
})

test("stagingBasicAuthGateFromEnv guards Worker fetch before ASSETS short-circuit", () => {
  const req = new Request("https://just-public-staging.lilo579.workers.dev/_astro/x.css")
  assert.equal(
    stagingBasicAuthGateFromEnv(req, { DEPLOY_ENV: "production" }),
    null,
  )
  assert.equal(
    stagingBasicAuthGateFromEnv(req, { DEPLOY_ENV: "staging" })?.status,
    401,
  )
  const okReq = new Request("https://just-public-staging.lilo579.workers.dev/_astro/x.css", {
    headers: {
      Authorization: `Basic ${Buffer.from("ops:s3cret", "utf8").toString("base64")}`,
    },
  })
  assert.equal(
    stagingBasicAuthGateFromEnv(okReq, {
      DEPLOY_ENV: "staging",
      STAGING_BASIC_AUTH: "ops:s3cret",
    }),
    null,
  )
})
