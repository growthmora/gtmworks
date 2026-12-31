import { isUuid } from './uuid.mjs';
import { companyAiHeaders } from './plan-board-ai.mjs';
import { cappedBody } from './request-body.mjs';
import { createClient } from '@supabase/supabase-js';
import { supabaseSettings } from './supabase-settings.mjs';
import { planBoardAt } from './plan-board-gate.mjs';
import { planBoardPrefix } from './plan-board-last.mjs';
import { sameContract, updatingRefusal } from './plan-board-contract.mjs';
import { readFile, settleUpload, storeUpload } from './plan-board-files.mjs';
import { fileHeaders, gateHeaders, largestFile, uploadHeader } from '../addons/plan-board/contract.mjs';
import { largestComment } from '../addons/plan-board/routes/requests.mjs';

// The way in of an Agent's three tools on a Plan card (#1384, spec #1365, ADR 0045 item 4): read this card, read this
// board, comment on this card (lib/engine/gtmworks-plugin/plan.py). The plugin calls this route from the Engine with the
// grant of the Run it acts in, and nothing else: no cookie, no person. The grant is read by its hash
// (public.plan_board_mention_granted): it answers only while its Run goes on, its Member is still an active Member to whom
// the Agent is shown, and the Plan board is on; then the request goes to the Add-on as the gate sends a person's, as that
// Member, with the Agent and the mention named (contract.mjs, gateHeaders.agent and .mention). The Add-on lets such a
// request reach the tools' own routes alone, for the mention's card and board alone (addons/plan-board/routes/agent.mjs),
// so no tool moves, changes, archives or joins a card. Any other grant, or a tool that is none of the three, is refused.
// An AI act's Run (#1385, lib/plan-board-acts.mjs) carries a grant the same way (public.plan_board_act_granted): the main
// Agent reads its card (or its list and the image the person sent) and its board, and hands its suggestion and the
// cover image it made, and the Add-on answers such a request with its act routes alone (addons/plan-board/routes/acts.mjs).

/** @type {any} */
let service;
/** The server's own client, the only one that may read a grant or a mention's Run; null where the server has none. */
function serviceDb(env=process.env) {
 if(service!==undefined) return service;
 const url=supabaseSettings(env).url, key=env.SUPABASE_SERVICE_ROLE_KEY;
 service=url&&key?createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}}):null;
 return service;
}
const said=(status,error)=>Response.json({error},{status,headers:{'Cache-Control':'no-store'}});

/**
 * The Add-on's route a tool's request is for: its card, its board, a comment, or a file for a comment the Agent wrote; for
 * an AI act (#1385), the image it reads, its suggestion and the cover image it made. Null for anything else. Which of them
 * a grant reaches is the Add-on's to answer. @param {string} method @param {string[]} tool @param {URLSearchParams} query
 */
export function agentPath(method,tool,query) {
 const board=query.get('board');
 const asked=board?`?board=${encodeURIComponent(board)}`:'';
 if(method==='GET'&&tool.length===1&&tool[0]==='card') return `/api/agent/card${asked}`;
 if(method==='GET'&&tool.length===1&&tool[0]==='board') return `/api/agent/board${asked}`;
 if(method==='POST'&&tool.length===1&&tool[0]==='comments') return '/api/agent/comments';
 if(method==='POST'&&tool.length===3&&tool[0]==='comments'&&isUuid(tool[1])&&tool[2]==='files') return `/api/agent/comments/${tool[1].toLowerCase()}/files`;
 // An AI act's (#1385): the image a card is made from, the suggestion, and the cover image the Agent made.
 if(method==='GET'&&tool.length===1&&tool[0]==='image') return '/api/agent/image';
 if(method==='POST'&&tool.length===1&&tool[0]==='suggestion') return '/api/agent/suggestion';
 if(method==='POST'&&tool.length===2&&tool[0]==='suggestion'&&tool[1]==='image') return '/api/agent/suggestion/image';
 return null;
}

/**
 * The Run behind an Agent's comment, for its page (app/c/[slug]/plan/runs/[mention]): read for the person the page signed
 * in, while they are an active Member of the Company and the Agent is shown to them (public.plan_board_mention_read), or
 * null. Whether they read its boards is then the Add-on's to answer, which the page asks it.
 * @param {string} company @param {string} mention @param {string} person
 */
export async function planRunRead(company,mention,person,db=serviceDb()) {
 if(!db||!isUuid(mention)) return null;
 const {data,error}=await db.rpc('plan_board_mention_read',{c:company,asked:mention.toLowerCase(),person});
 // Unread is not "no such Run" (#777): the page says it could not load.
 if(error) throw new Error('the Run behind the comment could not be read');
 return Array.isArray(data)?data[0]??null:null;
}

/**
 * The Run a grant is for, as the gate passes it on: a mention's (public.plan_board_mention_granted), or else an AI act's
 * (public.plan_board_act_granted, #1385), with the act named; null for a grant of neither, `unavailable` when the
 * database did not answer. @param {any} db @param {string} grant
 */
async function grantedRun(db,grant) {
 const mention=await db.rpc('plan_board_mention_granted',{asked:grant});
 if(mention.error) return 'unavailable';
 if(Array.isArray(mention.data)&&mention.data[0]) return mention.data[0];
 const act=await db.rpc('plan_board_act_granted',{asked:grant});
 if(act.error) return 'unavailable';
 return Array.isArray(act.data)?act.data[0]??null:null;
}

/** The grant a request carries, as the plugin writes it. @param {Headers} headers */
export const grantOf=headers=>/^Bearer ([A-Za-z0-9_-]{43})$/.exec(headers.get('authorization')??'')?.[1]??null;

/**
 * One request of an Agent's tool, answered: the Add-on's answer, or a refusal.
 * @param {Request} request @param {{tool:string[],query:URLSearchParams,db?:any,fetching?:typeof fetch}} asked the tool's path and its query
 */
export async function planBoardAgentAnswer(request,{tool,query,db=serviceDb(),fetching=fetch}) {
 const addon=planBoardAt();
 const path=agentPath(request.method,tool,query);
 if(!addon||!path) return said(404,'notFound');
 const grant=grantOf(request.headers);
 if(!grant) return said(401,'noGrant');
 if(!db) return said(503,'unavailable');
 const at=await grantedRun(db,grant);
 if(at==='unavailable') return said(503,'unavailable');
 // A grant whose Run ended, or that was never one, reaches nothing.
 if(!at) return said(403,'runEnded');
 // An Add-on built with another contract, one an update left running, is asked nothing (#3429).
 if(await sameContract(addon,{fetching})===false) return updatingRefusal();
 /** @type {Record<string,string>} */
 const headers={[gateHeaders.key]:addon.key,[gateHeaders.person]:at.person_id,[gateHeaders.company]:at.company_id,[gateHeaders.role]:at.role,
  [gateHeaders.prefix]:planBoardPrefix(at.slug),[gateHeaders.agent]:at.agent_id,...(at.act?{[gateHeaders.act]:at.act}:{[gateHeaders.mention]:at.mention}),
  ...(at.turned_on?{[gateHeaders.onSince]:String(at.turned_on)}:{}),
  // Company-wide AI turned off (#3704): the Add-on offers the Agent no AI act and no suggestion.
  ...await companyAiHeaders(db,at.company_id)};
 /** @type {BodyInit|null} */
 let body=null;
 /** @type {{id:string,size:number,type:string}|null} */
 let stored=null;
 if(path.endsWith('/files')||path==='/api/agent/suggestion/image') {
  // A file the Agent hands with its comment is stored as a page's file is (#1375), and passed on as its id alone.
  const declared=Number(request.headers.get('content-length'));
  if(declared>largestFile) return said(413,'fileTooLarge');
  const kept=await storeUpload(at.company_id,request.body,request.headers.get('content-type'));
  if(kept&&'tooLarge' in kept) return said(413,'fileTooLarge');
  if(!kept) return said(503,'unavailable');
  stored=kept;
  Object.assign(headers,{[fileHeaders.stored]:kept.id,[fileHeaders.size]:String(kept.size),[fileHeaders.type]:kept.type,
   [uploadHeader]:request.headers.get(uploadHeader)??''});
 } else if(request.method==='POST') {
  // Read only up to the largest comment (#778): a longer body is refused before it is held whole.
  const bytes=await cappedBody(request,largestComment);
  if(!bytes) return said(413,'commentTooLong');
  body=new TextDecoder().decode(bytes);
  headers['content-type']='application/json';
 }
 let answer;
 try { answer=await fetching(new URL(path,addon.origin),{method:request.method,headers,body,signal:AbortSignal.timeout(30000)}); }
 catch { return said(503,'unavailable'); }
 if(stored) await settleUpload(at.company_id,stored.id,answer.status).catch(()=>{});
 // An answer that names a file is that file, from the Company's folder (contract.mjs fileHeaders.send): the image an act's
 // card is made from (#1385), as the gate sends a person's.
 const sent=answer.headers.get(fileHeaders.send);
 if(sent&&answer.status===200) {
  await answer.body?.cancel();
  const file=await readFile(at.company_id,sent);
  if(!file) return said(404,'notFound');
  return new Response(file.body,{status:200,headers:{'Content-Type':answer.headers.get('content-type')??'application/octet-stream','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
 }
 return new Response(await answer.arrayBuffer(),{status:answer.status,headers:{'Content-Type':answer.headers.get('content-type')??'application/json; charset=utf-8','Cache-Control':'no-store'}});
}
