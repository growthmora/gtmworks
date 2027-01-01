import { createClient } from '@supabase/supabase-js';
import { isUuid } from './uuid.mjs';
import { companyAiHeaders } from './plan-board-ai.mjs';
import { cappedBody } from './request-body.mjs';
import { engineOf } from './company-engine.mjs';
import { companyKeyOf, memberHeaders, profileNamed, sameKey } from './engine-caller.mjs';
import { supabaseSettings } from './supabase-settings.mjs';
import { planBoardAt } from './plan-board-gate.mjs';
import { planBoardPrefix } from './plan-board-last.mjs';
import { settleUpload, storeUpload } from './plan-board-files.mjs';
import { agentRole, fileHeaders, gateHeaders, largestFile, uploadHeader } from '../addons/plan-board/contract.mjs';
import { largestCardBody, largestComment, largestContent } from '../addons/plan-board/routes/requests.mjs';

// The way in of a member Agent's Plan board tools (#3421, spec #3414, ADR 0068): the Engine's gtmworks plugin calls this
// route with its Company's one key (the Engine's own `API_SERVER_KEY`, which gtmworks keeps as the Company's Engine record,
// company-engine.mjs engineOf) and names the profile its tool runs in. gtmworks finds which Agent that profile is while the
// Company's Plan board is on (public.plan_board_agent_member), checks the key against that Company's Engine, and passes
// the request to the Add-on as that Agent (contract.mjs agentRole): the Add-on answers it from the Agent's member rows
// alone, with a board Member's routes it names (addons/plan-board/routes/agent.mjs memberAgentReaches) and its own. No
// per-Agent credential exists: an Agent's reach ends with its member row, its own row, or the Plan board turned off,
// which the Add-on and this route read on every request. The tool's session rides along, so an act in a Run a rule's
// "mention an Agent" started sets no rule's mention going (addons/plan-board/store/activity.mjs inRuleRun).

/** @type {any} */
let service;
/** The server's own client, the only one that may read which Agent a profile is; null where the server has none. */
function serviceDb(env=process.env) {
 if(service!==undefined) return service;
 const url=supabaseSettings(env).url, key=env.SUPABASE_SERVICE_ROLE_KEY;
 service=url&&key?createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}}):null;
 return service;
}
const said=(status,error)=>Response.json({error},{status,headers:{'Cache-Control':'no-store'}});

/**
 * The tools' paths, each with the Add-on route it is: read its boards, a board and a card; make a card; change one (an
 * archive among its changes) and move one; its members, labels, Custom Fields and cover; a checklist and its items; a
 * comment; the channels of its Content section (#5840); its content submitted for review (#5555), put on hold and said to be another channel of a card (#5556); a file attached; and, on a board it manages (#5563), its lists, how it
 * shows, and its rules and buttons. `:id` is an id. @type {Array<[string,string,string]>}
 */
const tools=[
 ['GET','boards','/api/agent/boards'],
 ['GET','boards/:id','/api/boards/:id'],
 ['GET','cards/:id','/api/agent/cards/:id'],
 ['POST','lists/:id/cards','/api/agent/lists/:id/cards'],
 ['PATCH','cards/:id','/api/cards/:id'],
 ['POST','cards/:id/move','/api/agent/cards/:id/move'],
 ['POST','cards/:id/members','/api/cards/:id/members'],
 ['DELETE','cards/:id/members/:id','/api/cards/:id/members/:id'],
 ['POST','cards/:id/labels','/api/cards/:id/labels'],
 ['DELETE','cards/:id/labels/:id','/api/cards/:id/labels/:id'],
 ['PUT','cards/:id/fields/:id','/api/cards/:id/fields/:id'],
 ['PUT','cards/:id/cover','/api/cards/:id/cover'],
 ['DELETE','cards/:id/cover','/api/cards/:id/cover'],
 ['POST','cards/:id/checklists','/api/cards/:id/checklists'],
 ['POST','checklists/:id/items','/api/checklists/:id/items'],
 ['PATCH','items/:id','/api/items/:id'],
 ['DELETE','items/:id','/api/items/:id'],
 ['POST','cards/:id/comments','/api/cards/:id/comments'],
 ['POST','cards/:id/content','/api/cards/:id/content'],
 ['POST','cards/:id/content/channels','/api/cards/:id/content/channels'],
 ['PATCH','cards/:id/content/channels/:id','/api/cards/:id/content/channels/:id'],
 ['POST','cards/:id/attachments','/api/agent/cards/:id/attachments'],
 ['PUT','cards/:id/content/hold','/api/cards/:id/content/hold'],
 ['DELETE','cards/:id/content/hold','/api/cards/:id/content/hold'],
 ['PUT','cards/:id/piece','/api/cards/:id/piece'],
 ['DELETE','cards/:id/piece','/api/cards/:id/piece'],
 ['PATCH','boards/:id','/api/agent/boards/:id'],
 ['POST','boards/:id/lists','/api/agent/boards/:id/lists'],
 ['PATCH','lists/:id','/api/agent/lists/:id'],
 ['GET','boards/:id/rules','/api/agent/boards/:id/rules'],
 ['POST','boards/:id/rules','/api/agent/boards/:id/rules'],
 ['GET','boards/:id/rules/log','/api/agent/boards/:id/rules/log'],
 ['PATCH','rules/:id','/api/agent/rules/:id'],
 ['DELETE','rules/:id','/api/agent/rules/:id'],
];

/**
 * The status an attachment's file is settled by (lib/plan-board-files.mjs settleUpload), from the Add-on's answer to it
 * (#3421): a repeat of its key (200) answered the first's attachment, so this file is taken back as a refusal's is; a
 * 5xx is passed on as it came, as the Add-on may have committed before its answer was lost, and the worker decides.
 * @param {number} status
 */
export const uploadSettledAs=status=>status===200?400:status;
/** The Add-on's route a member Agent's tool is for, or null. @param {string} method @param {string[]} tool */
export function memberPath(method,tool) {
 for(const [verb,shape,path] of tools) {
  const parts=shape.split('/');
  if(verb!==method||parts.length!==tool.length) continue;
  const ids=[];
  if(!parts.every((part,at)=>part===':id'?isUuid(tool[at])&&ids.push(tool[at].toLowerCase()):part===tool[at])) continue;
  return path.replace(/:id/g,()=>/** @type {string} */(ids.shift()));
 }
 return null;
}

/**
 * Which Agent a request is: the profile it names, in a Company whose Plan board is on, with that Company's Engine key; null
 * for any other, `unavailable` when the database did not answer.
 * @param {any} db @param {Headers} headers @param {(company:string)=>Promise<{key?:string|null}|null>} engine
 */
export async function memberAgentOf(db,headers,engine) {
 const key=companyKeyOf(headers), profile=profileNamed(headers);
 if(!key||!profile) return null;
 const found=await db.rpc('plan_board_agent_member',{asked:profile});
 if(found.error) return 'unavailable';
 // A profile's name is no unique key of an Agent: each row it names is weighed against its own Company's Engine key, and the
 // request is an Agent only when exactly one is its key's.
 const rows=Array.isArray(found.data)?found.data:[];
 const keys=await Promise.all(rows.map(row=>engine(row.company_id).then(held=>held?.key,()=>null)));
 const matched=rows.filter((_,at)=>typeof keys[at]==='string'&&keys[at]&&sameKey(key,keys[at]));
 return matched.length===1?matched[0]:null;
}

/**
 * One request of a member Agent's tool, answered: the Add-on's answer, or a refusal.
 * @param {Request} request @param {{tool:string[],db?:any,engine?:(company:string)=>Promise<any>,fetching?:typeof fetch}} asked
 */
export async function planBoardMemberAnswer(request,{tool,db=serviceDb(),engine=company=>engineOf(company),fetching=fetch}) {
 const addon=planBoardAt();
 const path=memberPath(request.method,tool);
 if(!addon||!path) return said(404,'notFound');
 if(!companyKeyOf(request.headers)) return said(401,'noKey');
 if(!db) return said(503,'unavailable');
 const at=await memberAgentOf(db,request.headers,engine);
 if(at==='unavailable') return said(503,'unavailable');
 // A key that is not its Company's, a profile that is no Agent's, or a Company whose Plan board is off: nothing.
 if(!at||!isUuid(at.agent_id)) return said(403,'notAnAgent');
 const session=request.headers.get(memberHeaders.session)??'';
 /** @type {Record<string,string>} */
 const headers={[gateHeaders.key]:addon.key,[gateHeaders.person]:at.agent_id,[gateHeaders.company]:at.company_id,[gateHeaders.role]:agentRole,
  [gateHeaders.prefix]:planBoardPrefix(at.slug),[gateHeaders.agent]:at.agent_id,
  ...(/^[A-Za-z0-9_.:-]{1,200}$/.test(session)?{[gateHeaders.session]:session}:{}),
  ...(at.turned_on?{[gateHeaders.onSince]:String(at.turned_on)}:{}),
  // Company-wide AI turned off (#3704): the Add-on offers the Agent no AI act and no suggestion.
  ...await companyAiHeaders(db,at.company_id)};
 const idempotency=request.headers.get(memberHeaders.key);
 if(idempotency) headers[memberHeaders.key]=idempotency;
 /** @type {BodyInit|null} */
 let body=null;
 /** @type {{id:string,size:number,type:string}|null} */
 let stored=null;
 if(path.endsWith('/attachments')) {
  // A file from the Agent's work folder is stored as a page's file is (#1375), and passed on as its id alone.
  const declared=Number(request.headers.get('content-length'));
  if(declared>largestFile) return said(413,'fileTooLarge');
  const kept=await storeUpload(at.company_id,request.body,request.headers.get('content-type'));
  if(kept&&'tooLarge' in kept) return said(413,'fileTooLarge');
  if(!kept) return said(503,'unavailable');
  stored=kept;
  Object.assign(headers,{[fileHeaders.stored]:kept.id,[fileHeaders.size]:String(kept.size),[fileHeaders.type]:kept.type,
   [uploadHeader]:request.headers.get(uploadHeader)??''});
 } else if(request.method!=='GET'&&request.method!=='DELETE') {
  // Read only up to the largest card change or comment (#778), or a card's content written or submitted (#5555, #5840): a longer body is refused before it is held whole.
  const bytes=await cappedBody(request,/\/content(?:$|\/channels)/.test(path)?largestContent:Math.max(largestCardBody,largestComment));
  if(!bytes) return said(413,'tooLarge');
  body=new TextDecoder().decode(bytes);
  headers['content-type']='application/json';
 }
 let answer;
 try { answer=await fetching(new URL(path,addon.origin),{method:request.method,headers,body,signal:AbortSignal.timeout(30000)}); }
 catch { return said(503,'unavailable'); }
 if(stored) await settleUpload(at.company_id,stored.id,uploadSettledAs(answer.status)).catch(()=>{});
 return new Response(await answer.arrayBuffer(),{status:answer.status,headers:{'Content-Type':answer.headers.get('content-type')??'application/json; charset=utf-8','Cache-Control':'no-store'}});
}
