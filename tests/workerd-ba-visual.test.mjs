import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs/promises"
import http from "node:http"
import path from "node:path"

import { FIXTURE_ALPHA, TENANT_ALPHA } from "./fixtures/poc-canonical-payloads.mjs"
import { freePort } from "./helpers/poc-payload-mock.mjs"
import { root, startWrangler } from "./helpers/workerd-poc.mjs"
import { stagingBasicAuthHeader } from "./helpers/staging-basic-auth-test.mjs"

const workerEntry = path.join(root, "dist/_worker.js/index.js")
const PLACEHOLDER = "workerd-ba-visual-anon"

const BA_HOST = "ba-visual.example.test"
const BA_TENANT = "00000000-0000-4000-8000-ba0000000001"
const BA_UNKNOWN_HOST = "ba-unknown.example.test"
const BA_RPC_ERROR_HOST = "ba-rpc-error.example.test"
const BA_INVALID_HOST = "ba-invalid.example.test"
const BA_EMPTY_HOST = "ba-empty.example.test"
const BA_GALLERY_HOST = "ba-gallery.example.test"
const GALLERY_SLUG = "cadeira-tres-fotos"
const GALLERY_PHOTOS = [
  "6a0b0c1d-0000-4000-8000-000000000001",
  "6a0b0c1d-0000-4000-8000-000000000002",
  "6a0b0c1d-0000-4000-8000-000000000003",
].map((id, i) => ({ src: `/ba-media/${GALLERY_SLUG}/${id}.webp`, alt: `Ângulo ${i + 1}` }))

/** Synthetic raw `ba.catalog.v1` offer as returned by public_get_ba_catalog_by_host. */
function rawOffer(slug, availability, priceCents, minute, category) {
  return {
    slug,
    title: `Peça sintética ${slug}`,
    description: `Descrição sintética de ${slug}.`,
    category,
    dimensions: "L 50 × P 40 × A 80 cm",
    condition: "Bom estado, marcas leves de uso.",
    specs: "",
    style: "",
    brand: "",
    priceCents,
    currency: "BRL",
    photos: [{ src: `/ba-media/${slug}/foto-1.webp`, alt: `Foto de ${slug}` }],
    availability,
    publishedAt: `2026-12-04T12:${String(minute).padStart(2, "0")}:00Z`,
  }
}

const OFFERS = [
  rawOffer("cadeira-a", "available", 62000, 2, "Cadeiras"),
  rawOffer("cadeira-b", "available", 62000, 4, "Cadeiras"),
  rawOffer("aparador-reservado", "reserved", 90000, 5, "Aparadores"),
  rawOffer("poltrona-disponivel", "available", 148000, 6, "Poltronas"),
  rawOffer("mesa-vendida", "sold", 70000, 7, "Mesas"),
  rawOffer("luminaria-sem-confirmacao", "unknown", 30000, 8, "Luminárias"),
]

function baPayload(host, tenantId, baCatalog, companyName) {
  return {
    ...FIXTURE_ALPHA,
    tenantId,
    host,
    canonical: { host, origin: `https://${host}`, requestHost: host, isPrimaryRequest: true },
    source: {
      ...FIXTURE_ALPHA.source,
      contact: {
        ...FIXTURE_ALPHA.source?.contact,
        companyName,
        email: "contato@ba-visual.example.test",
        whatsappNumber: null,
        whatsappVisible: false,
      },
      meta: { ...FIXTURE_ALPHA.source?.meta, baCatalog },
    },
  }
}

const PAYLOADS = {
  [BA_HOST]: baPayload(BA_HOST, BA_TENANT, true, "Loja Sintética BA"),
  [BA_UNKNOWN_HOST]: baPayload(BA_UNKNOWN_HOST, "00000000-0000-4000-8000-ba0000000002", "unknown", "BA Unknown"),
  [BA_RPC_ERROR_HOST]: baPayload(BA_RPC_ERROR_HOST, "00000000-0000-4000-8000-ba0000000003", true, "BA Rpc Error"),
  [BA_INVALID_HOST]: baPayload(BA_INVALID_HOST, "00000000-0000-4000-8000-ba0000000004", true, "BA Invalid"),
  [BA_EMPTY_HOST]: baPayload(BA_EMPTY_HOST, "00000000-0000-4000-8000-ba0000000005", true, "BA Empty"),
  [BA_GALLERY_HOST]: baPayload(BA_GALLERY_HOST, "00000000-0000-4000-8000-ba0000000006", true, "BA Gallery"),
  [TENANT_ALPHA.host]: FIXTURE_ALPHA,
}

const CATALOGS = {
  [BA_HOST]: { contract: "ba.catalog.v1", host: BA_HOST, offers: OFFERS },
  [BA_INVALID_HOST]: {
    contract: "ba.catalog.v1",
    host: BA_INVALID_HOST,
    offers: [{ ...rawOffer("x", "available", 100, 1, "X"), photos: [{ src: "https://cdn.example/x.webp", alt: "" }] }],
  },
  [BA_EMPTY_HOST]: { contract: "ba.catalog.v1", host: BA_EMPTY_HOST, offers: [OFFERS[4]] },
  [BA_GALLERY_HOST]: {
    contract: "ba.catalog.v1",
    host: BA_GALLERY_HOST,
    offers: [{ ...rawOffer(GALLERY_SLUG, "available", 45000, 9, "Cadeiras"), photos: GALLERY_PHOTOS }],
  },
}

function startBaMock() {
  const calls = []
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1")
    const json = (status, body) => {
      res.writeHead(status, { "content-type": "application/json; charset=utf-8" })
      res.end(JSON.stringify(body))
    }
    if (url.pathname.startsWith("/rest/v1/rpc/")) {
      const chunks = []
      req.on("data", (chunk) => chunks.push(Buffer.from(chunk)))
      req.on("end", () => {
        let host = ""
        try {
          host = String(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}").p_host ?? "").toLowerCase()
        } catch {
          host = ""
        }
        const rpc = url.pathname.slice("/rest/v1/rpc/".length)
        calls.push({ rpc, host })
        if (rpc === "public_ba_catalog_opt_in_for_host") return json(200, false)
        if (rpc === "public_get_products_by_host") return json(200, [])
        if (rpc === "public_get_ba_catalog_by_host") {
          if (host === BA_RPC_ERROR_HOST) return json(500, { message: "rpc_failed", code: "rpc_failed" })
          return CATALOGS[host] ? json(200, CATALOGS[host]) : json(500, { message: "unexpected_host" })
        }
        return json(404, { message: "unknown_rpc" })
      })
      return
    }
    if (url.pathname === "/functions/v1/ba-catalog-media") {
      const chunks = []
      req.on("data", (chunk) => chunks.push(Buffer.from(chunk)))
      req.on("end", () => {
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}")
        calls.push({ rpc: "ba-catalog-media", host: body.host, derivativeId: body.derivativeId })
        // Serves any derivative: a refusal can only come from the public route.
        json(200, { bytesBase64: Buffer.from("RIFF\x00\x00\x00\x00WEBPsynthetic").toString("base64"), mimeType: "image/webp" })
      })
      return
    }
    const host = url.searchParams.get("host")
    calls.push({ rpc: "payload", host })
    if (host && PAYLOADS[host]) return json(200, PAYLOADS[host])
    return json(404, { error: "unknown_host", code: "unknown_host" })
  })
  return {
    calls,
    async listen() {
      const port = await freePort()
      await new Promise((resolve) => server.listen(port, "127.0.0.1", resolve))
      return `http://127.0.0.1:${port}/functions/v1/public-site-payload`
    },
    close: () => new Promise((resolve) => server.close(() => resolve())),
  }
}

/** Host-routed GET that decodes UTF-8 once over the whole body (chunks may split multibyte chars). */
function get(port, host, reqPath, extraHeaders = {}, { auth = true } = {}) {
  return new Promise((resolve, reject) => {
    const headers = { Host: host, ...(auth ? { Authorization: stagingBasicAuthHeader() } : {}), ...extraHeaders }
    const req = http.request({ hostname: "127.0.0.1", port, path: reqPath, method: "GET", headers }, (res) => {
      const chunks = []
      res.on("data", (c) => chunks.push(Buffer.from(c)))
      res.on("end", () =>
        resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks).toString("utf8") }),
      )
    })
    req.on("error", reject)
    req.end()
  })
}
const requestWithHost = (port, host, reqPath = "/", extraHeaders = {}) => get(port, host, reqPath, extraHeaders)
const requestNoAuth = (port, host, reqPath) => get(port, host, reqPath, {}, { auth: false })

const pieceLinks = (html) => [...new Set([...html.matchAll(/href="\/peca\/([a-z0-9-]+)"/g)].map((m) => m[1]))]
const section = (html, id) => {
  const start = html.indexOf(`id="${id}"`)
  assert.notEqual(start, -1, `section ${id} present`)
  return html.slice(start, html.indexOf("</section>", start))
}
const between = (html, from, to) => {
  const start = html.indexOf(from)
  assert.notEqual(start, -1, `${from} present`)
  return html.slice(start, html.indexOf(to, start))
}

async function skipWithoutDist(t) {
  try {
    await fs.access(workerEntry)
    return false
  } catch {
    t.skip("dist/_worker.js/index.js missing — run npm run build first")
    return true
  }
}

test("workerd BA visual: home/catalog/piece over ba.catalog.v1; fail-closed; non-BA untouched", async (t) => {
  if (await skipWithoutDist(t)) return
  const mock = startBaMock()
  const mockUrl = await mock.listen()
  const port = await freePort()
  const wrangler = startWrangler(port, {
    DEPLOY_ENV: "production",
    PUBLIC_SITE_PAYLOAD_URL: mockUrl,
    SUPABASE_ANON_KEY: PLACEHOLDER,
  })
  t.after(async () => {
    await wrangler.stop()
    await mock.close()
  })
  await wrangler.ready()

  // Home
  const home = await requestWithHost(port, BA_HOST, "/")
  assert.equal(home.status, 200)
  assert.match(home.body, /class="ba-theme"[^>]*data-ba-catalog="home"/)
  assert.match(home.body, /data-renderer="ba-catalog"/)
  assert.match(home.body, /_astro\/ba-catalog\.[^"]+\.css/)
  assert.doesNotMatch(home.body, /class="site-theme-root|class="whatsapp-float|catalog-f3\.[^"]*\.css|cinematic-f1\.[^"]*\.css/, "BA renders outside the generic theme")
  assert.doesNotMatch(home.body, /simulad|Vender uma peça|wa\.me\/|data-ba-sell/i)
  assert.deepEqual(pieceLinks(section(home.body, "ba-new")), [
    "mesa-vendida",
    "poltrona-disponivel",
    "aparador-reservado",
    "cadeira-b",
    "cadeira-a",
  ], "arrivals: newest confirmed incl. sold; unknown excluded")
  assert.deepEqual(pieceLinks(section(home.body, "ba-all")), [
    "poltrona-disponivel",
    "cadeira-b",
    "cadeira-a",
    "aparador-reservado",
  ], "home grid: listable only, available before reserved, categories alternate")
  const cats = section(home.body, "ba-cats")
  assert.match(cats, /href="\/catalogo\?categoria=Poltronas"/)
  assert.doesNotMatch(cats, /Mesas|Lumin/, "categories only from listable offers")
  assert.match(home.body, /mailto:contato@ba-visual\.example\.test/, "footer contact from payload")
  assert.match(home.body, /Loja Sintética BA/)

  // Catalog
  const catalog = await requestWithHost(port, BA_HOST, "/catalogo")
  assert.equal(catalog.status, 200)
  assert.match(catalog.body, /data-ba-catalog="catalogo"/)
  assert.match(catalog.body, /<h1[^>]*>Todos os achados<\/h1>/)
  assert.deepEqual(pieceLinks(catalog.body), ["poltrona-disponivel", "cadeira-b", "cadeira-a", "aparador-reservado"])
  assert.match(catalog.body, /4 achados/)
  assert.doesNotMatch(catalog.body, /catalog-f3\.[^"]*\.css|class="shop-catalog|class="site-theme-root|class="catalog-browse/)

  const novidades = await requestWithHost(port, BA_HOST, "/catalogo?vista=novidades")
  assert.match(novidades.body, /<h1[^>]*>Novidades<\/h1>/)
  const cheap = await requestWithHost(port, BA_HOST, "/catalogo?vista=novidades&ordem=menor-preco")
  assert.match(cheap.body, /<h1[^>]*>Todos os achados<\/h1>/)
  assert.deepEqual(pieceLinks(cheap.body), ["cadeira-b", "cadeira-a", "poltrona-disponivel", "aparador-reservado"])
  const chairs = await requestWithHost(port, BA_HOST, "/catalogo?categoria=Cadeiras")
  assert.deepEqual(pieceLinks(chairs.body), ["cadeira-b", "cadeira-a"])
  assert.match(chairs.body, /aria-current="page"[^>]*>Cadeiras|>Cadeiras<[^]*aria-current/)
  const searched = await requestWithHost(port, BA_HOST, "/catalogo?q=aparador")
  assert.deepEqual(pieceLinks(searched.body), ["aparador-reservado"])
  assert.match(searched.body, /name="q" value="aparador"/, "search state reflected from GET URL")
  const onlyAvailable = await requestWithHost(port, BA_HOST, "/catalogo?disponiveis=1&categoria=Aparadores")
  assert.deepEqual(pieceLinks(onlyAvailable.body), [])
  assert.match(onlyAvailable.body, /Limpar filtros/)
  const soldSearch = await requestWithHost(port, BA_HOST, "/catalogo?q=mesa")
  assert.deepEqual(pieceLinks(soldSearch.body), [], "sold never listed")
  const filterData = JSON.parse(between(catalog.body, 'id="ba-filter-data">', "</script>").slice('id="ba-filter-data">'.length))
  assert.equal(filterData.length, 4, "live filter count data only for listable offers")

  // Piece
  const piece = await requestWithHost(port, BA_HOST, "/peca/poltrona-disponivel", {
    Referer: `http://${BA_HOST}/catalogo?vista=novidades&categoria=Poltronas&utm=x`,
  })
  assert.equal(piece.status, 200)
  assert.match(piece.body, /data-ba-catalog="peca"/)
  assert.match(piece.body, /<h1[^>]*>Peça sintética poltrona-disponivel<\/h1>/)
  assert.match(piece.body, /href="\/catalogo\?vista=novidades(&amp;|&#38;)categoria=Poltronas" data-ba-back/)
  assert.match(piece.body, /R\$\s1\.480/)
  assert.match(piece.body, /L 50 × P 40 × A 80 cm/)
  assert.doesNotMatch(piece.body, /simulad|Tenho interesse|wa\.me\//i, "no simulated interest")
  assert.doesNotMatch(piece.body, /data-ba-gallery-thumb="|data-ba-gallery-step="|data-ba-gallery-counter>/, "single photo: no fake gallery")
  assert.match(piece.body, /data-ba-gallery data-count="1"/)
  assert.equal((piece.body.match(/\/ba-media\/poltrona-disponivel\/foto-1\.webp/g) || []).length, 2, "main + zoom of the one photo")

  const foreignRef = await requestWithHost(port, BA_HOST, "/peca/cadeira-a", { Referer: "https://evil.example/catalogo?q=x" })
  assert.match(foreignRef.body, /href="\/" data-ba-back/)
  const reserved = await requestWithHost(port, BA_HOST, "/peca/aparador-reservado")
  assert.match(reserved.body, /Esta peça está reservada no momento\./)
  const sold = await requestWithHost(port, BA_HOST, "/peca/mesa-vendida")
  assert.equal(sold.status, 200)
  assert.match(sold.body, /Vendido/)
  assert.match(sold.body, /Ver outros achados/)
  const unconfirmed = await requestWithHost(port, BA_HOST, "/peca/luminaria-sem-confirmacao")
  assert.match(unconfirmed.body, /Não foi possível confirmar a disponibilidade desta peça\./)
  assert.equal((await requestWithHost(port, BA_HOST, "/peca/nao-existe")).status, 404)

  // Gallery vs media route: the contract may carry 3 photos, but /ba-media only serves photos[0].
  const galleryPiece = await requestWithHost(port, BA_GALLERY_HOST, `/peca/${GALLERY_SLUG}`)
  assert.equal(galleryPiece.status, 200)
  assert.match(galleryPiece.body, /data-ba-gallery data-count="1"/)
  assert.doesNotMatch(galleryPiece.body, /data-ba-gallery-thumb="|data-ba-gallery-step="|data-ba-gallery-counter>/, "no controls for photos the route cannot serve")
  assert.equal(galleryPiece.body.split(GALLERY_PHOTOS[0].src).length - 1, 2, "main + zoom of the servable photo")
  for (const photo of GALLERY_PHOTOS.slice(1)) assert.equal(galleryPiece.body.includes(photo.src), false, `${photo.src} not rendered`)
  const servedFirst = await requestWithHost(port, BA_GALLERY_HOST, GALLERY_PHOTOS[0].src)
  assert.equal(servedFirst.status, 200)
  assert.equal(servedFirst.headers["content-type"], "image/webp")
  for (const photo of GALLERY_PHOTOS.slice(1)) {
    assert.equal((await requestWithHost(port, BA_GALLERY_HOST, photo.src)).status, 404, `current limitation: ${photo.src}`)
  }
  const servedIds = mock.calls.filter((c) => c.rpc === "ba-catalog-media").map((c) => c.derivativeId)
  assert.deepEqual(servedIds, [GALLERY_PHOTOS[0].src.slice(-41, -5)], "function only asked for photos[0]")
  assert.equal((await requestWithHost(port, BA_HOST, GALLERY_PHOTOS[0].src)).status, 404, "photo not listed by this tenant's catalog")

  // Empty: only sold → honest unpublished state, not invented items
  const emptyCatalog = await requestWithHost(port, BA_EMPTY_HOST, "/catalogo")
  assert.equal(emptyCatalog.status, 200)
  assert.deepEqual(pieceLinks(emptyCatalog.body), [])

  // Fail-closed: unknown selection, RPC error, invalid catalog → 503, never products
  for (const host of [BA_UNKNOWN_HOST, BA_RPC_ERROR_HOST, BA_INVALID_HOST]) {
    for (const route of ["/", "/catalogo", "/peca/cadeira-a"]) {
      const res = await requestWithHost(port, host, route)
      assert.equal(res.status, 503, `${host}${route}`)
      assert.doesNotMatch(res.body, /ba-theme|shop-catalog|data-renderer/)
    }
  }
  const failHosts = new Set([BA_UNKNOWN_HOST, BA_RPC_ERROR_HOST, BA_INVALID_HOST])
  assert.equal(mock.calls.some((c) => c.rpc === "public_get_products_by_host" && failHosts.has(c.host)), false, "no products fallback")
  assert.equal(mock.calls.some((c) => c.rpc === "public_get_ba_catalog_by_host" && c.host === BA_UNKNOWN_HOST), false, "unknown never reads catalog")

  // Non-BA tenant untouched
  const alpha = await requestWithHost(port, TENANT_ALPHA.host, "/")
  assert.equal(alpha.status, 200)
  assert.match(alpha.body, /data-renderer="canonical"/)
  assert.doesNotMatch(alpha.body, /ba-theme|ba-catalog\.|data-ba-catalog|Loja Sintética BA/)
  assert.equal((await requestWithHost(port, TENANT_ALPHA.host, "/peca/cadeira-a")).status, 404)
  assert.equal(mock.calls.some((c) => c.rpc.startsWith("public_ba") || (c.rpc === "public_get_ba_catalog_by_host" && c.host === TENANT_ALPHA.host)), false, "production non-BA: no BA RPC")
})

test("workerd BA visual staging: Basic Auth gate, noindex, BA assets behind auth; non-BA peek off", async (t) => {
  if (await skipWithoutDist(t)) return
  const mock = startBaMock()
  const mockUrl = await mock.listen()
  const port = await freePort()
  const wrangler = startWrangler(port, {
    DEPLOY_ENV: "staging",
    PUBLIC_SITE_PAYLOAD_URL: mockUrl,
    SUPABASE_ANON_KEY: PLACEHOLDER,
  })
  t.after(async () => {
    await wrangler.stop()
    await mock.close()
  })
  await wrangler.ready()

  for (const route of ["/", "/catalogo", "/peca/cadeira-a"]) {
    const denied = await requestNoAuth(port, BA_HOST, route)
    assert.equal(denied.status, 401, `staging ${route} without credentials`)
    assert.doesNotMatch(denied.body, /ba-theme|Peça sintética/)
  }

  const home = await requestWithHost(port, BA_HOST, "/")
  assert.equal(home.status, 200)
  assert.match(String(home.headers["x-robots-tag"] || ""), /noindex/)
  assert.match(home.body, /data-ba-catalog="home"/)
  const css = home.body.match(/href="(\/_astro\/ba-catalog\.[^"]+\.css)"/)?.[1]
  assert.ok(css, "BA stylesheet linked")
  const cssRes = await requestWithHost(port, BA_HOST, css)
  assert.equal(cssRes.status, 200)
  assert.match(cssRes.body, /\.ba-theme/)
  assert.doesNotMatch(cssRes.body, /Satoshi/i, "BA does not extend Satoshi distribution")
  const cssFonts = [...cssRes.body.matchAll(/url\("?(\/fonts\/ba\/[^")]+\.woff2)"?\)/g)].map((m) => m[1])
  const preloads = [...home.body.matchAll(/<link rel="preload" href="(\/fonts\/[^"]+)"/g)].map((m) => m[1])
  assert.deepEqual([...new Set(cssFonts)].sort(), [...new Set(preloads)].sort(), "preloads match @font-face sources")
  assert.equal(cssFonts.length, 2, "serif + sans faces")
  for (const fontPath of cssFonts) {
    const font = await requestWithHost(port, BA_HOST, fontPath)
    assert.equal(font.status, 200, fontPath)
    assert.match(String(font.headers["content-type"] || ""), /font\/woff2/, fontPath)
  }
  for (const license of ["/fonts/ba/OFL-CormorantGaramond.txt", "/fonts/ba/OFL-Figtree.txt"]) {
    const res = await requestWithHost(port, BA_HOST, license)
    assert.equal(res.status, 200, license)
    assert.match(res.body, /SIL OPEN FONT LICENSE Version 1\.1/, license)
  }

  const piece = await requestWithHost(port, BA_HOST, "/peca/cadeira-a")
  assert.equal(piece.status, 200)
  assert.match(String(piece.headers["x-robots-tag"] || ""), /noindex/)

  const alpha = await requestWithHost(port, TENANT_ALPHA.host, "/")
  assert.equal(alpha.status, 200, "non-BA with peek=false keeps its renderer in staging")
  assert.doesNotMatch(alpha.body, /ba-theme|data-ba-catalog/)
})
