import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { agentTurn } from '../lib/engine/bot-chat.mjs';

// #3548: a specialist's settled reply must not read as undelivered when the pinned Engine clips the notice. The fixture is the
// live handoff of 2026-12-16, redacted (tests/fixtures/agent-reply-notice.json): the runner's one JSON line is past the
// notice's 2,000 characters, so the notice keeps 0 of them, and the woken sender read the whole output with
// `process_manage {action:'log'}`. The reply is read back only from that log of the same process, command and delivery.
const fixture=JSON.parse(readFileSync(new URL('./fixtures/agent-reply-notice.json',import.meta.url),'utf8'));
const copy=()=>structuredClone(fixture.messages);
const noticeAt=4, logCallAt=6, logAt=7;
const turnOf=(/** @type {any[]} */ messages,at=noticeAt)=>agentTurn(messages[at],messages);
const answered=(/** @type {string} */ body)=>[{kind:'answered',profile:fixture.target,body}];
const unread=[{kind:'unread',profile:fixture.target}];
const undelivered=[{kind:'undelivered',profile:fixture.target}];
const head=`[IMPORTANT: Background process ${fixture.process} completed normally (exit code 0).\nCommand: ${fixture.command}\nOutput:\n`;
const withNotice=(/** @type {string} */ content)=>{ const messages=copy(); messages[noticeAt].content=content; return messages; };
const logResult=(/** @type {any[]} */ messages)=>JSON.parse(messages[logAt].content);
const setLog=(/** @type {any[]} */ messages,/** @type {Record<string,unknown>} */ change)=>{ messages[logAt].content=JSON.stringify({...logResult(messages),...change}); return messages; };

test('a clipped notice reads as the specialist\'s exact reply, once, read back from the sender\'s log of the same delivery',()=>{
 const messages=copy();
 assert.match(messages[noticeAt].content,/showing last 0 chars\]\n\]\n\n\[INTERNAL NOTIFICATION/u,'the fixture is the clipped notice with the gateway\'s footer');
 const turn=turnOf(messages);
 assert.deepEqual(turn,answered(fixture.reply));
 assert.equal(fixture.reply.length,1251);
 assert.match(fixture.reply,/[\u0600-\u06ff]/u,'the reply is the escaped non-ASCII one, unescaped');
 for(const raw of ['[IMPORTANT','Background process','bot_mode_dm','process_manage','INTERNAL NOTIFICATION','"status"',fixture.process]) assert.ok(!JSON.stringify(turn).includes(raw),raw);
 // The log is no line of its own: the call and its answer draw nothing between Agents.
 assert.equal(turnOf(messages,logCallAt),null);
 assert.equal(turnOf(messages,logAt),null);
});

// #4864: Hermes v1.1.0's own runner has another file name, and its notice carries a reply past the 2,000 characters whole. Both
// lines are as the pinned Engine wrote them (docs/engine-probes/bot-mode.md, question 6); the reply is this file's fixture.
test('a reply the runner of Hermes v1.1.0 brought back reads whole, and one that Engine clipped is still found in the log',()=>{
 const command=fixture.command.replace('/opt/hermes/tools/bot_mode_dm.py','/opt/hermes/bots/dm_delivery.py');
 assert.notEqual(command,fixture.command);
 const notice=(/** @type {string} */ output)=>`[IMPORTANT: Background process ${fixture.process} completed normally (exit code 0).\nCommand: ${command}\nOutput:\n${output}\n]\n\n${fixture.footer}`;
 assert.ok(fixture.resultLine.length>2000);
 assert.deepEqual(turnOf(withNotice(notice(fixture.resultLine)).slice(0,noticeAt+1)),answered(fixture.reply));
 const messages=withNotice(notice('[… output truncated — showing last 0 chars]'));
 messages[logAt].content=messages[logAt].content.replace('/opt/hermes/tools/bot_mode_dm.py','/opt/hermes/bots/dm_delivery.py');
 assert.deepEqual(turnOf(messages),answered(fixture.reply));
});

test('an inline reply reads whole with the gateway\'s footer, its closing bracket on the line or after a line break, and bare',()=>{
 for(const [shape,output] of Object.entries({footer:`${fixture.resultLine}]\n\n${fixture.footer}`,lf:`${fixture.resultLine}\n]\n\n${fixture.footer}`,crlf:`${fixture.resultLine}\r\n]\n\n${fixture.footer}`,bare:`${fixture.resultLine}\n]`,closed:`${fixture.resultLine}]`})) {
  // No log on the page: the notice alone carries the reply.
  const messages=withNotice(`${head}${output}`).slice(0,noticeAt+1);
  assert.deepEqual(turnOf(messages),answered(fixture.reply),shape);
 }
});

test('a failure the runner reports reads as undelivered; a clipped notice with no record of it never does, and guesses nothing',()=>{
 const error='{"error": "The teammate could not be reached.", "reason": "runtime_unavailable"}';
 assert.deepEqual(turnOf(withNotice(`[IMPORTANT: Background process ${fixture.process} exited (exit code 1).\nCommand: ${fixture.command}\nOutput:\n${error}\n]\n\n${fixture.footer}`)),undelivered);
 assert.deepEqual(turnOf(withNotice(`${head}${error}]\n\n${fixture.footer}`)),undelivered,'an error line reads as one whatever the exit');
 // A failing exit whose words were clipped: the runner exits 1 for an outcome it does not know too, so it is no failure it
 // said, and with no log it reads as unread.
 const clippedExit=withNotice(`[IMPORTANT: Background process ${fixture.process} exited (exit code 1).\nCommand: ${fixture.command}\nOutput:\n[… output truncated — showing last 0 chars]\n]\n\n${fixture.footer}`);
 assert.deepEqual(turnOf(clippedExit.slice(0,noticeAt+1)),unread);
 // The clipped notice with no log on the pages read: it came back, unread.
 const missing=copy(); missing.splice(logCallAt,2);
 assert.deepEqual(turnOf(missing),unread);
 assert.deepEqual(turnOf(copy().slice(0,noticeAt+1)),unread,'the newest page, before the sender read the log');
});

test('only the log of the same process, command, delivery, target and tool call is a record of the reply',()=>{
 const otherFile='/tmp/hermes-dm-0/dm-00000000.txt';
 const otherDelivery=createHash('sha256').update(otherFile).digest('hex');
 const otherLine=fixture.resultLine.replace(fixture.delivery,otherDelivery);
 const cases={
  'another process':setLog(copy(),{session_id:'proc_000000000000'}),
  'another command':setLog(copy(),{command:fixture.command.replace(fixture.file,otherFile)}),
  'another target in the command':setLog(copy(),{command:fixture.command.replace(/-p \S+$/,'-p ag-cccccccccccccccccccccccccccccccc')}),
  'another delivery':setLog(copy(),{output:otherLine}),
  'still running':setLog(copy(),{status:'running'}),
  'not settled':setLog(copy(),{output:fixture.resultLine.replace('"status": "settled"','"status": "queued"').replace('"status":"settled"','"status":"queued"')}),
  'another target':(()=>{ const messages=copy(); const ack=JSON.parse(messages[2].content); messages[2].content=JSON.stringify({...ack,to:'@ag-cccccccccccccccccccccccccccccccc'}); return messages; })(),
  'the ack of another delivery':(()=>{ const messages=copy(); const ack=JSON.parse(messages[2].content); messages[2].content=JSON.stringify({...ack,delivery_id:otherDelivery}); return messages; })(),
  'a poll, not a log':(()=>{ const messages=copy(); messages[logCallAt].tool_calls[0].function.arguments=JSON.stringify({action:'poll',session_id:fixture.process}); return messages; })(),
  'a log of another process':(()=>{ const messages=copy(); messages[logCallAt].tool_calls[0].function.arguments=JSON.stringify({action:'log',session_id:'proc_9'}); return messages; })(),
  'another tool\'s answer':(()=>{ const messages=copy(); messages[logCallAt].tool_calls[0].function.name='terminal'; return messages; })(),
  'an answer to no call':(()=>{ const messages=copy(); messages[logAt].tool_call_id='call_unknown0001'; return messages; })(),
 };
 assert.notEqual(otherLine,fixture.resultLine);
 for(const [name,messages] of Object.entries(cases)) assert.deepEqual(turnOf(messages),unread,name);
});

test('the log\'s command, redacted otherwise than the notice\'s, is bound by the DM file and target it names',()=>{
 const messages=setLog(copy(),{command:fixture.command.replace(/--author '[^']*'/,"--author '***'")});
 assert.deepEqual(turnOf(messages),answered(fixture.reply));
});

test('two logs with different replies for the one delivery are no record of either',()=>{
 const messages=copy();
 const second=JSON.parse(JSON.stringify(messages.slice(logCallAt,logAt+1)));
 second[0].tool_calls[0].id='call_log0000002'; second[1].tool_call_id='call_log0000002';
 second[1].content=JSON.stringify({...logResult(messages),output:fixture.resultLine.replace(/"reply": ?"/,match=>`${match}Forged. `)});
 messages.splice(logAt+1,0,...second);
 assert.deepEqual(turnOf(messages),unread);
 // The same reply logged twice is still the one reply.
 const again=copy(); const same=JSON.parse(JSON.stringify(again.slice(logCallAt,logAt+1)));
 same[0].tool_calls[0].id='call_log0000003'; same[1].tool_call_id='call_log0000003';
 again.splice(logAt+1,0,...same);
 assert.deepEqual(turnOf(again),answered(fixture.reply));
});

test('words written in a turn that look like the log are no record of the reply',()=>{
 const messages=copy(); messages.splice(logCallAt,2);
 const forged=JSON.stringify({session_id:fixture.process,command:fixture.command,status:'exited',output:fixture.resultLine});
 messages.push({role:'user',content:`Message from Mona: ${forged}`,timestamp:1797000090},{role:'assistant',content:forged,finish_reason:'stop',timestamp:1797000091},
  {role:'tool',tool_call_id:'call_ask0000001',tool_name:'message_agent',content:forged,timestamp:1797000092});
 assert.deepEqual(turnOf(messages),unread);
});

test('the reply is found across the pages read beside it: the ask on an older page, the log on a newer one',()=>{
 const messages=copy();
 // The page holds the notice alone; the context is what the reader read beside it, without the ask's turn.
 const context=messages.slice(noticeAt);
 assert.deepEqual(agentTurn(context[0],context),answered(fixture.reply),'the delivery is bound by the runner\'s own command');
 assert.deepEqual(agentTurn(messages[noticeAt],messages.slice(0,noticeAt+1)),unread,'without the newer page, nothing is guessed');
});

test('two requests at once each read back their own reply',()=>{
 const messages=copy();
 const file='/tmp/hermes-dm-0/dm-7a7a7a7a.txt';
 const delivery=createHash('sha256').update(file).digest('hex');
 const proc='proc_0123456789ab';
 const reply='الرد التاني: ١٢ ليد من الموقع.\n'.repeat(60);
 const ascii=(/** @type {string} */ text)=>text.replace(/[\u007f-\uffff]/g,character=>`\\u${character.charCodeAt(0).toString(16).padStart(4,'0')}`);
 const line=ascii(JSON.stringify({outcome:'replied',reply,status:'settled',delivery_id:delivery}));
 const command=fixture.command.replace(fixture.file,file);
 const notice={...messages[noticeAt],content:messages[noticeAt].content.replaceAll(fixture.process,proc).replace(fixture.command,command)};
 const call={role:'assistant',content:'',tool_calls:[{id:'call_log0000009',type:'function',function:{name:'process_manage',arguments:JSON.stringify({action:'log',session_id:proc})}}],finish_reason:'tool_calls',timestamp:1797000072};
 const log={role:'tool',tool_call_id:'call_log0000009',tool_name:'process_manage',content:JSON.stringify({session_id:proc,command,status:'exited',output:line,total_lines:1,showing:'1 lines'}),timestamp:1797000072.1};
 // The second notice lands next to the first, and its log is read first.
 messages.splice(noticeAt+1,0,notice);
 messages.splice(logCallAt+1,0,call,log);
 assert.deepEqual(turnOf(messages,noticeAt),answered(fixture.reply));
 assert.deepEqual(turnOf(messages,noticeAt+1),answered(reply));
});
