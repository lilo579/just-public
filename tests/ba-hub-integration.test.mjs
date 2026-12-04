import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveBaSiteChrome} from '../src/lib/ba-catalog/chrome.js';
import {loadBaSiteIntegration} from '../src/lib/ba-catalog/request.server.js';
const context={result:'ok',tenantId:'a',requestHost:'bons.example',canonical:{host:'bons.example'}};
const payload={tenantId:'a',source:{meta:{branding:{primaryColor:'140 50% 30%',secondaryColor:'40 20% 98%',accentColor:'#ccaa44',typography:'classic',logoHorizontalUrl:'https://assets.example/logo.png',notes:'PRIVATE'}},contact:{companyName:'Bons Achados',pix:'PRIVATE'}}};
test('existing public branding drives safe logo, colours and typography without copying secrets',()=>{
 const out=resolveBaSiteChrome({enabled:true,context,payload});
 assert.equal(out.logoUrl,'https://assets.example/logo.png');assert.match(out.style,/hsl\(140 50% 30%\)/);assert.equal(out.fontKey,'classic');assert.equal(JSON.stringify(out).includes('PRIVATE'),false);
 const changed=structuredClone(payload);changed.source.meta.branding.primaryColor='#123456';
 assert.match(resolveBaSiteChrome({enabled:true,context,payload:changed}).style,/#123456/);
 assert.match(resolveBaSiteChrome({enabled:true,context,payload}).style,/hsl\(140 50% 30%\)/);
});
test('default off, cross-tenant, production host mismatch, signed logos and free CSS fail closed',()=>{
 assert.equal(resolveBaSiteChrome({context,payload}),null);
 assert.equal(resolveBaSiteChrome({enabled:true,context,payload:{...payload,tenantId:'b'}}),null);
 assert.equal(resolveBaSiteChrome({enabled:true,context:{...context,requestHost:'other.example',safeMode:false},payload}),null);
 const bad=structuredClone(payload);bad.source.meta.branding.logoHorizontalUrl='https://x.example/storage/v1/object/sign/x?token=SECRET';bad.source.meta.branding.primaryColor='red;url(https://evil.example)';
 const out=resolveBaSiteChrome({enabled:true,context,payload:bad});assert.equal(out.logoUrl,'');assert.doesNotMatch(out.style,/evil|url\(/);
});
test('staging safeMode allows verified secondary visitor host with primary delivery chrome',()=>{
 const staging={...context,requestHost:'just-public-staging.example.workers.dev',safeMode:true};
 const out=resolveBaSiteChrome({enabled:true,context:staging,payload});
 assert.equal(out.logoUrl,'https://assets.example/logo.png');
});
test('disabled integration does not query anything; existing tenants remain outside BA path',async()=>{
 const client={rpc(){throw Error('must not call');}};
 assert.equal((await loadBaSiteIntegration({client})).status,'disabled');
 assert.equal((await loadBaSiteIntegration({enabled:true,locals:{publicRequestContext:context,publicSitePayload:{...payload,tenantId:'b'}},client})).status,'unavailable');
});
test('host-bound public RPC and existing payload are combined without privileged credentials',async()=>{
 const client={rpc(name,args){assert.equal(name,'public_get_ba_catalog_by_host');assert.deepEqual(args,{p_host:'bons.example'});return {abortSignal:async()=>({data:{contract:'ba.catalog.v1',host:'bons.example',offers:[]},error:null})};}};
 const out=await loadBaSiteIntegration({enabled:true,locals:{publicRequestContext:context,publicSitePayloadHost:'bons.example',publicSitePayload:payload},client});
 assert.equal(out.status,'ok');assert.equal(out.chrome.logoUrl,'https://assets.example/logo.png');
});
