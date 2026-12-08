import test from "node:test"
import assert from "node:assert/strict"

import {
  BA_CATALOG_PATH,
  activeFilters,
  applyCatalog,
  arrivalOffers,
  catalogCategories,
  catalogCategoryHref,
  catalogNovidadesHref,
  catalogSearch,
  catalogTitle,
  categoryNames,
  clearFilters,
  countLabel,
  emptyCatalogQuery,
  formatBRL,
  parseCatalogParams,
  parsePrice,
  pieceReturnHref,
  servablePhotos,
  selectHomeOffers,
  withoutFilter,
} from "../src/lib/ba-catalog/browse.js"
import { advanceHeaderScroll, initialHeaderScroll } from "../src/lib/ba-catalog/headerScroll.js"
import { baChromeView, baFooterContacts } from "../src/lib/ba-catalog/view.js"

/** Synthetic offers in the parsed `ba.catalog.v1` shape; no real tenant data. */
const offer = (slug, availability, priceCents, minute, category) => ({
  slug,
  title: `Peça ${slug}`,
  category,
  dimensions: "10 × 10 × 10 cm",
  priceCents,
  availability,
  canInquire: availability === "available",
  publishedAt: `2026-12-04T12:${String(minute).padStart(2, "0")}:00Z`,
  photos: [{ src: `/ba-media/t/${slug}/1.webp`, alt: slug }],
})

const OFFERS = [
  offer("cadeira-unidade-a", "available", 62000, 2, "Cadeiras"),
  offer("cadeira-unidade-b", "available", 62000, 4, "Cadeiras"),
  offer("aparador-reservado", "reserved", 90000, 5, "Aparadores"),
  offer("poltrona-disponivel", "available", 148000, 6, "Poltronas"),
  offer("mesa-vendida", "sold", 70000, 7, "Mesas"),
  offer("sem-confirmacao", "unknown", 30000, 8, "Luminárias"),
]
const cats = categoryNames(OFFERS)
const read = (search) => parseCatalogParams(new URLSearchParams(search), cats)
const slugs = (search) => applyCatalog(OFFERS, read(search)).map((item) => item.slug)
const plain = (text) => text.replace(/\s/g, " ")

test("BA listing: only available or reserved offers; sold and unconfirmed never list", () => {
  assert.deepEqual(slugs(""), ["poltrona-disponivel", "cadeira-unidade-b", "cadeira-unidade-a", "aparador-reservado"])
  assert.ok(!slugs("").includes("mesa-vendida"))
  assert.ok(!slugs("").includes("sem-confirmacao"))
})

test("BA listing: available first, reserved last, newest inside each group (general and Novidades)", () => {
  const expected = ["poltrona-disponivel", "cadeira-unidade-b", "cadeira-unidade-a", "aparador-reservado"]
  assert.deepEqual(slugs(""), expected)
  assert.deepEqual(slugs("vista=novidades"), expected)
  const mixed = applyCatalog(
    [offer("r-barato", "reserved", 100, 1, "X"), offer("d-caro", "available", 900, 2, "X"), offer("d-barato", "available", 200, 3, "X")],
    { ...emptyCatalogQuery(), sort: "menor-preco" },
  )
  assert.deepEqual(mixed.map((item) => item.slug), ["d-barato", "d-caro", "r-barato"])
})

test("BA listing: price sort applies inside each group and keeps reserved last", () => {
  assert.deepEqual(slugs("ordem=menor-preco"), ["cadeira-unidade-b", "cadeira-unidade-a", "poltrona-disponivel", "aparador-reservado"])
  assert.deepEqual(slugs("ordem=maior-preco"), ["poltrona-disponivel", "cadeira-unidade-b", "cadeira-unidade-a", "aparador-reservado"])
})

test("BA listing: counts public offers, never units; A and B stay two offers", () => {
  assert.deepEqual(slugs("categoria=Cadeiras"), ["cadeira-unidade-b", "cadeira-unidade-a"])
  assert.equal(countLabel(slugs("").length), "4 achados")
  assert.equal(countLabel(1), "1 achado")
})

test("BA listing: search (name + category), category, price range and only-available", () => {
  assert.deepEqual(slugs("q=aparador"), ["aparador-reservado"])
  assert.deepEqual(slugs("q=CADEIRAS"), ["cadeira-unidade-b", "cadeira-unidade-a"])
  assert.deepEqual(slugs("q=mesa"), [])
  assert.deepEqual(slugs("preco_min=1000&preco_max=2000"), ["poltrona-disponivel"])
  assert.deepEqual(slugs("preco_max=650"), ["cadeira-unidade-b", "cadeira-unidade-a"])
  assert.ok(!slugs("disponiveis=1").includes("aparador-reservado"))
  assert.deepEqual(slugs("categoria=Aparadores&disponiveis=1"), [])
})

test("BA listing: 'Novidades' only for the newest entry; price order falls back to 'Todos os achados'", () => {
  assert.equal(catalogTitle(read("")), "Todos os achados")
  assert.equal(catalogTitle(read("vista=novidades")), "Novidades")
  assert.equal(catalogTitle(read("vista=novidades&ordem=menor-preco")), "Todos os achados")
  assert.equal(catalogTitle(read("ordem=recentes")), "Todos os achados")
  assert.equal(catalogSearch({ ...read("vista=novidades"), sort: "maior-preco", novidades: false }), "?ordem=maior-preco")
})

test("BA listing: invalid params are ignored instead of breaking", () => {
  const query = read("categoria=Inexistente&preco_min=abc&preco_max=-5&ordem=populares&disponiveis=sim&vista=outra&pagina=x")
  assert.deepEqual(query, emptyCatalogQuery())
  assert.equal(read("preco_min=900&preco_max=100").min, null)
  assert.equal(read("preco_min=900&preco_max=100").max, null)
  assert.equal(read("categoria=Mesas").category, null, "sold-only category is not selectable")
  assert.equal(read(`q=${"x".repeat(200)}`).q.length, 80)
  assert.equal(parsePrice("1.500"), 1500)
  assert.equal(parsePrice("R$ 800"), 800)
  assert.equal(parsePrice("1,5"), null)
  assert.equal(parsePrice(""), null)
})

test("BA listing: URL reproduces the selection and the general entry stays clean", () => {
  assert.equal(catalogSearch(emptyCatalogQuery()), "")
  assert.equal(catalogNovidadesHref, `${BA_CATALOG_PATH}?vista=novidades`)
  assert.equal(read(catalogCategoryHref("Poltronas").split("?")[1]).category, "Poltronas")
  const search = "?q=cadeira&categoria=Cadeiras&preco_min=100&preco_max=900&disponiveis=1&ordem=menor-preco"
  assert.equal(catalogSearch(read(search.slice(1))), search)
})

test("BA listing: active filter chips, remove one at a time, clear keeps entry and order", () => {
  const query = read("vista=novidades&q=cadeira&categoria=Cadeiras&preco_min=100&disponiveis=1")
  assert.deepEqual(
    activeFilters(query).map((item) => item.label),
    ["Busca: “cadeira”", "Cadeiras", "A partir de R$ 100", "Somente disponíveis"],
  )
  assert.equal(plain(activeFilters(read("preco_min=100&preco_max=2000"))[0].label), "R$ 100 a R$ 2.000")
  assert.deepEqual(activeFilters(withoutFilter(query, "price")).map((item) => item.key), ["q", "category", "available"])
  assert.deepEqual(clearFilters({ ...query, sort: "recentes" }), { ...emptyCatalogQuery(), novidades: true })
  assert.deepEqual(activeFilters(read("ordem=maior-preco")), [])
})

test("BA categories: listable only, newest-first, counts offers, cover is the newest offer's own photo", () => {
  const categories = catalogCategories(OFFERS)
  assert.deepEqual(categories.map((item) => item.name), ["Poltronas", "Aparadores", "Cadeiras"])
  assert.deepEqual(categories.map((item) => item.count), [1, 1, 2])
  assert.equal(categories[2].cover.src, "/ba-media/t/cadeira-unidade-b/1.webp")
  assert.ok(!categories.some((item) => item.name === "Mesas" || item.name === "Luminárias"))
  assert.deepEqual(catalogCategories([]), [])
})

test("BA home arrivals: newest confirmed states including sold; unconfirmed excluded; limit honoured", () => {
  assert.deepEqual(arrivalOffers(OFFERS).map((item) => item.slug), [
    "mesa-vendida",
    "poltrona-disponivel",
    "aparador-reservado",
    "cadeira-unidade-b",
    "cadeira-unidade-a",
  ])
  assert.equal(arrivalOffers(OFFERS, 2).length, 2)
})

test("BA home grid: available before reserved, alternating categories, never sold, ≤12 distinct", () => {
  const selected = selectHomeOffers(OFFERS)
  assert.deepEqual(selected.map((item) => item.slug), ["poltrona-disponivel", "cadeira-unidade-b", "cadeira-unidade-a", "aparador-reservado"])
  assert.notEqual(selected[0].category, selected[1].category)
  const many = selectHomeOffers(Array.from({ length: 15 }, (_, index) => offer(`o-${index}`, "available", 100, index, `C${index % 3}`)))
  assert.equal(many.length, 12)
  assert.equal(new Set(many.map((item) => item.slug)).size, 12)
})

test("formatBRL shows cents only when present and never rounds them away", () => {
  assert.equal(plain(formatBRL(148000)), "R$ 1.480")
  assert.equal(plain(formatBRL(12990)), "R$ 129,90")
  assert.equal(plain(formatBRL(12901)), "R$ 129,01")
})

test("pieceReturnHref: same-host catalog context is re-serialized; anything else returns home", () => {
  const host = "loja.example"
  assert.equal(pieceReturnHref(null, host, cats), "/")
  assert.equal(pieceReturnHref("not a url", host, cats), "/")
  assert.equal(
    pieceReturnHref("https://loja.example/catalogo?vista=novidades&categoria=Cadeiras&ordem=menor-preco", host, cats),
    "/catalogo?categoria=Cadeiras&ordem=menor-preco",
  )
  assert.equal(pieceReturnHref("http://loja.example:8787/catalogo?q=mesa&x=1", host, cats), "/catalogo?q=mesa")
  assert.equal(pieceReturnHref("https://loja.example/catalogo?categoria=%3Cscript%3E", host, cats), "/catalogo")
  assert.equal(pieceReturnHref("https://evil.example/catalogo?q=a", host, cats), "/")
  assert.equal(pieceReturnHref("https://loja.example/peca/outra", host, cats), "/")
  assert.equal(pieceReturnHref("https://loja.example/", host, cats), "/")
})

test("header scroll: mobile search hides on descent, returns on ascent; compact keeps hysteresis", () => {
  const down = advanceHeaderScroll(advanceHeaderScroll(initialHeaderScroll(), 120, false), 200, false)
  assert.equal(down.searchVisible, false)
  assert.equal(down.compact, true)
  const up = advanceHeaderScroll(advanceHeaderScroll(down, 190, false), 160, false)
  assert.equal(up.searchVisible, true)
  assert.equal(up.compact, true)
})

test("header scroll: stays open while focused and at the top; small movements ignored", () => {
  const hidden = { ...initialHeaderScroll(), anchor: 200, direction: 1, searchVisible: false, compact: true }
  assert.equal(advanceHeaderScroll(hidden, 400, true).searchVisible, true)
  assert.equal(advanceHeaderScroll(hidden, 0, false).searchVisible, true)
  assert.equal(advanceHeaderScroll(hidden, 197, false).searchVisible, false)
  assert.equal(advanceHeaderScroll(hidden, 80, false).compact, true)
  assert.equal(advanceHeaderScroll(hidden, 60, false).compact, false)
})

test("footer contacts come only from the verified payload and are omitted when absent or unsafe", () => {
  assert.deepEqual(baFooterContacts(null), [])
  assert.deepEqual(baFooterContacts({ source: { contact: { whatsappNumber: "5511999990000", whatsappVisible: false } } }), [])
  assert.deepEqual(
    baFooterContacts({ source: { contact: { email: "" } } }).filter((l) => l.kind === "email"),
    [],
    "absent email omitted",
  )
  const links = baFooterContacts({
    source: {
      contact: { whatsappNumber: "+55 (11) 99999-0000", whatsappVisible: true, email: "contato@loja.example" },
      meta: { footer: { socialLinks: [{ type: "instagram", url: "https://instagram.com/loja.example" }] } },
    },
  })
  assert.deepEqual(links.map((link) => link.href), [
    "https://wa.me/5511999990000",
    "https://instagram.com/loja.example",
    "mailto:contato@loja.example",
  ])
  assert.equal(
    baFooterContacts({ source: { contact: { email: "nome.sobrenome+tag@loja.example.com.br" } } })[0]?.href,
    "mailto:nome.sobrenome+tag@loja.example.com.br",
    "normal addr-spec accepted",
  )
  for (const email of [
    "a@b.c?bcc=other@x.com",
    "a@b.c&subject=hi",
    "a@b.c#frag",
    "a@b.c,other@x.com",
    "a@b.c;other@x.com",
    "Name <a@b.c>",
    "a@b.c\nBcc: x@y.z",
    "x<script>@a.b",
    "not-an-email",
    "@loja.example",
    "a@",
  ]) {
    assert.deepEqual(
      baFooterContacts({ source: { contact: { email } } }),
      [],
      `omit unsafe/invalid email: ${JSON.stringify(email)}`,
    )
  }
  const unsafe = baFooterContacts({
    source: {
      contact: { whatsappNumber: "123", whatsappVisible: true, email: "x<script>@a.b" },
      meta: { footer: { socialLinks: [{ type: "instagram", url: "javascript:alert(1)" }] } },
    },
  })
  assert.deepEqual(unsafe, [])
})

test("chrome view defaults the name and never invents a logo", () => {
  assert.deepEqual(baChromeView(null), { companyName: "Bons Achados", logoUrl: "", footerLogoUrl: "" })
  assert.equal(baChromeView({ companyName: "Loja", logoUrl: "https://cdn.example/l.png" }).footerLogoUrl, "https://cdn.example/l.png")
})

test("servablePhotos: only the photo the media route serves, never a duplicate", () => {
  const photos = [
    { src: "/ba-media/mesa/11111111-1111-4111-8111-111111111111.webp", alt: "frente" },
    { src: "/ba-media/mesa/22222222-2222-4222-8222-222222222222.webp", alt: "lateral" },
  ]
  assert.deepEqual(servablePhotos({ photos }), [photos[0]])
  assert.deepEqual(servablePhotos({ photos: [photos[0]] }), [photos[0]])
  assert.deepEqual(servablePhotos({ photos: [] }), [])
  assert.deepEqual(servablePhotos(null), [])
  assert.equal(servablePhotos({ photos: [] }).length < 1, true, "empty photos → controlled piece unavailability gate")
})
