import {resolveHeaderLogoUrl,resolveFooterLogoUrl} from '@just/site-engine-authority';
import {themeTokensFromBranding,themeTokensToInlineStyle} from '../themeFromBranding.js';
import {catalogHost} from './contract.js';

function publicLogo(value){
 if(typeof value!=='string'||value.length>2048||/[\u0000-\u0020\\]/.test(value)||/token=|signature=|\/object\/sign\//i.test(value))return '';
 if(/^\/branding\/[a-z0-9/_.-]+$/i.test(value)&&!value.includes('..'))return value;
 try{const url=new URL(value);return url.protocol==='https:'&&!url.username&&!url.password&&!url.search&&!url.hash?url.href:'';}catch{return '';}
}
/** Read the SAME resolved public payload already used by JUST. No BA branding table.
 * Payload must belong to this request's verified tenant and host, never a global cache.
 */
export function resolveBaSiteChrome({enabled=false,context,payload}){
 if(enabled!==true)return null;
 try{
  if(context?.result!=='ok'||!context.tenantId||payload?.tenantId!==context.tenantId
   ||catalogHost(context.requestHost)!==catalogHost(context.canonical?.host))return null;
  const raw=payload.source?.meta?.branding??{};
  const branding={primaryColor:raw.primaryColor,secondaryColor:raw.secondaryColor,accentColor:raw.accentColor,
   typography:raw.typography,logoUrl:publicLogo(raw.logoUrl),logoHorizontalUrl:publicLogo(raw.logoHorizontalUrl),logoWhiteUrl:publicLogo(raw.logoWhiteUrl)};
  const tokens=themeTokensFromBranding(branding);
  const company=payload.source?.contact?.companyName;
  return {companyName:typeof company==='string'&&company.trim()&&company.length<=200?company:'Bons Achados',
   logoUrl:resolveHeaderLogoUrl(branding,{}),footerLogoUrl:resolveFooterLogoUrl(branding,{}),
   style:themeTokensToInlineStyle(tokens),fontLoadUrl:tokens.__fontLoadUrl,fontKey:tokens.__fontKey};
 }catch{return null;}
}
