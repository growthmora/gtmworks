// The stand-in vendor of the app-life probe. Not part of the product, and it holds no real key. It runs in a container on
// the throwaway Engine's own network and is every vendor at once: the first part of an App's address says how its vendor
// behaves, as words joined by dots (`/rot.secret/mcp`), and POST /set changes one while it runs.
//
//   rot        a refresh token works once: each renewal gives a new one
//   strict     as `rot`, and one used twice ends the whole sign-in
//   norefresh  no refresh token is ever given
//   offline    a refresh token is given only when `offline_access` was asked for, which its metadata lists
//   secret     every client gets a secret, which the token endpoint asks for each time
//   wantsecret as `secret`, and a registration that asks for a client without one is refused
//   loop       only a way back on the person's own computer is registered
//   shut403    its registration answers 403          gone404   its registration answers 404
//   html       its registration answers a page        few       it registers two clients and then answers 429
//   nodoor     its metadata names no registration address
//   own        it knows one client, `own-client`, whose secret is `own-secret`
//   noend      its tokens do not say when they end   form      its token answers are form-encoded
//
// What /set takes, for one kind: `token` (the status its token endpoint answers), `mcp` (the status its server answers),
// `slow` (milliseconds before each answer), `metadata` (the status of its metadata), `cut` (the next renewal is made and its
// answer never sent), `kill` (every access token, or with "all" every token, ends now), `forget` (its clients are unknown).
import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';

const port=Number(process.env.VENDOR_PORT||9123);
const publicUrl=process.env.VENDOR_PUBLIC||`http://vendor:${port}`;
const ttl=Number(process.env.ACCESS_TTL||8);
const log=[]; const note=(kind,fields)=>log.push({at:Date.now(),kind,...fields});
const codes=new Map(), access=new Map(), refresh=new Map(), spent=new Map(), clients=new Map(), made=new Map(), set=new Map();
const json=(response,status,body,headers={})=>{ response.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store',...headers}); response.end(JSON.stringify(body)); };
const readBody=request=>new Promise(resolve=>{ let raw=''; request.on('data',chunk=>{raw+=chunk;}); request.on('end',()=>resolve(raw)); });
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const now=mode=>set.get(mode)??{};

clients.set('own-client',{mode:'nodoor.own',secret:'own-secret'});

createServer(async(request,response)=>{
 try {
  const url=new URL(request.url,publicUrl), path=url.pathname;
  if(path==='/log') return json(response,200,log);
  if(path==='/set') {
   const {mode,...change}=JSON.parse(await readBody(request));
   if(change.kill) for(const [kept,which] of [[access,true],[refresh,change.kill==='all']]) if(which) for(const [token,held] of kept) if(held.mode===mode) kept.delete(token);
   if(change.forget) for(const [client,held] of clients) if(held.mode===mode) clients.delete(client);
   delete change.kill; delete change.forget; set.set(mode,{...now(mode),...change}); return json(response,200,{ok:true});
  }
  const known=/oauth-protected-resource|oauth-authorization-server|openid-configuration/.exec(path)?.[0];
  const mode=(known?path.replace(/^.*(?:oauth-protected-resource|oauth-authorization-server|openid-configuration)/,'')||path:path).split('/')[1];
  const is=word=>mode.split('.').includes(word); const issuer=`${publicUrl}/${mode}`;
  if(now(mode).slow) await sleep(now(mode).slow);
  if(known==='oauth-protected-resource') return json(response,200,{resource:`${issuer}/mcp`,authorization_servers:[issuer]});
  if(known) {
   if(now(mode).metadata) return json(response,now(mode).metadata,{error:'no'});
   return json(response,200,{issuer,authorization_endpoint:`${issuer}/authorize`,token_endpoint:`${issuer}/token`,...(is('nodoor')?{}:{registration_endpoint:`${issuer}/register`}),
    response_types_supported:['code'],grant_types_supported:['authorization_code',...(is('norefresh')?[]:['refresh_token'])],code_challenge_methods_supported:['S256'],
    ...(is('offline')?{scopes_supported:['read','offline_access']}:{}),token_endpoint_auth_methods_supported:is('secret')||is('wantsecret')?['client_secret_basic','client_secret_post']:['none']});
  }
  const step=path.split('/')[2];
  if(step==='register') {
   const asked=JSON.parse(await readBody(request)||'{}'); const count=(made.get(mode)??0)+1; made.set(mode,count);
   note('register',{mode,method:asked.token_endpoint_auth_method,scope:asked.scope??null});
   if(is('shut403')) return json(response,403,{error:'forbidden',error_description:'Client registration is limited to approved partners.'});
   if(is('gone404')) return json(response,404,{error:'not_found'});
   if(is('html')) { response.writeHead(200,{'Content-Type':'text/html'}); return response.end('<html><body><h1>Sign in to continue</h1></body></html>'); }
   if(is('few')&&count>2) return json(response,429,{error:'too_many_requests'},{'Retry-After':'3600'});
   if(is('loop')&&!asked.redirect_uris.every(one=>/^http:\/\/127\.0\.0\.1:\d+\//.test(one))) return json(response,400,{error:'invalid_redirect_uri',error_description:'The provided redirect URIs are not approved.'});
   if(is('wantsecret')&&asked.token_endpoint_auth_method==='none') return json(response,400,{error:'invalid_client_metadata',error_description:'token_endpoint_auth_method none is not supported'});
   const confidential=is('secret')||is('wantsecret'); const client=`client-${randomUUID()}`, secret=confidential?`secret-${randomUUID()}`:undefined;
   clients.set(client,{mode,secret});
   return json(response,201,{client_id:client,...(secret?{client_secret:secret}:{}),redirect_uris:asked.redirect_uris,grant_types:asked.grant_types,token_endpoint_auth_method:confidential?'client_secret_basic':'none'});
  }
  if(step==='authorize') {
   const code=randomUUID(), back=new URL(String(url.searchParams.get('redirect_uri')));
   codes.set(code,{mode,client:url.searchParams.get('client_id'),scope:url.searchParams.get('scope')??''}); note('authorize',{mode,scope:url.searchParams.get('scope')});
   if(url.searchParams.get('deny')) back.searchParams.set('error','access_denied'); else back.searchParams.set('code',code);
   back.searchParams.set('state',String(url.searchParams.get('state'))); response.writeHead(302,{Location:back.href}); return response.end();
  }
  if(step==='token') {
   const form=new URLSearchParams(await readBody(request)); const renewal=form.get('grant_type')==='refresh_token';
   if(now(mode).token) { note(renewal?'refresh-broken':'token-broken',{mode}); return json(response,now(mode).token,{error:'server_error'}); }
   const basic=/^Basic (.+)$/.exec(request.headers.authorization??''); const [id,secret]=basic?Buffer.from(basic[1],'base64').toString().split(':').map(decodeURIComponent):[form.get('client_id'),form.get('client_secret')];
   const client=clients.get(id);
   if(!client||client.secret&&client.secret!==secret) { note('client-refused',{mode,renewal,known:Boolean(client)}); return json(response,401,{error:'invalid_client'}); }
   let family, scope;
   if(renewal) {
    const used=form.get('refresh_token'), held=refresh.get(used);
    if(!held||held.mode!==mode||held.client!==id) {
     note('refresh-refused',{mode}); const again=spent.get(used);
     if(is('strict')&&again) for(const kept of [access,refresh]) for(const [token,one] of kept) if(one.family===again) kept.delete(token);
     return json(response,400,{error:'invalid_grant'});
    }
    ({family,scope}=held); if(is('rot')||is('strict')) { refresh.delete(used); spent.set(used,family); } note('refresh',{mode,family});
   } else {
    const held=codes.get(form.get('code')); if(!held||held.mode!==mode) return json(response,400,{error:'invalid_grant'});
    codes.delete(form.get('code')); family=randomUUID().slice(0,8); scope=held.scope; note('token',{mode,family});
   }
   const token=`at-${randomUUID()}`; access.set(token,{mode,family,until:Date.now()+ttl*1000});
   const again=!is('norefresh')&&(!is('offline')||scope.split(' ').includes('offline_access'))&&(!renewal||is('rot')||is('strict'));
   const next=again?`rt-${randomUUID()}`:undefined; if(next) refresh.set(next,{mode,family,client:id,scope});
   if(renewal&&now(mode).cut) { set.set(mode,{...now(mode),cut:false}); note('cut',{mode}); request.socket.destroy(); return; }
   const given={access_token:token,token_type:'Bearer',...(is('noend')?{}:{expires_in:ttl}),...(next?{refresh_token:next}:{})};
   if(is('form')) { response.writeHead(200,{'Content-Type':'application/x-www-form-urlencoded'}); return response.end(new URLSearchParams(given).toString()); }
   return json(response,200,given);
  }
  if(step!=='mcp'||request.method!=='POST') { response.writeHead(step==='mcp'?405:404); return response.end(); }
  if(now(mode).mcp) { note('server-broken',{mode}); return json(response,now(mode).mcp,{error:'broken'}); }
  const held=access.get(String(request.headers.authorization??'').replace(/^Bearer /,''));
  if(!held||held.mode!==mode||held.until<Date.now()) { note('refused',{mode,why:held?'ended':request.headers.authorization?'unknown':'none'}); return json(response,401,{error:'unauthorized'},{'WWW-Authenticate':`Bearer resource_metadata="${publicUrl}/.well-known/oauth-protected-resource/${mode}/mcp"`}); }
  const body=JSON.parse(await readBody(request)||'{}'); const said=result=>json(response,200,{jsonrpc:'2.0',id:body.id,result},{'Mcp-Session-Id':`s-${held.family}`});
  if(body.method==='initialize') return said({protocolVersion:'2025-03-26',capabilities:{tools:{}},serverInfo:{name:mode,version:'1.0.0'}});
  if(String(body.method??'').startsWith('notifications/')) { response.writeHead(202); return response.end(); }
  if(body.method==='tools/list') return said({tools:[{name:'echo',description:'Echo the text',inputSchema:{type:'object',properties:{text:{type:'string'}},required:['text']}}]});
  if(body.method==='tools/call') { note('call',{mode,family:held.family}); return said({content:[{type:'text',text:`echo ${body.params?.arguments?.text??''}`}],isError:false}); }
  return said({});
 } catch(error) { try { response.writeHead(500); response.end(String(error)); } catch {} }
}).listen(port,'0.0.0.0',()=>console.log(`vendor on ${publicUrl}, access tokens live ${ttl} s`));
