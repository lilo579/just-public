import {parseBaCatalog} from './contract.js';
import {baCatalogDeliveryHost} from './deliveryHost.js';
/**
 * Server-only, injected transport. No env/client creation; cannot silently connect
 * the local preview to just-core. Host must come from verified request context.
 * No stale availability fallback or process-global cross-host cache.
 */
export async function loadBaCatalog({enabled=false,context,readByHost,timeoutMs=1500}){
 if(enabled!==true)return {status:'disabled',offers:[]};
 const host=baCatalogDeliveryHost(context);
 if(!host)return {status:'unavailable',offers:[]};
 let timer;
 const abort=new AbortController();
 try{
  if(typeof readByHost!=='function')throw new Error('transport_missing');
  const raw=await Promise.race([
   Promise.resolve().then(()=>readByHost(host,{signal:abort.signal})),
   new Promise((_,reject)=>{timer=setTimeout(()=>{abort.abort();reject(new Error('timeout'));},timeoutMs);}),
  ]);
  return {status:'ok',...parseBaCatalog(raw,host)};
 }catch{return {status:'unavailable',offers:[]};}
 finally{clearTimeout(timer);}
}
