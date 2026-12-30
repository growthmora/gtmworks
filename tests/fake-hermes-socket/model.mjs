
// Part of the fake Engine's chat socket (tests/fake-hermes-socket.mjs, #1462), a file per concern since #1753: the fake
// model's reading of a turn's text, and how the Engine draws a tool's call: its labels, its preview, a file tool's
// diff.

// A file tool's diff as the Engine renders it on tool.complete and keeps it on the tool's row (line 16.6): coloured, its
// first line "┊ review diff", then the file named a/<path> → b/<path>, then the hunk. A new file's hunk is @@ -0,0.
const paint=(colour,text)=>`\u001b[${colour}m${text}\u001b[0m`;
// A coloured drawing of the diff, its lines cut at 80 as the Engine cuts them (agent/display.py
// _summarize_rendered_diff_sections).
export function inlineDiff(path,before,after) {
 const [,,...lines]=unifiedDiff(path,before,after).replace(/\n$/,'').split('\n');
 const drawn=[paint('38;2;218;165;32',`a/${path} → b/${path}`),...lines.map(line=>paint(line.startsWith('@@')?'38;2;139;134;130':line.startsWith('-')?'38;2;255;255;255;48;2;119;20;20':line.startsWith('+')?'38;2;255;255;255;48;2;19;87;20':'38;2;184;134;11',line))];
 return ['  ┊ review diff',...drawn.slice(0,80),...(drawn.length>80?[paint('38;2;139;134;130',`… omitted ${drawn.length-80} diff line(s) across 1 additional file(s)/section(s)`)]:[])].join('\n');
}
// `patch`'s own answer (tools/builtin/files/operations.py _unified_diff): Python's difflib, whole, three lines around the
// change, here as one hunk: the lines both share at the start and end as context, those between removed and added.
export function unifiedDiff(path,before,after) {
 const lines=text=>text===''?[]:text.replace(/\n$/,'').split('\n');
 const old=before===null?[]:lines(before); const now=lines(after);
 let head=0; while(head<old.length&&head<now.length&&old[head]===now[head]) head++;
 let tail=0; while(tail<old.length-head&&tail<now.length-head&&old[old.length-1-tail]===now[now.length-1-tail]) tail++;
 const from=Math.max(0,head-3); const past=Math.max(0,tail-3);
 const oldPart=old.slice(from,old.length-past); const nowPart=now.slice(from,now.length-past);
 return [`--- a/${path}`,`+++ b/${path}`,`@@ -${oldPart.length?from+1:0},${oldPart.length} +${from+1},${nowPart.length} @@`,
  ...old.slice(from,head).map(line=>` ${line}`),...old.slice(head,old.length-tail).map(line=>`-${line}`),...now.slice(head,now.length-tail).map(line=>`+${line}`),
  ...old.slice(old.length-tail,old.length-past).map(line=>` ${line}`),''].join('\n');
}
// What a tool's call is shown as while it runs (subagent.tool's tool_preview, line 16.3): the first line of its first
// argument with words.
export const previewOf=args=>{ const first=Object.values(args??{}).find(value=>typeof value==='string'); return typeof first==='string'?first.split('\n')[0].slice(0,80):''; };

// Hermes's labels of a call (#1329; v0.23.0 tools/tool_labels.py labels_for_call, ToolLabel.as_payload), sent as `labels`
// on its Step events: a built-in tool called directly has none; a tool a test gives a `label` (a connected app's) its
// label; the bridge's tool_call one for each call it carries, in order, a built-in tool's its name in words as Hermes's
// app_title words a tool with no verb.
export const titled=name=>name.split(/[-_\s]+/).filter(Boolean).map(word=>word[0].toUpperCase()+word.slice(1)).join(' ');
const labelPayload=({kind='tool',app,action='',name,preview=''})=>({kind,app,action,emoji:'⚡',text:action?`${app} · ${action}`:app,name,preview});
export function labelsOf(tools,name,args) {
 if(name==='tool_search') { const queries=typeof args?.queries==='string'?[args.queries]:args?.queries; return [labelPayload({app:'Searching tools',action:Array.isArray(queries)?String(queries.find(query=>String(query??'').trim())??''):'',name})]; }
 if(name==='tool_describe') { const names=typeof args?.names==='string'?[args.names]:args?.names; const count=Array.isArray(names)?names.length:0; return [labelPayload({app:'Reading tool details',action:`${count} tool${count===1?'':'s'}`,name})]; }
 if(name!=='tool_call') { const label=labelOf(tools,name,args); return label?[label]:[]; }
 return (Array.isArray(args?.calls)?args.calls:[args]).map(entry=>{
  const inner=typeof entry?.name==='string'?entry.name:'';
  return labelOf(tools,inner,entry?.arguments)??labelPayload({app:titled(inner)||'Unnamed call',name:inner,preview:typeof entry?.arguments?.preview==='string'?entry.arguments.preview:''});
 });
}
// A connected app's call (connectors__<app>__<action>) is labelled by its name; a tool a test gives a `label` by it.
function labelOf(tools,name,args) {
 const given=tools.get(name)?.label?.(args); if(given) return labelPayload({...given,name});
 const connector=/^connectors__([a-z0-9-]+)__(\w+)$/.exec(name);
 return connector?labelPayload({kind:'connector',app:titled(connector[1]),action:connector[2].replaceAll('_',' '),name,preview:typeof args?.preview==='string'?args.preview:''}):null;
}
// The fake model's reading of a turn's text (engine-stack/fake-model.mjs). With no REPLY line it answers `fallback`: the
// fake Engine's own reply to a message, the one its Runs give (`settings.reply`, "Reply to: <message>"), since every
// private Conversation's message is a Turn (#1511).
export function planOf(text,fallback='fake reply') {
 const lines=String(text).split('\n');
 const calls=[]; let said=[]; let thought=[];
 for(const line of lines) {
  // A `SAY` line is words the model writes in the same assistant message as the call after it (#1637): streamed as
  // message.delta and kept on that call's row as its content.
  if(line.startsWith('SAY ')) { said.push(line.slice(4)); continue; }
  // A `THINK` line after a `CALL` is the reasoning of the model call that follows that call's answer (#5523).
  if(calls.length&&line.startsWith('THINK ')) { thought.push(`${line.slice(6)}\n`); continue; }
  if(!line.startsWith('CALL ')) continue;
  const rest=line.slice(5); const space=rest.indexOf(' ');
  const name=space<0?rest:rest.slice(0,space);
  let args={}; try { args=space<0?{}:JSON.parse(rest.slice(space+1)); } catch { args={}; }
  // Hermes's tool_call runs the tool it names (the probe calls its guarded tool through it); one that carries `calls[]`
  // stays the bridge's own call, whose Step events and session row name tool_call (#1329).
  const call=name==='tool_call'&&!Array.isArray(args?.calls)&&typeof args?.name==='string'?{name:args.name,args:args.arguments??{}}:{name,args};
  calls.push({...call,...(said.length?{said:said.join('\n')}:{}),...(thought.length?{think:thought}:{})}); said=[]; thought=[];
 }
 const delay=lines.findIndex(line=>line.startsWith('DELAY '));
 const first=lines.findIndex(line=>line.startsWith('CALL ')); const opening=first<0?lines:lines.slice(0,first);
 const thinkOf=(from,to)=>opening.slice(from,to).filter(line=>line.startsWith('THINK ')).map(line=>`${line.slice(6)}\n`);
 const think=delay<0?[thinkOf(0),[]]:[thinkOf(0,delay),thinkOf(delay)];
 // The reasoning after the last call is the reply's own.
 const closing=thought;
 return {held:delay>=0,holdAfter:lines.includes('HOLD'),holdWritten:lines.includes('HOLD WRITTEN'),partial:lines.find(line=>line.startsWith('PARTIAL '))?.slice(8)??'',calls,reply:lines.find(line=>line.startsWith('REPLY '))?.slice(6)||fallback,think,closing,kept:!lines.includes('UNKEPT'),
  limit:Number(lines.find(line=>line.startsWith('LIMIT '))?.slice(6))||0,waits:lines.filter(line=>line.startsWith('WAIT ')).map(line=>line.slice(5)),quiet:lines.includes('QUIET'),fail:failOf(lines.find(line=>line.startsWith('ERROR ')))};
}
// An `ERROR <code> <words>` line (#1511): the model call fails in a way the Engine does not retry, and the Turn ends on
// those words with that code on its error surface, as a provider's refusal of a key, its credit or its model ends one.
function failOf(line) {
 const [code,...words]=String(line??'').slice(6).trim().split(' ');
 return line&&code?{code,error:words.join(' ')||code}:null;
}
