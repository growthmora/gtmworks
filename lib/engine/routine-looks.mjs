import { lookSources } from '../look-sources.mjs';
import { engineRequest } from './transport.mjs';
import { isOlder, markOlder } from './older-plugin.mjs';
import { boundedJson, manage, query, reachable } from './wire.mjs';

// A Routine that runs only when something is new in an App (#4204, ADR 0079). gtmworks's plugin keeps what it looks at and
// what it saw in the Agent's own profile and makes the look (gtmworks-plugin/routine_looks.py); the job itself holds only
// the name of the plugin's own file in its `script`. Nothing here takes or sends a script, a command or a path: a choice is
// an App of `lookSources`, a kind of record and a filter, and anything else in it is refused.

/** The plugin's own file for one job. @param {string} id */
export const lookScript=id=>`gtmworks-look-${id}.py`;
const compares=['is','not','contains','more','less'];
const only=(value,keys)=>!!value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
const kindName=/^[a-z][a-z0-9_]{0,63}(\.[a-z0-9_]{1,64}){0,8}$/;
/** @param {any} filter */
const isFilter=filter=>filter===null||(only(filter,['field','compare','value'])&&typeof filter.field==='string'&&/^[a-z][a-z0-9_]{0,63}$/.test(filter.field)
 &&compares.includes(filter.compare)&&typeof filter.value==='string'&&!!filter.value.trim()&&filter.value.length<=200);
/** What a person may choose: null for off. @param {any} look */
export const isRoutineLook=look=>look===null||(only(look,['source','kind','filter'])&&lookSources.some(({id})=>id===look.source)
 &&typeof look.kind==='string'&&kindName.test(look.kind)&&isFilter(look.filter));

const time=value=>typeof value==='number'&&Number.isFinite(value)&&value>0?new Date(value*1000).toISOString():null;
const words=value=>typeof value==='string'?value.slice(0,300):'';
// A row without its count is a row not read: no figure is made up for it.
/** @param {any} row @returns {import('../engine.mjs').RoutineLook} */
const heldLook=row=>!Number.isSafeInteger(row.saved)||row.saved<0?{state:'unread'}:({state:'found',source:words(row.source),kind:words(row.kind),name:words(row.name)||words(row.kind),filter:isFilter(row.filter)?row.filter:null,
 where:row.where&&typeof row.where==='object'?{field:words(row.where.field),compare:words(row.where.compare),value:words(row.where.value)}:null,
 lookedAt:time(row.looked_at),outcome:['nothing','new','failed','asked'].includes(row.outcome)?row.outcome:null,saved:row.saved,ranAt:time(row.ran_at),ranAs:typeof row.ran_as==='string'?row.ran_as:null});
/** The profile's looks by their job, `older` when the running plugin cannot say them yet (#4491), null when they cannot be read.
 * @param {any} connection @returns {Promise<Map<string,import('../engine.mjs').RoutineLook>|'older'|null>} */
export async function readLooks(connection) {
 try {
  const {response,result}=await manage(connection,`/api/plugins/gtmworks/routine-looks${query(connection.profile)}`);
  if(isOlder(response)) return 'older';
  return response.ok&&Array.isArray(result?.looks)?new Map(result.looks.filter(row=>typeof row?.job==='string').map(row=>[row.job,heldLook(row)])):null;
 } catch { return null; }
}

// The gateway gives a choice 50 s (routine_looks.py ASKED_SECONDS), so its answer comes before this ends. It waits on the
// App's vendor, so it takes none of the listener's places (transport.mjs `apart`, #3266).
/** @param {any} connection @param {string} act @param {object} body @returns {Promise<{status:number,result:any}|null>} */
async function ask(connection,act,body) {
 if(!reachable(connection)) return null;
 const path=`/gtmworks/routine-looks/${act}`;
 try {
  const response=await engineRequest(connection,{path,method:'POST',body:{profile:connection.profile,...body},deadline:60000,apart:true});
  const result=await boundedJson(response);
  return isOlder(await markOlder(connection,path,response,result))?{status:404,result:{state:'older'}}:{status:response.status,result};
 } catch { return null; }
}
const listOf=(rows,extra)=>rows.filter(row=>typeof row?.id==='string'&&typeof row.name==='string').map(row=>({id:row.id,name:row.name,...extra(row)}));
/** @param {any} answer @param {'kinds'|'fields'} part @param {(row:any)=>object} extra */
const choices=(answer,part,extra)=>{
 if(!answer) return {state:'unreachable'};
 if(answer.result?.state==='no_app') return {state:'noApp'};
 if(answer.result?.state==='older') return {state:'older'};
 return answer.status===200&&answer.result?.state==='read'&&Array.isArray(answer.result[part])?{state:'found',[part]:listOf(answer.result[part],extra)}:{state:'unread'};
};
/** The kinds of record an App has. @param {any} connection @param {{source:string}} asked @returns {Promise<import('../engine.mjs').LookKinds>} */
export const readLookKinds=async(connection,{source})=>/** @type {any} */(choices(await ask(connection,'kinds',{source}),'kinds',()=>({})));
/** The fields of a kind a filter may use. @param {any} connection @param {{source:string,kind:string}} asked @returns {Promise<import('../engine.mjs').LookFields>} */
export const readLookFields=async(connection,{source,kind})=>/** @type {any} */(choices(await ask(connection,'fields',{source,kind}),'fields',row=>({
 type:words(row.type),compares:Array.isArray(row.compares)?row.compares.filter(each=>compares.includes(each)):[],options:Array.isArray(row.options)?listOf(row.options,()=>({})):[]})));
/** The choice turned on or off for one job. `lost` when no answer came, so whether it was is not known.
 * @param {any} connection @param {{id:string,look:any}} change @returns {Promise<{state:'done'|'lost'|'missing'|'refused'|'failed'|'noApp'|'ownScript'|'watchesPage'|'startsAfter'|'badValue'|'unread'}>} */
export async function writeLook(connection,{id,look}) {
 const answer=await ask(connection,look?'on':'off',{job:id,...(look?{source:look.source,look:{kind:look.kind,filter:look.filter}}:{})});
 if(!answer||answer.status>=500) return {state:'lost'};
 if(answer.status===422) return {state:answer.result?.detail==='filter value'?'badValue':'refused'};
 const state=answer.result?.state;
 if(state===(look?'on':'off')) return {state:'done'};
 return {state:state==='older'?'older':state==='missing'?'missing':state==='no_app'?'noApp':state==='own_script'?'ownScript':state==='watches_page'?'watchesPage':state==='starts_after'?'startsAfter':state==='unread'?'unread':'failed'};
}
/** Whether a Routine's look is the one chosen. @param {import('../engine.mjs').RoutineLook|null} held @param {any} look */
export const holdsLook=(held,look)=>look===null?held===null:held?.state==='found'&&held.source===look.source&&held.kind===look.kind
 &&(held.filter===null||look.filter===null?held.filter===look.filter:['field','compare','value'].every(key=>held.filter?.[key]===look.filter[key]));
