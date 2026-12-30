import { hex } from './words.mjs';

// Part of the fake Engine (tests/fake-hermes-socket.mjs), a file per concern since #1753: the Company's saved sign-ins (#5402), as
// docs/engine-probes/vault.md recorded Hermes's `browser_vault` with gtmworks's plugin around it (gtmworks-plugin/vault.py). The page
// in front on the Agent's Screen is `vault.page`; the Engine's two requests are asked by the caller's own `ask`, and what a
// person typed is in `vault.items` and `vault.codes` alone, as a test reads it.

export const newVault=()=>({page:'https://shop.example',timeout:180000,
 items:/** @type {{handle:string,origin:string,name:string,password:string,label?:string,created?:string,revision?:number}[]} */([]),codes:/** @type {string[]} */([]),filled:/** @type {string[]} */([]),
 // The vault is there and its key does not open it (`unopened`); the next write is done and its answer lost (`lost`).
 unopened:false,lost:false});

const refused=(/** @type {string} */ error_type,/** @type {string} */ error,/** @type {any} */ more={})=>({success:false,error_type,error,...more});

/**
 * One call of the tool. `turn`: what the Turn keeps, so a person who gave nothing is not asked again in it. `ask` answers
 * `{value}`, or anything else for a box that closed with no answer.
 * @param {{vault:ReturnType<typeof newVault>,args:any,turn:{vaultClosed?:boolean},ask:(method:string,params:any,timeout:number)=>Promise<any>}} call
 */
export async function callVault({vault,args,turn,ask}) {
 const site=vault.page; const action=args?.action;
 if(action==='list') return {success:true,items:vault.items.map(({handle,origin,name})=>({handle,site:origin,name}))};
 if(action==='fill') {
  const item=vault.items.find(one=>one.handle===args.handle);
  if(!item) return refused('unknown_handle','No saved sign-in has this handle.');
  if(item.origin!==site) return refused('origin_mismatch',`Refused: current page origin (${site}) does not match.`);
  vault.filled.push(item.handle); return {success:true,filled_fields:2,origin:site};
 }
 if(turn.vaultClosed) return refused('asked_already','The person did not give it when asked in this turn.');
 const login=action==='save_login'; const host=site.split('://')[1];
 const said=await ask(login?'vault.save_login':'vault.code',login?{origin:site,site:host}:{site:host,hint:''},vault.timeout);
 if(typeof said?.value!=='string') { turn.vaultClosed=true; return refused('prompt_unavailable',`The box in the chat for ${site} closed with no answer.`,{site}); }
 if(!said.value) { turn.vaultClosed=true; return refused(login?'save_declined':'code_declined','The person pressed "Not now".',{site}); }
 if(!login) { vault.codes.push(said.value); return {success:true,filled_fields:1,origin:site,site}; }
 const {identifier,password}=JSON.parse(said.value); const handle=`vault_${hex(12)}`;
 vault.items=[...vault.items.filter(one=>one.origin!==site||one.name!==identifier),{handle,origin:site,name:identifier,password}];
 vault.filled.push(handle);
 return {success:true,handle,origin:site,site};
}

/**
 * The same in a Team chat, whose viewers are told through the plugin's route (`sign_in.request`) and answer by the request's id
 * (`answer`); `open` lists the one that waits for a viewer that comes later.
 * @param {{vault:ReturnType<typeof newVault>,action:string,turn:any,publish:(type:string,payload:any)=>void}} given
 */
export function vaultBox({vault,action,turn,publish}) {
 const call=`call-${hex(6)}`; let settle=(/** @type {any} */ _,/** @type {string} */ __='')=>{};
 const answer=callVault({vault,args:{action},turn,ask:(method,params,timeout)=>new Promise(resolve=>{
  const id=`srq-${hex(12)}`; const prompt={kind:'sign_in',prompt_id:id,method,params};
  const timer=setTimeout(()=>settle({},'timeout'),timeout); timer.unref();
  settle=(said,reason='interrupted')=>{ if(turn.signIn?.prompt.prompt_id!==id) return; clearTimeout(timer); turn.signIn=null; publish('request.cancel',{id,method,reason}); resolve(said); };
  turn.signIn={prompt,answer:(/** @type {string} */ value)=>settle({value},'resolved')};
  publish('sign_in.request',prompt);
 })});
 return {op:'',call,settle:()=>settle({}),answer};
}

/**
 * Hermes's own vault calls (tui_gateway/methods_vault.py of v1.1.0), as docs/engine-probes/vault.md recorded them: `vault.list`,
 * `vault.add`, `vault.update` and `vault.remove`. A list has no password in it, and one a password manager keeps stands beside.
 * @param {ReturnType<typeof newVault>} vault @param {string} method @param {any} params
 * @param {(result:any)=>void} ok @param {(code:number,message:string)=>void} fail @param {()=>void} drop
 */
export function vaultCall(vault,method,params,ok,fail,drop) {
 if(vault.unopened) return fail(5095,'The vault on disk cannot be decrypted with the key found; refusing to start over it.');
 const answer=(/** @type {any} */ result)=>{ if(vault.lost) { vault.lost=false; drop(); } else ok(result); };
 const at=vault.items.findIndex(one=>one.handle===params.id); const item=vault.items[at];
 if(method==='vault.list') return ok({items:[...vault.items.map(one=>({id:one.handle,kind:'login',label:one.label??one.origin.split('://')[1],origin:one.origin,
  created_at:one.created??'2026-12-01T09:30:00.123456+00:00',revision:one.revision??0,identifier:one.name,identifier_type:'email',has_otp:false,backend:'local'})),
  {id:'card_1',kind:'payment',label:'A card',origin:null,created_at:'2026-12-01T09:30:00+00:00',revision:0,backend:'local'},
  {id:'op_1',kind:'login',label:'In a manager',origin:'https://manager.example',created_at:'',identifier:'manager@example.com',identifier_type:'email',backend:'onepassword'}]});
 if(method==='vault.add') {
  const {identifier,password,identifier_type:type}=params.secret??{};
  if(params.kind!=='login'||!params.label||!params.origin||!identifier||!password||!['email','phone','username'].includes(type)) return fail(5095,'login items need a label, an origin, an identifier and a password');
  const handle=`vault_${hex(12)}`;
  vault.items.push({handle,origin:params.origin,name:identifier,password,label:params.label,created:new Date().toISOString(),revision:0});
  return answer({id:handle});
 }
 if(method==='vault.update') {
  if(!item) return fail(5095,'no such vault item');
  if(params.expected_revision!==undefined&&params.expected_revision!==(item.revision??0)) return fail(5195,'the item changed since it was read');
  const {identifier,password}=params.secret??{};
  if([params.label,identifier,password].includes('')) return fail(5095,'a field may not be empty');
  Object.assign(item,{...(params.label===undefined?{}:{label:params.label}),...(identifier===undefined?{}:{name:identifier}),...(password===undefined?{}:{password}),revision:(item.revision??0)+1});
  return answer({id:item.handle});
 }
 if(method==='vault.remove') { if(item) vault.items.splice(at,1); return answer({removed:!!item}); }
 return fail(-32601,`unknown method: ${method}`);
}
