import assert from "node:assert/strict"
import test from "node:test"
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { assertStagingAuthDist } from "../scripts/ops/assert-staging-auth-dist.mjs"

function writeProtectedDist(root) {
  mkdirSync(join(root, "_worker.js"), { recursive: true })
  writeFileSync(
    join(root, "_routes.json"),
    JSON.stringify({ version: 1, include: ["/*"], exclude: [] }, null, 2),
  )
  writeFileSync(
    join(root, "_headers"),
    `/_astro/*\n  Cache-Control: private, no-store\n`,
  )
  writeFileSync(
    join(root, "_worker.js/stagingBasicAuth.mjs"),
    `export function stagingBasicAuthGateFromEnv(){ return null }\n`,
  )
  writeFileSync(
    join(root, "_worker.js/index.js"),
    `/* staging-basic-auth-fetch-wrap */
import { stagingBasicAuthGateFromEnv } from './stagingBasicAuth.mjs';
export default {};
`,
  )
}

test("assertStagingAuthDist passes a fully patched staging dist", () => {
  const root = mkdtempSync(join(tmpdir(), "staging-auth-ok-"))
  try {
    writeProtectedDist(root)
    const result = assertStagingAuthDist(root)
    assert.equal(result.ok, true)
    assert.ok(result.checks.includes("worker.fetch_wrap_marker"))
    assert.ok(result.checks.includes("routes.exclude_empty"))
    assert.ok(result.checks.includes("headers.astro_no_store"))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test("assertStagingAuthDist aborts when /_astro remains excluded", () => {
  const root = mkdtempSync(join(tmpdir(), "staging-auth-exclude-"))
  try {
    writeProtectedDist(root)
    writeFileSync(
      join(root, "_routes.json"),
      JSON.stringify({ version: 1, include: ["/*"], exclude: ["/_astro/*"] }, null, 2),
    )
    const result = assertStagingAuthDist(root)
    assert.equal(result.ok, false)
    assert.ok(result.errors.some((e) => e.includes("exclude must be empty")))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test("assertStagingAuthDist aborts when fetch wrap is missing (plain astro build)", () => {
  const root = mkdtempSync(join(tmpdir(), "staging-auth-plain-"))
  try {
    writeProtectedDist(root)
    writeFileSync(
      join(root, "_worker.js/index.js"),
      `export { __astrojsSsrVirtualEntry as default, pageMap };\n`,
    )
    const result = assertStagingAuthDist(root)
    assert.equal(result.ok, false)
    assert.ok(result.errors.some((e) => e.includes("fetch wrap marker")))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test("package scripts wire staging deploy through build+assert (not plain wrangler)", async () => {
  const { readFile } = await import("node:fs/promises")
  const { fileURLToPath } = await import("node:url")
  const { dirname, join: pathJoin } = await import("node:path")
  const root = pathJoin(dirname(fileURLToPath(import.meta.url)), "..")
  const pkg = JSON.parse(await readFile(pathJoin(root, "package.json"), "utf8"))
  assert.match(pkg.scripts["cf:build:staging-auth"], /assert-staging-auth-dist/)
  const deploy = pkg.scripts["cf:deploy:staging"]
  assert.match(deploy, /cf:build:staging-auth/)
  assert.match(deploy, /wrangler deploy --env staging/)
  assert.ok(
    deploy.indexOf("cf:build:staging-auth") < deploy.indexOf("wrangler deploy"),
    "staging deploy must build+assert before wrangler",
  )
  // Production / generic dry-run must not invoke staging auth patch/assert
  assert.doesNotMatch(pkg.scripts["cf:deploy:dry-run"] || "", /staging-auth/)
  assert.equal(pkg.scripts["cf:deploy:production"], undefined)
})
