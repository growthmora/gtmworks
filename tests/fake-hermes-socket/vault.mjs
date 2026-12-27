import { hex } from './words.mjs';

// Part of the fake Engine (tests/fake-hermes-socket.mjs), a file per concern since #1753: the Company's saved sign-ins (#5402), as
// docs/engine-probes/vault.md recorded Hermes's `browser_vault` with gtmworks's plugin around it (gtmworks-plugin/vault.py). The page
// in front on the Agent's Screen is `vault.page`; the Engine's two requests are asked by the caller's own `ask`, and what a
// person typed is in `vault.items` and `vault.codes` alone, as a test reads it.

export const newVault=()=>({page:'https://shop.example',timeout:180000,
 items:/** @type {{handle:string,origin:string,name:string,password:string}[]} */([]),codes:/** @type {string[]} */([]),filled:/** @type {string[]} */([])});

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
