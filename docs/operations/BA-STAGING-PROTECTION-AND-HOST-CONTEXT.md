# Staging protection + BA host context (review boundary)

**Status:** reviewable staging closure before production launch prep  
**Does not authorize:** public launch, definitive customer DNS, visual approval, contact/lead capture product sign-off.

## What was tested on staging

Worker `just-public-staging` (`DEPLOY_ENV=staging`), Basic Auth, Worker-first assets, and BA catalog surfaces (home / catalogo / peca / ba-media) sharing one delivery host **without** `?host=`.

Evidence (Hub ops ledger): see linked `just-auth-nexus` docs under `docs/operations/BA-CATALOG-P2-*`, `BA-CATALOG-P4-P6-HOST-CONTEXT-RESULT-*`.

## Split: temporary staging protection vs production-needed

| Change | Class | Production impact |
|---|---|---|
| `stagingBasicAuth.js` + middleware gate | **Temporary staging only** | Gate no-ops unless Worker `DEPLOY_ENV === "staging"` **and** secret `STAGING_BASIC_AUTH` |
| `wrangler.jsonc` `env.staging.assets.run_worker_first` | **Staging only** | `env.production` assets block unchanged |
| `scripts/ops/patch-staging-worker-first-routes.mjs` + `assert-staging-auth-dist.mjs` | **Staging deploy recipe (fail-closed)** | Not invoked for production deploy |
| `baCatalogDeliveryHost` + load/chrome/media wiring | **Shared library** | Production remains fail-closed on visitor/canonical mismatch; secondary-host relaxation **only** when server `safeMode === true` (preview\|staging from `DEPLOY_ENV`) |

## Staging deploy command (required)

| Command | Role |
|---|---|
| `npm run cf:deploy:staging` | **Standard** staging deploy: `cf:build:staging-auth` → assert → `wrangler deploy --env staging` |
| `npm run cf:build:staging-auth` | Build + patch + **assert** (exit 1 if `/_astro` exclude, fetch wrap, auth module, or no-store headers missing) |
| `npm run cf:deploy:staging:dry-run` | Same build+assert, dry-run only |

Do **not** deploy staging with plain `astro build` / `wrangler deploy --env staging` alone — assert aborts when protection is absent.

## safeMode cannot be visitor-activated

- `isLeadIntakeSafeMode(deployEnv)` reads **only** the deploy env string from Worker bindings (`DEPLOY_ENV` / Node contingency `PUBLIC_DEPLOY_ENV`) — never query, Host, or headers.
- `baCatalogDeliveryHost` accepts **strict** `safeMode === true` only (string `"true"` / `1` rejected).
- Staging Basic Auth identity uses **only** `runtime.env.DEPLOY_ENV === "staging"` (not `PUBLIC_DEPLOY_ENV`).

## No cross-tenant catalog via safeMode

Secondary-host delivery still requires `publicRequestContext.result === "ok"` and `tenantId` from host authority for **that** request host. Chrome/load also require `payload.tenantId === context.tenantId`. A mismatch without authority stays unavailable; safeMode does not invent another tenant’s catalog.

## Still open before launch (out of this PR)

- Visual refinement / brand acceptance  
- Contact / interest flows that work for real **or** stay hidden  
- Product capture paths that work for real **or** stay hidden  
- Production cutover / definitive domain  
