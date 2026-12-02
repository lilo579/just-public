import {loadBaCatalog} from './load.server.js';
import {resolveBaSiteChrome} from './chrome.js';
/** Additive integration seam. Caller selects BA explicitly; existing F3/F1 paths
 * do not call this. Client is the existing public/anon Supabase client, never admin.
 */
export async function loadBaSiteIntegration({enabled=false,locals,client,timeoutMs}){
 if(enabled!==true)return {status:'disabled',offers:[],chrome:null};
 const context=locals?.publicRequestContext;
 const payload=locals?.publicSitePayload;
 if(!context?.tenantId||locals?.publicSitePayloadHost!==context.requestHost||payload?.tenantId!==context.tenantId)
  return {status:'unavailable',offers:[],chrome:null};
 const catalog=await loadBaCatalog({enabled:true,context,timeoutMs,readByHost:async(host,{signal})=>{
  if(!client)throw Error('unavailable');
  const {data,error}=await client.rpc('public_get_ba_catalog_by_host',{p_host:host}).abortSignal(signal);
  if(error)throw Error('unavailable');return data;
 }});
 return {...catalog,chrome:catalog.status==='ok'?resolveBaSiteChrome({enabled:true,context,payload}):null};
}
