import { isMainAgentProfile } from './agent-toolsets.mjs';
import { appUrl } from './app-origin.mjs';
import { engineOf, serviceDb } from './company-engine.mjs';
import { companyKeyOf, profileNamed, sameKey } from './engine-caller.mjs';
import { repository } from './repository.mjs';
import { cappedBody } from './request-body.mjs';
import { secretIn } from './secret-text.mjs';
import { installedVersion } from './updates.mjs';

// What an Agent writes on gtmworks's own public repository (Omar, 2026-12-23; #4561, ADR 0083): a person says something in
// gtmworks is broken, and the Agent reports it with the person's own GitHub sign-in. The plugin's `pre_tool_call` hook asks here
// before such a call leaves (gtmworks-plugin/reports.py), since who the Members are and what the Company is called are
// gtmworks's to know, read now and kept nowhere. The answer names each kind of private thing the text holds, so the Agent
// writes it again without it: of what looks like a key, only its first letters.
//
// What it cannot see: a nickname, a customer's name, a name written another way, a picture, and what a tool other than an
// issue's writes.

// Arabic as it is compared: no marks or tatweel, one shape for each letter written several ways.
/** @type {[RegExp,number][]} the letters written several ways, and the code of the one they are compared as (alef, yeh, heh) */
const oneShape=[[/[أإآٱ]/g,0x627],[/ى/g,0x64a],[/ة/g,0x647]];
/** @param {string} text */
const plain=text=>oneShape.reduce((said,[ways,one])=>said.replace(ways,String.fromCodePoint(one)),text.normalize('NFKC').replace(/[\u064b-\u0652\u0670\u0640]/g,'')).replace(/[٠-٩]/g,digit=>String(digit.charCodeAt(0)-0x660));
/** @param {string} text */
const escaped=text=>text.replace(/[.*+?^${}()|[\]\\]/g,'\\$&').replace(/\s+/g,'\\s+');
const arabic=/[\u0600-\u06ff]/, joined=/[وفبلك]{0,2}(?:ال)?/.source;
/** Whether the text holds these words as words: an Arabic one also after a letter joined to it ("and Nour").
 * @param {string} text @param {string} words @param {string} flags */
const holds=(text,words,flags)=>new RegExp(`(?<![\\p{L}\\p{N}])${arabic.test(words)?joined:''}${escaped(words)}(?![\\p{L}\\p{N}])`,`u${flags}`).test(text);
// A package at its version (`next@15.1.0`) and Git's own `git@` are no address of a person's.
const email=/(?<![\p{L}\p{N}._%+-])(?!git@)[\p{L}\p{N}._%+-]+@(?:[\p{L}\p{N}-]+\.)+\p{L}{2,}(?![\p{L}\p{N}-])/u;
// A number that is dialled: written with + or 00, a local one from its first 0, or a wa.me link. A date, a count, a
// time and what is called an id are none of them.
const phone=/(?<![\p{L}\p{N}.:/-])(?:(?:\+|00)[1-9](?:[\s().-]?\d){7,14}|(?<!\bid[\s:=#"']{1,4})0[1-9](?:[\s-]?\d){7,10})(?![\p{L}\p{N}])|wa\.me\/\d{8,}/u;
const own=new RegExp(`(?:https?://)?(?:www\\.)?github\\.com/${escaped(repository)}|${escaped(repository)}`,'giu');
const asLink=(/** @type {string} */ text)=>text.replace(/\+/g,' ').replace(/(?:%[0-9a-f]{2})+/gi,run=>{ try { return decodeURIComponent(run); } catch { return run; } });

/**
 * What a text must not tell a public page, each as `{kind,words}`: `member`, `company`, `address`, `email`, `phone`, `secret`.
 * A link's own spelling (`%20`, `+`) hides nothing: the text is read as written and as a link reads.
 * @param {string[]} texts @param {{members:string[],company:{name:string,slug:string},host:string}} known
 * @returns {{kind:'member'|'company'|'address'|'email'|'phone'|'secret',words?:string}[]}
 */
export function privateIn(texts,{members,company,host}) {
 const written=texts.join('\n').replace(own,' '), text=plain(`${written}\n${asLink(written)}`);
 /** @type {ReturnType<typeof privateIn>} */
 const found=[];
 for(const name of members) {
  const full=plain(name).trim(); if([...full].length<2) continue;
  // A first or a last name alone names the person too: as it is written, so an ordinary word ("will", "mark") is not one.
  const part=holds(text,full,'i')?full:full.split(/\s+/).find(one=>[...one].length>2&&holds(text,one,''));
  if(part) found.push({kind:'member',words:part});
 }
 const called=plain(company.name).trim();
 if([...called].length>1&&!/^gtm ?works$/i.test(called)&&holds(text,called,'i')) found.push({kind:'company',words:called});
 if(host&&!/^(?:localhost|127\.0\.0\.1)(?::|$)/.test(host)&&text.toLowerCase().includes(host.replace(/:\d+$/,'').toLowerCase())||company.slug&&new RegExp(`/c/${escaped(company.slug)}(?![\\w-])`,'i').test(text)) found.push({kind:'address'});
 const mail=email.exec(text)?.[0]; if(mail) found.push({kind:'email',words:mail});
 const dialled=phone.exec(text)?.[0]; if(dialled) found.push({kind:'phone',words:dialled.trim()});
 const secret=secretIn(texts.join('\n')); if(secret) found.push({kind:'secret',words:`${secret.slice(0,12).trim()}…`});
 return found;
}

// The texts of one report, a million letters at most, as a body of UTF-8 holds them.
const largestReport=8*1024*1024;
const said=(/** @type {number} */ status,/** @type {object} */ body)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
/** The Company whose Agent asks: the profile the request names, with that Company's one Engine key. The main Agent's profile is
 * the Company's id (agent-toolsets.mjs companyProfile); any other is an Agent's row.
 * @param {any} db @param {Headers} headers @param {(company:string)=>Promise<{key?:string|null}|null>} engine */
export async function companyOf(db,headers,engine) {
 const key=companyKeyOf(headers), profile=profileNamed(headers);
 if(!key||!profile) return null;
 /** @type {string[]} */
 let companies;
 if(isMainAgentProfile(profile)) companies=[profile.slice(3).replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/,'$1-$2-$3-$4-$5')];
 else {
  const read=await db.from('hermes_agents').select('company_id').eq('profile',profile);
  if(read.error) throw read.error;
  companies=[...new Set(/** @type {string[]} */((read.data??[]).map((/** @type {any} */ row)=>row.company_id)))];
 }
 const keys=await Promise.all(companies.map(company=>engine(company).then(held=>held?.key,()=>null)));
 const matched=companies.filter((_,at)=>typeof keys[at]==='string'&&keys[at]&&sameKey(key,/** @type {string} */(keys[at])));
 return matched.length===1?matched[0]:null;
}

/**
 * The plugin's ask about one report: `{texts}`, answered with what is private in them and the version that runs here.
 * @param {Request} request @param {{db?:any,engine?:(company:string)=>Promise<any>,env?:Record<string,string|undefined>}} [asked]
 */
export async function agentReportAnswer(request,{db=serviceDb(),engine=company=>engineOf(company),env=process.env}={}) {
 if(!companyKeyOf(request.headers)) return said(401,{error:'noKey'});
 if(!db) return said(503,{error:'unavailable'});
 try {
  const id=await companyOf(db,request.headers,engine);
  if(!id) return said(403,{error:'notAnAgent'});
  const bytes=await cappedBody(request,largestReport);
  if(!bytes) return said(413,{error:'tooLarge'});
  let body; try { body=JSON.parse(new TextDecoder().decode(bytes)); } catch { body=null; }
  const texts=body?.texts;
  if(!Array.isArray(texts)||texts.length>1000||texts.some(text=>typeof text!=='string')||texts.reduce((sum,text)=>sum+text.length,0)>1000000) return said(400,{error:'invalid'});
  const [company,members]=await Promise.all([
   db.from('companies').select('name,slug').eq('id',id).single(),
   db.from('members').select('people(name)').eq('company_id',id).is('removed_at',null)]);
  if(company.error||members.error) return said(503,{error:'unavailable'});
  return said(200,{found:privateIn(texts,{company:company.data,host:new URL(appUrl('/',/** @type {any} */(env)).href).host,
   members:members.data.flatMap((/** @type {any} */ row)=>row.people?.name?[row.people.name]:[])}),version:installedVersion(env.GTMWORKS_VERSION)});
 } catch { return said(503,{error:'unavailable'}); }
}
