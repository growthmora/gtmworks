import { companyOf } from './agent-reports.mjs';
import { engineOf, serviceDb } from './company-engine.mjs';
import { companyKeyOf, profileNamed } from './engine-caller.mjs';
import { cappedBody } from './request-body.mjs';

// What an Agent may recall of past sessions in one chat (ADR 0072): asked by gtmworks's plugin before it reads the Engine's
// store for an Agent's recall tool (gtmworks-plugin/recall.py), since whose Conversation a session is only gtmworks knows. The
// plugin names the chat's session and the ones it goes on from, and whose sessions are read; the database answers which
// may be (public.agent_recall). Only ids go back, never a title, a name or a word of a Conversation.

const sessionId=/^[\w.:-]{1,200}$/, profileName=/^[A-Za-z0-9][\w-]{0,99}$/;
// A chat's session and its earlier parts, as many as the plugin walks (recall.py LONGEST_CHAIN).
const mostSessions=200, largestAsk=64*1024;
const said=(/** @type {number} */ status,/** @type {object} */ body)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});

/**
 * One ask of the plugin's, `{sessions,target}`: `{recall:{own,others}}`, or `{recall:null}` for an Agent the chat's person does
 * not see. @param {Request} request @param {{db?:any,engine?:(company:string)=>Promise<any>}} [asked]
 */
export async function agentRecallAnswer(request,{db=serviceDb(),engine=company=>engineOf(company)}={}) {
 if(!companyKeyOf(request.headers)) return said(401,{error:'noKey'});
 if(!db) return said(503,{error:'unavailable'});
 try {
  const company=await companyOf(db,request.headers,engine);
  if(!company) return said(403,{error:'notAnAgent'});
  const bytes=await cappedBody(request,largestAsk);
  if(!bytes) return said(413,{error:'tooLarge'});
  let body; try { body=JSON.parse(new TextDecoder().decode(bytes)); } catch { return said(400,{error:'invalid'}); }
  const {sessions,target}=body&&typeof body==='object'?body:/** @type {any} */({});
  if(!Array.isArray(sessions)||sessions.length>mostSessions||!sessions.every(one=>typeof one==='string'&&sessionId.test(one))||typeof target!=='string'||!profileName.test(target)) return said(400,{error:'invalid'});
  const {data,error}=await db.rpc('agent_recall',{c:company,asking:profileNamed(request.headers),sessions,target});
  if(error) return said(503,{error:'unavailable'});
  return said(200,{recall:data??null});
 } catch { return said(503,{error:'unavailable'}); }
}
