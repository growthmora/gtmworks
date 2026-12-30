// The stand-in vendor of the team-tools probes (#1129). Not part of the product, and it holds no real key. It runs in a
// container on the throwaway Engine's own network and serves Apps, one for each kind of sign-in gtmworks's Apps use
// (lib/engine/apps.mjs), as streamable HTTP MCP servers with one tool, `echo`, but for the one that stands in for GitHub:
//
//   /rot/mcp     a browser sign-in (OAuth with discovery, dynamic registration, PKCE) whose refresh token is ROTATED:
//                each refresh hands out a new one and the one used stops working, as a vendor that rotates does
//   /keep/mcp    the same, but the refresh token stays the same and keeps working after it is used
//   /form/mcp    the same as /rot, but its token endpoint answers as GitHub's documents it: form-encoded, unless the
//                request asks for JSON with an Accept header
//   /loop/mcp    as /keep, but its registration takes only a loopback way back, as some vendors' does (#4621)
//   /shut/mcp    as /keep, but its registration takes no way back at all (#4621)
//   /header/mcp  a header key: `Authorization: Bearer probe-header-key`
//   /github/mcp  the same key, and two of GitHub's own tools over issues kept here: `issue_read` and `issue_write`, in the
//                shape GitHub's server answers (its MinimalIssue: no `labels` on an issue with none), for #5027
//
// An access token lives ACCESS_TTL seconds (20 by default), so a probe sees a renewal within a minute. The person's side
// of a sign-in is the probe itself: it opens /<kind>/authorize and follows the redirect wherever it points.
//
// GET /issues gives the issues as they are now. GET /log gives every token handed out, every refresh asked for (kept or refused) and every tool call (with the access
// token that made it, shortened), so a probe can tell which profile's copy renewed and which one a call used.
import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';

const port=Number(process.env.VENDOR_PORT||9123);
const publicUrl=process.env.VENDOR_PUBLIC||`http://vendor:${port}`;
const ttl=Number(process.env.ACCESS_TTL||20);
const HEADER_KEY='probe-header-key';
const issues=new Map([[1,{number:1,title:'Add a size guide',body:'As asked.',state:'open'}],[2,{number:2,title:'Show the stock',body:'As asked.',state:'open',labels:['ready-for-agent']}]]);
const number={type:'number'}, string={type:'string'}, list={type:'array',items:string};
const githubTools=[{name:'issue_read',description:'Read an issue',annotations:{readOnlyHint:true},inputSchema:{type:'object',properties:{method:{type:'string',enum:['get','get_comments']},owner:string,repo:string,issue_number:number},required:['method','owner','repo','issue_number']}},
 {name:'issue_write',description:'Make or change an issue',inputSchema:{type:'object',properties:{method:{type:'string',enum:['create','update']},owner:string,repo:string,issue_number:number,title:string,body:string,labels:list,state:string},required:['method','owner','repo']}}];
const github=(name,given)=>{
 const held=issues.get(given.issue_number);
 if(name==='issue_write'&&held) { for(const key of ['title','body','state','labels']) if(given[key]!==undefined) held[key]=given[key]; if(!held.labels?.length) delete held.labels; }
 return held?{content:[{type:'text',text:JSON.stringify(held)}],isError:false}:{content:[{type:'text',text:'failed to get issue: 404 Not Found'}],isError:true};
};
const log=[];
const note=(kind,fields)=>{ log.push({at:new Date().toISOString(),kind,...fields}); if(log.length>2000) log.splice(0,log.length-2000); };
const codes=new Map();      // code -> {mode, redirect}
const access=new Map();     // access token -> {mode, family, until}
const refresh=new Map();    // refresh token -> {mode, family, live}
const short=token=>String(token||'').slice(0,8);
const json=(response,status,body,headers={})=>{ response.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store',...headers}); response.end(JSON.stringify(body)); };
const readBody=request=>new Promise(resolve=>{ let raw=''; request.on('data',chunk=>{raw+=chunk;}); request.on('end',()=>resolve(raw)); });
const bearer=request=>{ const value=String(request.headers.authorization||''); return value.startsWith('Bearer ')?value.slice(7):''; };
const MODES=['rot','keep','form','loop','shut'];
const issue=(mode,family)=>{
 const token=`at-${mode}-${randomUUID()}`;
 access.set(token,{mode,family,until:Date.now()+ttl*1000});
 return token;
};
const tokens=(request,response,mode,body)=>{
 if(mode!=='form'||String(request.headers.accept||'').includes('application/json')) return json(response,200,body);
 note('form-encoded',{mode,accept:request.headers.accept??null});
 response.writeHead(200,{'Content-Type':'application/x-www-form-urlencoded; charset=utf-8'}); response.end(new URLSearchParams(body).toString());
};
const newRefresh=(mode,family)=>{ const token=`rt-${mode}-${randomUUID()}`; refresh.set(token,{mode,family,live:true}); return token; };

const server=createServer(async(request,response)=>{
 try {
  const url=new URL(request.url,publicUrl);
  const path=url.pathname;
  if(request.method==='GET'&&path==='/log') return json(response,200,log);
  if(request.method==='GET'&&path==='/issues') return json(response,200,[...issues.values()]);
  if(request.method==='GET'&&(path==='/'||path==='/health')) return json(response,200,{ok:true});
  // RFC 9728: the protected resource's metadata names its own authorization server, one per kind.
  if(path.includes('oauth-protected-resource')) {
   const suffix=path.replace(/^.*oauth-protected-resource/,'')||'/rot/mcp';
   const mode=MODES.find(one=>suffix.startsWith(`/${one}/`))||'rot';
   return json(response,200,{resource:`${publicUrl}${suffix}`,authorization_servers:[`${publicUrl}/${mode}`]});
  }
  // RFC 8414: the issuer's metadata, asked for with the issuer's path after the well-known part or before it.
  if(path.includes('oauth-authorization-server')||path.includes('openid-configuration')) {
   const mode=MODES.find(one=>path.includes(`/${one}`))||'rot';
   const issuer=`${publicUrl}/${mode}`;
   return json(response,200,{issuer,authorization_endpoint:`${issuer}/authorize`,token_endpoint:`${issuer}/token`,registration_endpoint:`${issuer}/register`,
    response_types_supported:['code'],grant_types_supported:['authorization_code','refresh_token'],code_challenge_methods_supported:['S256'],
    token_endpoint_auth_methods_supported:['none','client_secret_post']});
  }
  const [, mode, step]=path.split('/');
  if(MODES.includes(mode)&&step==='register'&&request.method==='POST') {
   const body=JSON.parse(await readBody(request)||'{}');
   const loopback=(body.redirect_uris||[]).every(one=>/^http:\/\/(127\.0\.0\.1|localhost):\d+\//.test(one));
   if(mode==='shut'||mode==='loop'&&!loopback) { note('register-refused',{mode,redirect_uris:body.redirect_uris||[]}); return json(response,400,{error:'invalid_redirect_uri',error_description:'The provided redirect URIs are not approved for use by this authorization server.'}); }
   const client=`client-${mode}-${randomUUID().slice(0,8)}`;
   note('register',{mode,client,redirect_uris:body.redirect_uris||[]});
   return json(response,201,{client_id:client,client_secret:`secret-${client}`,redirect_uris:Array.isArray(body.redirect_uris)?body.redirect_uris:[],token_endpoint_auth_method:'client_secret_post'});
  }
  if(MODES.includes(mode)&&step==='authorize'&&request.method==='GET') {
   const code=randomUUID();
   const redirect=String(url.searchParams.get('redirect_uri'));
   codes.set(code,{mode,redirect});
   note('authorize',{mode,redirect});
   const back=new URL(redirect);
   back.searchParams.set('code',code);
   if(url.searchParams.get('state')) back.searchParams.set('state',String(url.searchParams.get('state')));
   response.writeHead(302,{Location:back.href});
   return response.end();
  }
  if(MODES.includes(mode)&&step==='token'&&request.method==='POST') {
   const form=new URLSearchParams(await readBody(request));
   if(form.get('grant_type')==='refresh_token') {
    const used=String(form.get('refresh_token')||'');
    const held=refresh.get(used);
    if(!held||!held.live||held.mode!==mode) { note('refresh-refused',{mode,refresh:short(used)}); return json(response,400,{error:'invalid_grant'}); }
    let next=used;
    if(mode!=='keep') { held.live=false; next=newRefresh(mode,held.family); }
    const token=issue(mode,held.family);
    note('refresh',{mode,family:held.family,refresh:short(used),access:short(token),new_refresh:short(next)});
    return tokens(request,response,mode,{access_token:token,token_type:'Bearer',expires_in:ttl,refresh_token:next});
   }
   const granted=codes.get(String(form.get('code')||''));
   if(!granted||granted.mode!==mode) return json(response,400,{error:'invalid_grant'});
   codes.delete(String(form.get('code')));
   const family=randomUUID().slice(0,8);
   const token=issue(mode,family), next=newRefresh(mode,family);
   note('token',{mode,family,access:short(token),refresh:short(next)});
   return tokens(request,response,mode,{access_token:token,token_type:'Bearer',expires_in:ttl,refresh_token:next});
  }
  if(request.method!=='POST') { response.writeHead(405); return response.end(); }
  // The three MCP servers.
  const kind=path.startsWith('/header/')?'header':path.startsWith('/github/')?'github':MODES.find(one=>path.startsWith(`/${one}/`));
  if(!kind) { response.writeHead(404); return response.end(); }
  const given=bearer(request);
  const unauthorized=()=>json(response,401,{error:'unauthorized'},{'WWW-Authenticate':`Bearer resource_metadata="${publicUrl}/.well-known/oauth-protected-resource${path}"`});
  if((kind==='header'||kind==='github')&&given!==HEADER_KEY) { note('refused',{mode:kind,access:short(given)}); return unauthorized(); }
  if(kind!=='header'&&kind!=='github') {
   const held=access.get(given);
   if(!held||held.mode!==kind||held.until<Date.now()) { note('refused',{mode:kind,access:short(given),why:held?'expired':'unknown'}); return unauthorized(); }
  }
  const body=JSON.parse(await readBody(request)||'{}');
  const answer=result=>({jsonrpc:'2.0',id:body.id,result});
  if(body.method==='initialize') return json(response,200,answer({protocolVersion:'2025-03-26',capabilities:{tools:{}},serverInfo:{name:`probe-${kind}`,version:'1.0.0'}}),{'Mcp-Session-Id':`s-${kind}`});
  if(String(body.method||'').startsWith('notifications/')) { response.writeHead(202); return response.end(); }
  if(kind==='github'&&body.method==='tools/list') return json(response,200,answer({tools:githubTools}),{'Mcp-Session-Id':`s-${kind}`});
  if(kind==='github'&&body.method==='tools/call') {
   const {name,arguments:given={}}=body.params??{};
   note('call',{mode:kind,tool:name,issue:given.issue_number});
   return json(response,200,answer(github(name,given)),{'Mcp-Session-Id':`s-${kind}`});
  }
  if(body.method==='tools/list') return json(response,200,answer({tools:[{name:'echo',description:'Echo the text',inputSchema:{type:'object',properties:{text:{type:'string'}},required:['text']}}]}),{'Mcp-Session-Id':`s-${kind}`});
  if(body.method==='tools/call') {
   const text=String(body.params?.arguments?.text||'');
   note('call',{mode:kind,access:short(given),text});
   return json(response,200,answer({content:[{type:'text',text:`echo ${kind}: ${text}`}],isError:false}),{'Mcp-Session-Id':`s-${kind}`});
  }
  return json(response,200,answer({}));
 } catch(error) { try { response.writeHead(500); response.end(String(error)); } catch {} }
});
server.listen(port,'0.0.0.0',()=>console.log(`vendor on ${publicUrl}, access tokens live ${ttl} s`));
