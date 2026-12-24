import { createHash } from 'node:crypto';
import { hex } from './words.mjs';

// Part of the fake Engine's chat socket (tests/fake-hermes-socket.mjs, #1462), a file per concern since #1753: a
// session from another app, as hermes_cli/foreign_sessions.py reads and imports it (#1498, the probe's section 14).

// The logs of another app the Engine finds on its own disk (hermes_cli/foreign_sessions.py _SOURCES), under the
// dashboard's home, and the largest it reads (foreign_sessions_browser.py MAX_LOG_BYTES).
const foreignLabels={claude:'Claude Code',codex:'Codex CLI'};
const foreignPlaces={claude:/^\/opt\/data\/\.claude\/projects\/[^/]+\/[^/]+\.jsonl$/,codex:/^\/opt\/data\/imported\/codex\/sessions\/.+\/rollout-[^/]*\.jsonl$/};
const foreignLimit=32*1024*1024;
// A log's turns as the Engine reads them (foreign_sessions.py parse_claude_session, parse_codex_session): the person's
// words and the assistant's, a tool call as "[ran tool: <name>]", the rest left out, turns of one role in a row joined.
function foreignTurns(raw) {
 const turns=[];
 for(const [role,text] of raw) {
  const said=String(text).trim(); if(!said) continue;
  if(turns.at(-1)?.role===role) turns.at(-1).content+=`\n\n${said}`; else turns.push({role,content:said});
 }
 if(turns[0]?.role==='assistant') turns.unshift({role:'user',content:'(imported conversation begins with an assistant reply)'});
 return turns;
}
const blockText=block=>typeof block==='string'?block:!block||typeof block!=='object'?''
 :['text','input_text','output_text'].includes(block.type)?(typeof block.text==='string'?block.text:'')
 :block.type==='tool_use'?`[ran tool: ${block.name||'tool'}]`:block.type==='image'?'[image]':'';
const flatten=content=>typeof content==='string'?content:Array.isArray(content)?content.map(block=>blockText(block).trim()).filter(Boolean).join('\n\n'):'';
function parseForeignText(source,text) {
 const objects=String(text).split('\n').flatMap(line=>{ try { const one=JSON.parse(line); return one&&typeof one==='object'&&!Array.isArray(one)?[one]:[]; } catch { return []; } });
 const raw=[]; let id=null, cwd=null, summary=null;
 const turnOf=message=>{ const role=message?.role; if(role!=='user'&&role!=='assistant') return; const said=flatten(message.content); if(said&&!(role==='user'&&said.trimStart().startsWith('<'))) raw.push([role,said]); };
 for(const one of objects) {
  if(source==='claude') {
   if(one.type==='summary'&&typeof one.summary==='string') summary=one.summary.trim();
   else if((one.type==='user'||one.type==='assistant')&&!one.isSidechain&&!one.isMeta) { id??=typeof one.sessionId==='string'?one.sessionId:null; cwd??=typeof one.cwd==='string'?one.cwd:null; turnOf(one.message); }
  } else if(one.payload&&typeof one.payload==='object') {
   if(one.type==='session_meta') { cwd=typeof one.payload.cwd==='string'?one.payload.cwd:cwd; id=one.payload.session_id??one.payload.id??id; }
   else if(one.type==='response_item'&&one.payload.type==='message') turnOf(one.payload);
   else if(one.type==='response_item'&&['custom_tool_call','function_call','local_shell_call'].includes(one.payload.type)) raw.push(['assistant',`[ran tool: ${one.payload.name||one.payload.tool||'tool'}]`]);
  }
 }
 const turns=foreignTurns(raw);
 return {turns,id,cwd,title:summary??turns.find(turn=>turn.role==='user')?.content.split('\n')[0].slice(0,120)??null};
}

/**
 * The logs of another app on the Engine's disk, each by its handle, and one log read as the Engine reads it.
 * @param {any} ctx the fake chat socket's parts, which tests/fake-hermes-socket.mjs puts together
 */
export function foreignOf(ctx) {
 const {settings}=ctx;
 // The logs of another app under the dashboard's home, each by its handle.
 const foreignLogs=()=>[...settings.fileBytes].flatMap(([path,file])=>Object.entries(foreignPlaces).filter(([,place])=>place.test(path)).map(([source])=>{
  const bytes=typeof file.body==='string'?Buffer.from(file.body):Buffer.from(file.body);
  return {source,path,bytes,handle:createHash('sha256').update(`${source}:${path}`).digest('hex')};
 }));
 const parseForeign=log=>parseForeignText(log.source,log.bytes.toString('utf8'));
 return {foreignLogs,parseForeign};
}

/**
 * A session from another app (#1498): the Claude Code and Codex logs on the Engine's own disk, listed, previewed and imported.
 * @param {any} ctx the fake chat socket's parts, which tests/fake-hermes-socket.mjs puts together
 * @returns {[string[],(call:any)=>any][]} each method this part answers, by its names
 */
export function foreignCalls(ctx) {
 const {settings,engine,state,at,broadcast,foreignLogs,parseForeign}=ctx;
 return [
  // A session from another app (#1498, the probe's section 14): the Claude Code and Codex logs on the Engine's own disk,
  // under the dashboard's home (/opt/data), listed by a handle, sha256("<source>:<path>"), and imported by it into a
  // profile as a stored session the socket continues and a Run refuses (14.9). One foreign session is imported once per
  // profile (14.10, 14.11).
  [['session.foreign.list'],({ok})=>{
   const rows=foreignLogs().map(log=>{ const parsed=parseForeign(log); return parsed.turns.length?{id:log.handle,source:log.source,label:foreignLabels[log.source],
    title:parsed.title??foreignLabels[log.source],cwd:parsed.cwd,mtime:at(),turn_count:parsed.turns.length,excerpt:parsed.turns[0].content.slice(0,200)}:null; });
   return ok({sessions:rows.filter(Boolean),next_offset:null,host:'fake-engine',unreadable:rows.filter(row=>!row).length}),true;
  }],
  [['session.foreign.preview','session.foreign.import'],({method,params,ok,fail})=>{
   const log=foreignLogs().find(one=>one.handle===params.id);
   if(typeof params.id!=='string'||params.id.length!==64) return fail(-32602,'Unknown session. Refresh the list and try again'),true;
   if(!log) return fail(-32602,'Session no longer available. Refresh the list and try again'),true;
   if(log.bytes.length>foreignLimit) return fail(-32602,'This log exceeds the 32 MB preview and import limit'),true;
   const parsed=parseForeign(log);
   if(!parsed.turns.length) return fail(-32602,'This session has no readable conversation messages'),true;
   const profile=typeof params.profile==='string'&&params.profile?params.profile:'default';
   const tool=log.source==='claude'?'claude-code':'codex-cli';
   const sameAs=(origin)=>origin.tool===tool&&(parsed.id?origin.foreign===parsed.id:origin.path===log.path);
   const existing=[...settings.sessions].find(([,row])=>row.profile===profile&&row.importedFrom&&sameAs(row.importedFrom))?.[0]??null;
   if(method==='session.foreign.preview') return ok({messages:parsed.turns.slice(-40),total:parsed.turns.length,truncated:parsed.turns.length>40,already_imported:existing,cwd:parsed.cwd}),true;
   if(existing) return ok({session_id:existing,already_imported:true}),true;
   const now=new Date(); const pad=n=>String(n).padStart(2,'0');
   const stored=`${now.getUTCFullYear()}${pad(now.getUTCMonth()+1)}${pad(now.getUTCDate())}_${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}_${hex(12)}`;
   settings.sessions.set(stored,{profile,messages:[],started_at:at(),source:tool,model:engine.modelOf(profile),importedFrom:{tool,path:log.path,foreign:parsed.id}});
   for(const turn of parsed.turns) { const rowId=++state.rows; settings.sessions.get(stored).messages.push({role:turn.role,content:turn.content,id:rowId,row_id:rowId,timestamp:at()}); }
   if(parsed.title) settings.sessionTitles?.set(`${profile}:${stored}`,parsed.title);
   state.made.add(stored);
   // A test sets foreignAnswerLost to have the next import done but its answer come back without its session.
   if(settings.foreignAnswerLost) { settings.foreignAnswerLost=false; return ok({}),true; }
   ok({session_id:stored,already_imported:false});
   broadcast('sessions.changed',{reason:'created',session_id:stored});
   return true;
  }],
 ];
}
