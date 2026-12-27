import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { registerHooks } from 'node:module';
import { existsSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { answerAlone } from '../lib/attachments.mjs';
import { prepareAttachments, referenceEngine } from '../lib/conversation-references.mjs';
import { answerTurn, copyFilesToWork, openTurns, removeWorkCopies, sendTurn, turnEvents } from '../lib/engine/turns.mjs';
import { asking, connection, ended, fake, onTheFakeEngine, pixel, staging } from './conversation-turns-helpers.mjs';

// An answer to an Agent's question with images and files (#5400), on the Hermes wire fake: the Engine is given words that name each
// as a steer's do, the card is told what its person wrote and attached, and the session's row reads back as the same.
const root=pathToFileURL(`${process.cwd()}/`);
const file=url=>existsSync(url)&&statSync(url).isFile();
registerHooks({resolve(specifier,context,next) {
 if(specifier==='server-only') return {url:'data:text/javascript,export {};',shortCircuit:true};
 const base=specifier.startsWith('@/')?new URL(specifier.slice(2),root):/^\.\.?\//.test(specifier)&&context.parentURL?.startsWith('file:')?new URL(specifier,context.parentURL):null;
 if(base) for(const extension of ['','.ts','.tsx']) { const url=new URL(base.href+extension); if(file(url)) return {url:url.href,shortCircuit:true}; }
 return next(specifier,context);
}});
const {pageMessages}=await import('../lib/conversation-messages.ts');

onTheFakeEngine();
const AGENT=`ag-${'b'.repeat(32)}`; const work=`/opt/data/work/${AGENT}`;
const engineOf=conversation=>{
 fake.settings.profiles.set(AGENT,{key:fake.settings.key,config:{},credentials:{}});
 if(!fake.settings.files.has(work)) fake.settings.files.set(work,[]);
 const own={...connection,profile:AGENT};
 return referenceEngine({...staging,turns:{...staging.turns,copyToWork:files=>copyFilesToWork(own,files),uncopyFromWork:names=>removeWorkCopies(own,names)}},conversation);
};
const shot=pixel, sheet={name:'week1.csv',type:'text/csv',body:new TextEncoder().encode('Shop,Cans\n')};
/** Asks, answers with `text` prepared from `files`, and gives back the session's rows. */
async function answered(questions,given) {
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const sent=await sendTurn({conversation,text:`CALL clarify ${JSON.stringify(questions)}\nREPLY Thanks.`});
 const request=(await asking(conversation,'question')).ask.id;
 const {answers,shown}=await given(engineOf(conversation));
 assert.equal(await answerTurn({conversation,turn:sent.turn,request,answers,shown}),'answered');
 const settled=turnEvents(conversation,0).find(event=>event.kind==='settled').settled;
 await ended(conversation);
 return {settled,messages:fake.settings.sessions.get(session).messages.map((row,at)=>({id:at+1,timestamp:1700000000+at,...row}))};
}
const cardOf=messages=>pageMessages(messages,[],[],'Ads',{profile:AGENT},true).flatMap(message=>message.cards??[]).filter(each=>each.kind==='reply').map(each=>each.card);

test('words, an image and a file answer the question, and the card reads back the words and both',async()=>{
 let told='';
 const {settled,messages}=await answered({question:'Which shot?',choices:['The first','The second']},async engine=>{
  const ready=await prepareAttachments(engine,{text:'This one',files:[shot,sheet],links:['https://example.com/brief'],refs:[],steer:true});
  assert.equal(ready.state,'ready'); told=ready.text;
  return {answers:[ready.text],shown:{answers:['This one'],with:[{files:[{id:0,name:'shot.png'},{id:1,name:'week1.csv'}]}]}};
 });
 // The Agent opens the file by its copy in its own folder, and the image by the path the Engine keeps it at.
 assert.match(told,/@image:\/opt\/data\/profiles\/\S+\/images\/upload_\w+\.png$/); assert.match(told,/\/attachments\/\S*week1\S*\.csv/);
 assert.equal(JSON.parse(messages.find(row=>row.role==='tool').content).responses[0].user_response,told);
 assert.deepEqual([settled.answers,settled.with[0].files.map(each=>each.name)],[['This one'],['shot.png','week1.csv']]);
 const [card]=cardOf(messages);
 assert.equal(card.state,'answered'); assert.equal(card.answer,'This one');
 const [image,...more]=card.with.files.filter(each=>each.image); assert.equal(more.length,0); assert.match(image.key,/^a\d+-0$/);
 assert.ok(card.with.files.some(each=>each.link==='https://example.com/brief')); assert.ok(card.with.files.some(each=>/week1.*\.csv$/.test(each.name)));
 assert.doesNotMatch(card.answer,/\/opt|Your copies|@image/);
});

test('an image sent alone says it is the answer, and the card draws the image and no words',async()=>{
 const {messages}=await answered({question:'Which shot?',choices:['The first']},async engine=>{
  const ready=await prepareAttachments(engine,{text:answerAlone,files:[shot],links:[],refs:[],steer:true});
  assert.ok(ready.text.startsWith('My answer is in what is attached.\n'));
  return {answers:[ready.text],shown:{answers:[''],with:[{files:[{id:0,name:'shot.png'}]}]}};
 });
 const [card]=cardOf(messages);
 assert.equal(card.answer,''); assert.equal(card.with.files.length,1); assert.equal(card.with.files[0].image,true);
});

test('of several parts the ones left open take the files, a pick stays a pick, and each image keeps its own key',async()=>{
 const {messages}=await answered({questions:[{question:'City?',choices:['Cairo','Giza']},{question:'Shot?'},{question:'Formats?',choices:['Reel','Story'],multi_select:true}]},async engine=>{
  const ready=await prepareAttachments(engine,{text:'See this',files:[shot],links:[],refs:[],steer:true});
  return {answers:['Giza',ready.text,[ready.text]],shown:{answers:['Giza','See this',['See this']],with:[null,{files:[{id:0,name:'shot.png'}]},{files:[{id:0,name:'shot.png'}]}]}};
 });
 const cards=cardOf(messages); const row=/^a(\d+)-/.exec(cards[1].with.files[0].key)[1];
 assert.deepEqual(cards.map(card=>[card.answer,card.with?.files.map(each=>each.key)]),[['Giza',undefined],['See this',[`a${row}-0`]],[['See this'],[`a${row}-1`]]]);
});

test('typed words that only resemble an attachment stay as they were typed',async()=>{
 const {messages}=await answered({question:'Which?'},async()=>({answers:[answerAlone]}));
 const [card]=cardOf(messages); assert.equal(card.answer,answerAlone); assert.equal(card.with,undefined);
});
