/**
 * Pure BA browse rules over parsed `ba.catalog.v1` offers (see contract.js).
 * Shared by home, catalog ("Todos os achados" / "Novidades") and piece routes.
 * No I/O; every input comes from the verified, host-bound catalog read.
 */

export const BA_CATALOG_PATH = '/catalogo';
export const BA_HOME_PATH = '/';
export const BA_HOME_GRID_LIMIT = 12;
export const BA_ARRIVALS_LIMIT = 12;

export const CATALOG_SORTS = [
  { value: 'recentes', label: 'Mais recentes' },
  { value: 'menor-preco', label: 'Menor preço' },
  { value: 'maior-preco', label: 'Maior preço' },
];

const SORT_VALUES = new Set(CATALOG_SORTS.map((item) => item.value));
const LISTABLE = new Set(['available', 'reserved']);
const ARRIVAL_STATES = new Set(['available', 'reserved', 'sold']);

/** Only confirmed available or reserved offers are browsable. Sold and unconfirmed never list. */
export function listableOffers(offers) {
  return offers.filter((offer) => LISTABLE.has(offer.availability));
}

const newest = (a, b) => b.publishedAt.localeCompare(a.publishedAt) || a.slug.localeCompare(b.slug);

export function byNewest(offers) {
  return [...offers].sort(newest);
}

/**
 * "Acabaram de chegar": newest public publications with a confirmed state.
 * Sold stays visible here (greyed, with badge) as in the approved home; unconfirmed does not.
 */
export function arrivalOffers(offers, limit = BA_ARRIVALS_LIMIT) {
  return byNewest(offers.filter((offer) => ARRIVAL_STATES.has(offer.availability))).slice(0, limit);
}

/**
 * Categories derived from listable offers only, in newest-first order of appearance.
 * Cover is the newest listable offer's own published photo — never an editorial or illustrative image.
 */
export function catalogCategories(offers) {
  const map = new Map();
  for (const offer of byNewest(listableOffers(offers))) {
    if (!offer.category) continue;
    const entry = map.get(offer.category);
    if (entry) entry.count += 1;
    else map.set(offer.category, { name: offer.category, count: 1, cover: offer.photos[0] });
  }
  return [...map.values()];
}

/**
 * deliverBaCatalogMedia only serves an offer's photos[0], while the contract accepts up to 12 photos.
 * Anything past this limit would render as a broken image, so the piece gallery never shows it.
 */
export const BA_SERVABLE_PHOTO_LIMIT = 1;

export function servablePhotos(offer) {
  return (offer?.photos ?? []).slice(0, BA_SERVABLE_PHOTO_LIMIT);
}

export function categoryNames(offers) {
  return catalogCategories(offers).map((category) => category.name);
}

/** Whole reais typed by a visitor ("1500", "1.500", "R$ 1500"). Null when empty or not a plain positive amount. */
export function parsePrice(raw) {
  const text = String(raw ?? '')
    .replace(/R\$/i, '')
    .replace(/\s/g, '')
    .replace(/\.(?=\d{3}(\D|$))/g, '');
  if (!/^\d{1,9}$/.test(text)) return null;
  return Number(text);
}

export function emptyCatalogQuery() {
  return { q: '', category: null, min: null, max: null, onlyAvailable: false, sort: 'recentes', novidades: false };
}

/** Tolerant reader: invalid values are ignored instead of breaking the page. */
export function parseCatalogParams(params, categories) {
  const sortRaw = params.get('ordem');
  const sort = SORT_VALUES.has(sortRaw) ? sortRaw : 'recentes';
  const category = params.get('categoria');
  let min = parsePrice(params.get('preco_min'));
  let max = parsePrice(params.get('preco_max'));
  if (min !== null && max !== null && min > max) {
    min = null;
    max = null;
  }
  return {
    q: (params.get('q') ?? '').trim().slice(0, 80),
    category: category && categories.includes(category) ? category : null,
    min,
    max,
    onlyAvailable: params.get('disponiveis') === '1',
    sort,
    novidades: params.get('vista') === 'novidades' && sort === 'recentes',
  };
}

/** Canonical query string ("" or "?…"), omitting defaults so the general entry is a clean URL. */
export function catalogSearch(query) {
  const params = new URLSearchParams();
  if (query.novidades && query.sort === 'recentes') params.set('vista', 'novidades');
  if (query.q.trim()) params.set('q', query.q.trim());
  if (query.category) params.set('categoria', query.category);
  if (query.min !== null) params.set('preco_min', String(query.min));
  if (query.max !== null) params.set('preco_max', String(query.max));
  if (query.onlyAvailable) params.set('disponiveis', '1');
  if (query.sort !== 'recentes') params.set('ordem', query.sort);
  const text = params.toString();
  return text ? `?${text}` : '';
}

export const catalogHref = (query) => `${BA_CATALOG_PATH}${catalogSearch(query)}`;
export const catalogNovidadesHref = `${BA_CATALOG_PATH}?vista=novidades`;
export const catalogCategoryHref = (category) => `${BA_CATALOG_PATH}?categoria=${encodeURIComponent(category)}`;
export const piecePath = (slug) => `/peca/${encodeURIComponent(slug)}`;

/** Search over the fields shown on cards (name + category), as in the header. */
export function matchesSearch(offer, q) {
  const term = String(q ?? '').trim().toLocaleLowerCase('pt-BR');
  if (!term) return true;
  return `${offer.title} ${offer.category}`.toLocaleLowerCase('pt-BR').includes(term);
}

/** One row per public offer. Available first, reserved last; the chosen order applies inside each group. */
export function applyCatalog(offers, query) {
  let list = listableOffers(offers);
  if (query.q.trim()) list = list.filter((offer) => matchesSearch(offer, query.q));
  if (query.category) list = list.filter((offer) => offer.category === query.category);
  if (query.min !== null) list = list.filter((offer) => offer.priceCents >= query.min * 100);
  if (query.max !== null) list = list.filter((offer) => offer.priceCents <= query.max * 100);
  if (query.onlyAvailable) list = list.filter((offer) => offer.availability === 'available');
  const group = (offer) => (offer.availability === 'available' ? 0 : 1);
  const price = (a, b) =>
    query.sort === 'menor-preco' ? a.priceCents - b.priceCents : query.sort === 'maior-preco' ? b.priceCents - a.priceCents : 0;
  return [...list].sort((a, b) => group(a) - group(b) || price(a, b) || newest(a, b));
}

/** The title never keeps promising "most recent" once the visitor sorts by price. */
export const catalogTitle = (query) => (query.novidades && query.sort === 'recentes' ? 'Novidades' : 'Todos os achados');
export const countLabel = (count) => (count === 1 ? '1 achado' : `${count} achados`);
const reais = (value) => `R$ ${value.toLocaleString('pt-BR')}`;

export function activeFilters(query) {
  const filters = [];
  if (query.q.trim()) filters.push({ key: 'q', label: `Busca: “${query.q.trim()}”` });
  if (query.category) filters.push({ key: 'category', label: query.category });
  if (query.min !== null && query.max !== null) filters.push({ key: 'price', label: `${reais(query.min)} a ${reais(query.max)}` });
  else if (query.min !== null) filters.push({ key: 'price', label: `A partir de ${reais(query.min)}` });
  else if (query.max !== null) filters.push({ key: 'price', label: `Até ${reais(query.max)}` });
  if (query.onlyAvailable) filters.push({ key: 'available', label: 'Somente disponíveis' });
  return filters;
}

export function withoutFilter(query, key) {
  if (key === 'q') return { ...query, q: '' };
  if (key === 'category') return { ...query, category: null };
  if (key === 'price') return { ...query, min: null, max: null };
  return { ...query, onlyAvailable: false };
}

/** Clears search and filters; keeps the entry (Novidades or general) and the chosen order. */
export const clearFilters = (query) => ({ ...emptyCatalogQuery(), sort: query.sort, novidades: query.novidades });

/** Home grid: available first, then reserved, rotating categories for variety; never sold, never repeated. */
export function selectHomeOffers(offers, limit = BA_HOME_GRID_LIMIT) {
  const eligible = byNewest(listableOffers(offers));
  const selected = [];
  for (const availability of ['available', 'reserved']) {
    const byCategory = new Map();
    for (const offer of eligible) {
      if (offer.availability !== availability) continue;
      const bucket = byCategory.get(offer.category) ?? [];
      bucket.push(offer);
      byCategory.set(offer.category, bucket);
    }
    let added = true;
    while (added && selected.length < limit) {
      added = false;
      for (const bucket of byCategory.values()) {
        const offer = bucket.shift();
        if (!offer) continue;
        selected.push(offer);
        added = true;
        if (selected.length === limit) break;
      }
    }
  }
  return selected;
}

/** Cents are shown only when the price actually has them; never rounded away. */
export function formatBRL(cents) {
  const whole = cents % 100 === 0;
  return (cents / 100).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  });
}

/**
 * "Voltar aos achados" target from the same-origin Referer of a piece request.
 * Only the BA home or catalog (re-serialized through the tolerant parser) is accepted;
 * anything else falls back to the home. Never echoes arbitrary paths or foreign hosts.
 * Hostname (not origin) is compared: TLS termination and local proxies change scheme/port.
 */
export function pieceReturnHref(referer, requestHostname, categories) {
  if (typeof referer !== 'string' || !referer) return BA_HOME_PATH;
  let url;
  try {
    url = new URL(referer);
  } catch {
    return BA_HOME_PATH;
  }
  if (!requestHostname || url.hostname !== String(requestHostname).toLowerCase()) return BA_HOME_PATH;
  if (url.pathname === BA_CATALOG_PATH) return catalogHref(parseCatalogParams(url.searchParams, categories));
  return BA_HOME_PATH;
}
