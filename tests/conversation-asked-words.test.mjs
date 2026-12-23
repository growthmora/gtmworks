import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// #1637: the words an Agent writes in the same message as its question (`clarify`) or a call that asked its person's
// permission are drawn in the thread above that card, read from the Engine's session after the Turn as during it (#647).
// Words beside any other call (narration between Steps) stay out of the thread, kept for "Copy full response" alone.
// The session reader imports its neighbours without `.ts`, as Next resolves them, and `server-only` is Next's.
const root=pathToFileURL(`${process.cwd()}/`);
const file=url=>existsSync(url)&&statSync(url).isFile();
registerHooks({resolve(specifier,context,next) {
 if(specifier==='server-only') return {url:'data:text/javascript,export {};',shortCircuit:true};
 const base=specifier.startsWith('@/')?new URL(specifier.slice(2),root):/^\.\.?\//.test(specifier)&&context.parentURL?.startsWith('file:')?new URL(specifier,context.parentURL):null;
 if(base) for(const extension of ['','.ts','.tsx']) { const url=new URL(base.href+extension); if(file(url)) return {url:url.href,shortCircuit:true}; }
 return next(specifier,context);
}});
const {pageMessages,idOf}=await import('../lib/conversation-messages.ts');

const reader={profile:'co-test',socket:true};
const read=(session,newest=true)=>pageMessages(session,[],[],'Lead',reader,newest);
let row=0;
const at=()=>({id:++row,timestamp:1700000000+row});
const person=text=>({role:'user',content:text,...at()});
const call=(id,name,args,words='')=>({role:'assistant',content:words,finish_reason:'tool_calls',tool_calls:[{id,type:'function',function:{name,arguments:JSON.stringify(args)}}],...at()});
const result=(id,name,content)=>({role:'tool',tool_call_id:id,tool_name:name,content:JSON.stringify(content),...at()});
const reply=text=>({role:'assistant',content:text,finish_reason:'stop',...at()});
const plan='Here is the plan in two lines:\n1) A short opening.\n2) A warning before I write.';
const asked=(id,question,answer)=>[call(id,'clarify',{question,choices:['Professional','Friendly']},plan),
 result(id,'clarify',{responses:[{question,choices_offered:['Professional','Friendly'],status:'answered',user_response:answer}],outcome:'submitted'})];
// What the thread draws, in order: who, what kind, the words, and the card's question and state.
const drawn=shown=>shown.map(message=>({author:message.author,kind:message.kind??null,body:message.body,
 card:message.cards?.[0]?.kind==='reply'?`${message.cards[0].card.question}: ${message.cards[0].card.state}`:null}));

test('words written with a question are drawn above the answered question, in order, after the Turn', () => {
 const session=[person('Write the message'),...asked('c1','Which tone?','Professional'),reply('Done: the message is below.')];
 assert.deepEqual(drawn(read(session)),[
  {author:'person',kind:null,body:'Write the message',card:null},
  {author:'agent',kind:'asked',body:plan,card:'Which tone?: answered'},
  {author:'agent',kind:null,body:'Done: the message is below.',card:null},
 ]);
});

test('a question of several parts carries its words once, above its first part', () => {
 const questions=[{question:'Which tone?',choices:['Professional']},{question:'How long?'}];
 const session=[person('Write it'),call('c1','clarify',{questions},plan),
  result('c1','clarify',{responses:[{question:'Which tone?',status:'answered',user_response:'Professional'},{question:'How long?',status:'answered',user_response:'Short'}]}),reply('Done.')];
 assert.deepEqual(drawn(read(session)).map(({body,card})=>[body,card]),[['Write it',null],[plan,'Which tone?: answered'],['','How long?: answered'],['Done.',null]]);
});

test('words written with a question the Turn still waits on are drawn above its open card', () => {
 const [ask]=asked('c1','Which tone?','Professional');
 assert.deepEqual(drawn(read([person('Write it'),ask])).at(-1),{author:'agent',kind:'asked',body:plan,card:'Which tone?: open'});
});

test('words written with a call that asked permission are drawn before the reply, whether it was allowed or refused', () => {
 const allowed=[person('Clean the folder'),call('c1','terminal',{command:'rm -rf /work/old'},'I will delete the old drafts first.'),
  result('c1','terminal',{output:'',exit_code:0,error:null,approval:'Command required approval (delete in root path) and was approved by the user.'}),reply('The folder is clean.')];
 assert.deepEqual(drawn(read(allowed)),[
  {author:'person',kind:null,body:'Clean the folder',card:null},
  {author:'agent',kind:'asked',body:'I will delete the old drafts first.',card:null},
  {author:'agent',kind:null,body:'The folder is clean.',card:null},
 ]);
 const refused=[person('Publish it'),call('c2','publish',{},'Publishing the post now.'),
  result('c2','publish',{error:'BLOCKED: Action denied by user. The user has NOT consented to this action.'}),reply('I did not publish it.')];
 assert.deepEqual(drawn(read(refused)).map(({kind,body})=>[kind,body]),[[null,'Publish it'],['asked','Publishing the post now.'],[null,'I did not publish it.']]);
 const timedOut=[person('Delete it'),call('c3','terminal',{command:'rm -rf /work/x'},'Deleting the folder.'),
  result('c3','terminal',{output:'',exit_code:-1,error:'BLOCKED: Command timed out without user response.',status:'blocked'}),reply('Nobody allowed it.')];
 assert.deepEqual(drawn(read(timedOut)).map(({body})=>body),['Delete it','Deleting the folder.','Nobody allowed it.']);
});

test('a file a question names keeps the key of the message that wrote it, though the row is named by the question', () => {
 const session=[person('Send the brief'),call('c1','clarify',{question:'Which brief?'},'Here is the brief: MEDIA: /work/co-test/brief.pdf')];
 const ask=read(session).find(message=>message.kind==='asked');
 assert.notEqual(ask.id,idOf(session[1]),'the row is named by the question');
 assert.deepEqual(ask.files?.map(file=>file.key),[`f${idOf(session[1])}-0`],'the file names the message that wrote it');
});

test('words beside any other call stay out of the thread, as before', () => {
 const session=[person('Check the numbers'),call('c1','web_search',{query:'prices'},'Let me check the numbers.'),result('c1','web_search',{results:[]}),reply('They hold.')];
 assert.deepEqual(drawn(read(session)).map(({body})=>body),['Check the numbers','They hold.']);
});

test('words written beside a command the Engine approved by itself stay out of the thread', () => {
 const session=[person('Write the document'),call('c1','terminal',{command:"cat > /work/doc <<'EOF'\nhello\nEOF"},'I will write the document now.'),
  result('c1','terminal',{output:'',exit_code:0,error:null,approval:'Command was flagged (script execution via heredoc) and auto-approved by smart approval.'}),reply('The document is written.')];
 assert.deepEqual(drawn(read(session)).map(({body})=>body),['Write the document','The document is written.']);
});

test('"Copy full response" copies each part of the Turn\'s words once, those drawn above the question included', () => {
 const session=[person('Write the message'),...asked('c1','Which tone?','Professional'),reply('Done: the message is below.')];
 const shown=read(session);
 assert.deepEqual(shown.at(-1).parts,[plan,'Done: the message is below.']);
 // The words row is no reply: it carries no parts of its own, and no reply is read aloud from it.
 assert.equal(shown[1].parts,undefined);
});

test('a Turn stopped after its question was answered draws the words once, above the question', () => {
 const stop={role:'assistant',content:'',display_kind:'hidden',display_metadata:{interrupted:true},...at()};
 const session=[person('Write it'),...asked('c1','Which tone?','Professional'),call('c2','web_search',{query:'tone'}),result('c2','web_search',{results:[]}),stop];
 const shown=read(session);
 assert.equal(shown.filter(message=>message.body.includes('Here is the plan')).length,1);
 assert.deepEqual(drawn(shown).slice(0,2).map(({kind,body})=>[kind,body]),[[null,'Write it'],['asked',plan]]);
 assert.equal(shown.at(-1).stopped,true);
});

test('a Turn stopped while its question waited draws the words where it stopped, over the closed question, once', () => {
 const stop={role:'assistant',content:'',display_kind:'hidden',display_metadata:{interrupted:true},...at()};
 const [ask]=asked('c1','Which tone?','Professional');
 const shown=read([person('Write it'),ask,result('c1','clarify',{responses:[{question:'Which tone?',status:'unanswered',user_response:null}]}),stop]);
 assert.equal(shown.filter(message=>message.body.includes('Here is the plan')).length,1);
 assert.equal(shown.at(-1).stopped,true);
 assert.equal(shown.at(-1).body,plan);
});

// #2373: the stopped row draws the closed question from the whole Turn, and the older page that holds the row which asked
// it draws it as a card of its own; both carry one id, so the page that joins them (app/conversation/engine-page.ts) draws it once.
test('a stopped Turn\'s closed question has the id of the card the page that holds its asking row draws', () => {
 const stop={role:'assistant',content:'',display_kind:'hidden',display_metadata:{interrupted:true},...at()};
 const [ask]=asked('c1','Which tone?','Professional');
 const session=[person('Write it'),ask,result('c1','clarify',{responses:[{question:'Which tone?',status:'unanswered',user_response:null}]}),stop];
 const [stopped]=read(session).filter(message=>message.stopped).map(message=>message.cards);
 // The page before holds the asking row, and not the stop that is a page later.
 const older=pageMessages(session.slice(0,2),[],[],'Lead',reader,false).filter(message=>message.kind==='asked');
 assert.equal(stopped.length,1);
 assert.equal(older.length,1);
 assert.equal(stopped[0].card.id,older[0].cards[0].card.id);
});
