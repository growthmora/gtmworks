import { companyOf } from './agent-reports.mjs';
import { companyProfile } from './agent-toolsets.mjs';
import { engineOf, serviceDb } from './company-engine.mjs';
import { logActionFailure } from './diagnostics.mjs';
import { companyKeyOf, profileNamed } from './engine-caller.mjs';
import { companyEngine } from './engine/handle.mjs';
import { cappedBody } from './request-body.mjs';

// The one tool every Agent reads a figure with (#5940, gtmworks-plugin/figure_tool.py), asked by gtmworks's plugin with its Company's one
// key. gtmworks says which Agents are the Company's and what each is called, and asks the Company's own gateway, whose process holds the
// Apps (gtmworks-plugin/figure_routes.py). What an Administrator presses is not reached from here: this route names no such act and the
// plugin's answers none.
const acts=['read','propose','check','doubt','correct'];
const fields=['do','figure','days','name','sentence','unit','window','better','app','tool','question','path','leaves_out','value','words','day','version','why'];
const largest=32*1024;
const said=(/** @type {number} */ status,/** @type {object} */ body)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});

/** An answer with each Agent by its name, as the tool's Agent knows them, and without the ids of people's presses.
 * @param {any} value @param {Map<string,string>} names @returns {any} */
function named(value,names) {
 if(Array.isArray(value)) return value.map(one=>named(one,names));
 if(!value||typeof value!=='object') return value;
 return Object.fromEntries(Object.entries(value).filter(([key])=>key!=='press').map(([key,one])=>
  key==='question'?[key,one]:['by','looks_after','reader'].includes(key)&&typeof one==='string'?[key,names.get(one)??null]:[key,named(one,names)]));
}

/** One call of the tool's. @param {Request} request @param {{db?:any,engine?:(company:string)=>Promise<any>,ask?:(company:string,asked:any)=>Promise<any>}} [given] */
export async function agentFiguresAnswer(request,{db=serviceDb(),engine=company=>engineOf(company),ask=askMain}={}) {
 if(!companyKeyOf(request.headers)) return said(401,{error:'noKey'});
 if(!db) return said(503,{error:'unavailable'});
 try {
  const company=await companyOf(db,request.headers,engine), by=profileNamed(request.headers);
  if(!company||!by) return said(403,{error:'notAnAgent'});
  const bytes=await cappedBody(request,largest); if(!bytes) return said(413,{error:'question'});
  let body; try { body=JSON.parse(new TextDecoder().decode(bytes)); } catch { body=null; }
  if(!body||typeof body!=='object') return said(400,{error:'question'});
  if(!acts.includes(body.do)) return said(403,{error:'person_only'});
  const {data,error}=await db.rpc('figure_agents',{c:company}); if(error) throw error;
  const names=new Map(data.filter((/** @type {any} */ row)=>row.name).map((/** @type {any} */ row)=>[row.profile,row.name])), profiles=data.map((/** @type {any} */ row)=>row.profile);
  if(!profiles.includes(by)) return said(403,{error:'notAnAgent'});
  const sent=Object.fromEntries(fields.filter(field=>body[field]!==undefined).map(field=>[field,body[field]]));
  if(body.looks_after!==undefined) {
   // By its name, which two Agents may share: then neither is meant.
   const wanted=String(body.looks_after).trim().toLowerCase(), meant=[...names].filter(([,name])=>name.trim().toLowerCase()===wanted);
   if(meant.length!==1) return said(400,{error:'agent'});
   sent.looks_after=meant[0][0];
  }
  const answer=await ask(company,{profiles,by,ask:sent});
  return answer?said(200,named(answer,names)):said(503,{error:'unavailable'});
 } catch(error) { logActionFailure('agent figures',error); return said(503,{error:'unavailable'}); }
}
/** @param {string} company @param {any} asked */
const askMain=async(company,asked)=>(await companyEngine(company))?.on(companyProfile(company))?.figures.agent(asked)??null;
