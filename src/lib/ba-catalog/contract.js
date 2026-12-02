/** Proposed BA public-delivery V1. Not wired to production or the fixture store. */
export const BA_CATALOG_CONTRACT='ba.catalog.v1';
const labels={available:'Disponível',reserved:'Reservado',sold:'Vendido',unavailable:'Indisponível',unknown:'Disponibilidade não confirmada'};
function string(value,max,required=false){
 if(typeof value!=='string'||value.length>max||value.includes('\0')||(required&&!value.trim()))throw new Error('invalid_catalog');
 return value;
}
export function catalogHost(value){
 if(typeof value!=='string'||!value.trim()||/[\s/:@?#\\]/.test(value.trim()))throw new Error('invalid_host');
 const host=value.trim().toLowerCase();
 if(!/^(?=.{1,253}$)[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(host)||host.includes('..'))throw new Error('invalid_host');
 return host;
}
function offer(raw){
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new Error('invalid_catalog');
 const slug=string(raw.slug,140,true);
 if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))throw new Error('invalid_catalog');
 if(!Number.isSafeInteger(raw.priceCents)||raw.priceCents<=0||raw.currency!=='BRL')throw new Error('invalid_catalog');
 if(!Array.isArray(raw.photos)||raw.photos.length<1||raw.photos.length>12)throw new Error('invalid_catalog');
 // Images are same-origin, revocable delivery resources, not original Storage URLs.
 const photos=raw.photos.map(p=>{
  if(!p||typeof p!=='object')throw new Error('invalid_catalog');
  const src=string(p.src,220,true);
  if(!/^\/ba-media\/[a-z0-9-]{1,140}\/[a-z0-9-]{1,80}\.(webp|jpg|png)$/.test(src))throw new Error('invalid_catalog');
  return {src,alt:string(p.alt,200)};
 });
 const availability=Object.hasOwn(labels,raw.availability)?raw.availability:'unknown';
 // First integration increment: exactly one physical unit per offer. No grouping inference.
 const availableQuantity=availability==='available'?1:0;
 return {version:1,slug,title:string(raw.title,200,true),description:string(raw.description,4000,true),category:string(raw.category,120),dimensions:string(raw.dimensions,300,true),condition:string(raw.condition,1500,true),specs:string(raw.specs,2000),style:string(raw.style,150),brand:string(raw.brand,150),priceCents:raw.priceCents,currency:'BRL',photos,imageUrl:photos[0].src,availability,availabilityLabel:labels[availability],availableQuantity,canInquire:availability==='available',publishedAt:string(raw.publishedAt,40,true)};
}
export function parseBaCatalog(raw,expectedHost){
 if(!raw||raw.contract!==BA_CATALOG_CONTRACT||catalogHost(raw.host)!==catalogHost(expectedHost)||!Array.isArray(raw.offers)||raw.offers.length>500)throw new Error('invalid_catalog');
 const offers=raw.offers.map(offer);
 if(new Set(offers.map(o=>o.slug)).size!==offers.length)throw new Error('invalid_catalog');
 return {contract:BA_CATALOG_CONTRACT,host:catalogHost(expectedHost),offers};
}
