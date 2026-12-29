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

// #5509: `message_agent` to several Agents at once (Hermes v1.1.0, bots/dm_coordination.py). One runner delivers to them all, and
// their replies come back in one notice, its one JSON line holding an outcome for each.
const team=['a','b','c','d','e'].map(letter=>`ag-${letter.repeat(32)}`);
const arabic='الأرقام:\n\n- **٤٢** ليد من الموقع.\n- ١٧ من الإعلانات [مهم].';
const outcomes=[
 {to:`@${team[0]}`,delivery_id:'1'.repeat(64),reply:arabic,status:'settled'},
 {to:`@${team[1]}`,delivery_id:'2'.repeat(64),error:'NOT sent: the teammate could not be reached.',status:'failed'},
 {to:`@${team[2]}`,delivery_id:'3'.repeat(64),error:'No reply yet.',status:'pending'},
 {to:'@hermes',delivery_id:'4'.repeat(64),reply:'Two campaigns are live.',status:'settled'},
 {to:`@${team[4]}`,delivery_id:'5'.repeat(64),error:'The outcome is not known.',status:'ambiguous'}];
const fanOutLine=JSON.stringify({outcome:`@${team[0]} answered. @${team[1]} never answered: NOT sent.`,replies:outcomes,settled:2,of:5});
const several='proc_0a1b2c3d4e5f';
const combined=(/** @type {string} */ output,exit='exited (exit code 1)')=>({role:'user',display_kind:'process_complete',timestamp:1797000100,
 content:`[IMPORTANT: Background process ${several} ${exit}.\nCommand: /opt/hermes/.venv/bin/python /opt/hermes/bots/dm_delivery.py --fan-out /tmp/hermes-dm-0/fanout-7c1d2e3f.json\nOutput:\n${output}\n]\n\n${fixture.footer}`});
const clippedOutput='[… output truncated — showing last 0 chars]';
const callToSeveral=(/** @type {string} */ target)=>({role:'assistant',content:'',finish_reason:'tool_calls',tool_calls:[{id:'call_several',type:'function',function:{name:'message_agent',arguments:JSON.stringify({target,message:'What is live now?'})}}]});
// The last was refused before anything was sent, so the runner never waited for it.
const ack={role:'tool',tool_call_id:'call_several',tool_name:'message_agent',content:JSON.stringify({status:'queued',
 fan_out:[...outcomes.map(({to,delivery_id})=>({to,status:'queued',delivery_id})),{to:'@Nobody',error:'No teammate named \'Nobody\' on this install.'}],process_id:several,reply_delivery:'notification',detail:'Do NOT wait.'})};
const targets=[team[0],team[1],team[2],'default',team[4]];
const noEngineText=(/** @type {unknown} */ parts)=>{ for(const raw of ['[IMPORTANT','dm_delivery','fanout','delivery_id','INTERNAL NOTIFICATION','NOT sent',several]) assert.ok(!JSON.stringify(parts).includes(raw),raw); };

test('several replies in one notice read as one part for each Agent asked, in order, with nothing of the Engine\'s',()=>{
 const parts=[{kind:'answered',profile:team[0],body:arabic},{kind:'undelivered',profile:team[1]},{kind:'noReply',profile:team[2]},
  {kind:'answered',profile:'default',body:'Two campaigns are live.'},{kind:'noReply',profile:team[4]}];
 for(const notice of [combined(fanOutLine),combined(fanOutLine,'completed normally (exit code 0)')]) {
  assert.deepEqual(agentTurn(notice,[notice]),parts);
  assert.deepEqual(agentTurn(notice,[ack,notice]),parts,'the same with the tool\'s answer beside it');
  noEngineText(agentTurn(notice,[notice]));
 }
 for(const status of ['queued','claimed','cancelled','settled']) {
  const notice=combined(JSON.stringify({outcome:'',replies:[{to:`@${team[0]}`,status}],settled:0,of:1}));
  assert.deepEqual(agentTurn(notice,[notice]),[{kind:'noReply',profile:team[0]}],status);
 }
});

test('a clipped notice of several replies names who was asked from the tool\'s answer, and without it is one line; never the notice',()=>{
 for(const output of [clippedOutput,fanOutLine.slice(-900),'']) {
  const notice=combined(output);
  assert.deepEqual(agentTurn(notice,[ack,notice]),targets.map(profile=>({kind:'unread',profile})));
  assert.deepEqual(agentTurn(notice,[notice]),[{kind:'unread',profile:''}]);
  const other={...ack,content:ack.content.replace(several,'proc_ffffffffffff')};
  assert.deepEqual(agentTurn(notice,[other,notice]),[{kind:'unread',profile:''}],'the answer of another call');
 }
});

test('a call to several Agents asks each by the profile the Engine resolved, and by the names given when its answer is on no page',()=>{
 const body='What is live now?';
 const call=callToSeveral(`Reach, ${team[1]},${team[2]} , @hermes, default, ${team[4]}, Nobody`);
 assert.deepEqual(agentTurn(call,[call,ack]),[...[...targets,'Nobody'].map(profile=>({kind:'asked',profile,body})),{kind:'undelivered',profile:'Nobody'}],'the refused one said so after the asks (#5511)');
 assert.deepEqual(agentTurn(call,[call]),['Reach',...targets.slice(1),'Nobody'].map(profile=>({kind:'asked',profile,body})));
});

test('a single delivery whose reply names the combined runner is still the one reply',()=>{
 const reply='Command: dm_delivery.py --fan-out /tmp/x.json';
 const notice=withNotice(`${head}${JSON.stringify({outcome:'replied',reply,status:'settled'})}\n]\n\n${fixture.footer}`);
 assert.deepEqual(turnOf(notice),answered(reply));
});

// #5511: the Engine may refuse a message before anything goes, in the tool's answer alone: no notice ever says so.
const answerOf=(/** @type {unknown} */ content)=>({role:'tool',tool_call_id:'call_several',tool_name:'message_agent',content:JSON.stringify(content)});
const body='What is live now?';
const askedOf=(/** @type {string[]} */ profiles)=>profiles.map(profile=>({kind:'asked',profile,body}));

test('a message the Engine refused to send is followed by one line that it was not delivered, after every ask of its message',()=>{
 const one=callToSeveral('Nobody');
 for(const answer of [{error:'No teammate named \'Nobody\' on this install.',reason:'unknown',teammates:[]},{error:'The runner did not start.',status:'failed'}])
  assert.deepEqual(agentTurn(one,[one,answerOf(answer)]),[...askedOf(['Nobody']),{kind:'undelivered',profile:'Nobody'}]);
 const three=callToSeveral(`Nobody, ${team[0]}, ${team[1]}`);
 const partly=answerOf({status:'queued',fan_out:[{to:'@Nobody',error:'No teammate named \'Nobody\' on this install.'},{to:`@${team[0]}`,status:'queued',delivery_id:'1'.repeat(64)},{to:`@${team[1]}`,status:'queued',delivery_id:'2'.repeat(64)}],process_id:several});
 assert.deepEqual(agentTurn(three,[three,partly]),[...askedOf(['Nobody',team[0],team[1]]),{kind:'undelivered',profile:'Nobody'}]);
 // A call refused whole sent none of its messages.
 assert.deepEqual(agentTurn(three,[three,answerOf({error:'Too many targets.'})]),[...askedOf(['Nobody',team[0],team[1]]),...['Nobody',team[0],team[1]].map(profile=>({kind:'undelivered',profile}))]);
 // Two calls in one message: the line comes after both asks.
 const both={...one,tool_calls:[...one.tool_calls,{...callToSeveral(team[0]).tool_calls[0],id:'call_other'}]};
 assert.deepEqual(agentTurn(both,[both,answerOf({error:'Refused.'}),{...answerOf({status:'queued',to:`@${team[0]}`}),tool_call_id:'call_other'}]),[...askedOf(['Nobody',team[0]]),{kind:'undelivered',profile:'Nobody'}]);
});

test('a message that went, or that the Engine cannot say did not go, is never said to be undelivered',()=>{
 const one=callToSeveral(team[0]); const to=`@${team[0]}`;
 for(const answer of [{status:'queued',to},{status:'queued',to,notification_error:'The runner did not start.'},{status:'ambiguous',error:'Live delivery admission could not be confirmed. Do not resend.'},
  {status:'queued',fan_out:[{to,status:'queued'}]},{status:'queued',fan_out:[{to,status:'ambiguous',error:'Do not resend.'}]}])
  assert.deepEqual(agentTurn(one,[one,answerOf(answer)]),askedOf([team[0]]),JSON.stringify(answer));
 assert.deepEqual(agentTurn(one,[one]),askedOf([team[0]]),'its answer is on no page read');
});

test('a call that withdraws an earlier message sends none, whatever else it holds',()=>{
 const call=callToSeveral(team[0]);
 call.tool_calls[0].function.arguments=JSON.stringify({target:team[0],message:body,cancel:'1'.repeat(64)});
 assert.equal(agentTurn(call,[call,answerOf({error:'No request with that delivery_id.'})]),null);
 // The Engine reads a blank one as none, and sends the message.
 call.tool_calls[0].function.arguments=JSON.stringify({target:team[0],message:body,cancel:' '});
 assert.deepEqual(agentTurn(call,[call,answerOf({status:'queued',to:`@${team[0]}`})]),askedOf([team[0]]));
});
