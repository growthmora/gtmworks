import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// #2481: the images, videos and sounds an Agent made are files of its reply, told by their name and kind: the thread draws
// an image whole, a video and a sound as players. The path the Agent wrote, in its own folder or the Company's shared
// folder, never reaches the words. Read from the Engine's session, as the thread reads every reply.
const root=pathToFileURL(`${process.cwd()}/`);
const file=url=>existsSync(url)&&statSync(url).isFile();
registerHooks({resolve(specifier,context,next) {
 if(specifier==='server-only') return {url:'data:text/javascript,export {};',shortCircuit:true};
 const base=specifier.startsWith('@/')?new URL(specifier.slice(2),root):/^\.\.?\//.test(specifier)&&context.parentURL?.startsWith('file:')?new URL(specifier,context.parentURL):null;
 if(base) for(const extension of ['','.ts','.tsx']) { const url=new URL(base.href+extension); if(file(url)) return {url:url.href,shortCircuit:true}; }
 return next(specifier,context);
}});
const {idOf,pageMessages}=await import('../lib/conversation-messages.ts');

const profile='ag-8823e92ef312f4867aa523e5d9fd5108';
const space='cs-a5a2f105251341eaae233ac77b92f26a';
let row=0;
const at=()=>({id:++row,timestamp:1700000000+row});
const read=text=>pageMessages([{role:'user',content:'show me',...at()},{role:'assistant',content:text,finish_reason:'stop',...at()}],[],[],'Lead',{profile,socket:true},true);
const reply=text=>read(text).find(message=>message.author==='agent');

test('a shared-folder image named by its path in backticks is a file of the reply, an image, and its path is not in the words',()=>{
 const message=reply(`جرب كدا:\n\`/work/${space}/marketing/designs/2026-12-10/trial/ai-standards-1.png\`\n\`/work/${space}/marketing/designs/2026-12-10/trial/ai-standards-2.png\``);
 assert.equal(message.body,'جرب كدا:');
 assert.deepEqual(message.files.map(({name,image,media,state})=>({name,image,media,state})),[
  {name:'ai-standards-1.png',image:true,media:undefined,state:undefined},{name:'ai-standards-2.png',image:true,media:undefined,state:undefined}]);
 assert.deepEqual(message.missed??[],[]);
 assert.ok(!JSON.stringify(message).includes('/work/'),'no path anywhere in the message');
});

test('a video and a sound are files of their own kind, an Agent\'s own folder and the shared folder alike; any other file is a plain file',()=>{
 const message=reply(`Made:\nMEDIA:/work/${profile}/clips/promo.mp4\nMEDIA:/work/${space}/marketing/jingle.mp3\nMEDIA:/work/${space}/marketing/brief.pdf\nMEDIA:/work/${profile}/clips/talk.MOV`);
 assert.deepEqual(message.files.map(({name,image,media})=>[name,image??null,media??null]),[
  ['promo.mp4',null,'video'],['jingle.mp3',null,'audio'],['brief.pdf',null,null],['talk.MOV',null,'video']]);
 assert.equal(message.body,'Made:');
});

test('a path in another Agent\'s folder is still a file that could not be attached, named without its path',()=>{
 const message=reply(`See:\nMEDIA:/work/ag-00000000000000000000000000000000/secret.png`);
 assert.deepEqual([message.files??[],message.missed],[[],['secret.png']]);
});

// #4549: the words an Agent writes beside a call are not drawn, so a file it hands over there comes with the Turn's reply.
test('a file handed over beside a call is drawn with the reply that ends the Turn, once, under its own message\'s key',()=>{
 const call=text=>({role:'assistant',content:text,finish_reason:'tool_calls',tool_calls:[{id:`c${row}`,type:'function',function:{name:'terminal',arguments:'{}'}}],...at()});
 const result=()=>({role:'tool',tool_call_id:`c${row-2}`,content:'ok',...at()});
 const before=[{role:'user',content:'one',...at()},call(`MEDIA:/work/${profile}/old.pdf`),result(),{role:'assistant',content:'First.',finish_reason:'stop',...at()}];
 const chart=call(`Here is the chart.\nMEDIA:/work/${profile}/chart.png\nNow I read /work/${profile}/data.csv`);
 const thread=pageMessages([...before,{role:'user',content:'two',...at()},chart,result(),call(`MEDIA:/work/${profile}/chart.png\nMEDIA:/opt/data/auth.json`),result(),
  {role:'assistant',content:`Done.\nMEDIA:/work/${profile}/end.pdf`,finish_reason:'stop',...at()}],[],[],'Lead',{profile,socket:true},true).filter(message=>message.author==='agent');
 assert.deepEqual(thread.map(message=>[message.body,message.files.map(each=>each.name)]),[['First.',['old.pdf']],['Done.',['chart.png','end.pdf']]]);
 assert.equal(thread[1].files[0].key,`f${idOf(chart)}-0`);
 assert.ok(!JSON.stringify(thread).includes('/work/'));
});

// #4567: a voice note is read from the row of the tool that recorded it, with the words its call carried.
test('a voice note is drawn first among its reply\'s files, with its words, and stays when the Turn was stopped after it',()=>{
 const asked={role:'user',content:'by voice',...at()};
 const call={role:'assistant',content:'',finish_reason:'tool_calls',tool_calls:[{id:'v1',type:'function',function:{name:'tool_call',arguments:JSON.stringify({name:'gtmworks_voice_note',arguments:{text:'تلات حاجات النهارده'}})}}],...at()};
 const told={role:'tool',tool_call_id:'v1',tool_name:'gtmworks_voice_note',content:JSON.stringify({success:true,voice_note:['tts_1.mp3','../auth.json']}),...at()};
 const answers=end=>pageMessages([asked,call,told,end],[],[],'Lead',{profile,socket:true},true).findLast(message=>message.author==='agent');
 const replied=answers({role:'assistant',content:`Here.\nMEDIA:/work/${profile}/plan.pdf`,finish_reason:'stop',...at()});
 assert.deepEqual(replied.files.map(({name,media,said,key})=>[name,media??null,said??null,key]),[['tts_1.mp3','audio','تلات حاجات النهارده',`v${idOf(told)}-0`],['plan.pdf',null,null,replied.files[1].key]]);
 const stopped=answers({role:'assistant',content:'Here',display_metadata:{interrupted:true},...at()});
 assert.deepEqual([stopped.stopped,stopped.files.map(each=>each.name)],[true,['tts_1.mp3']]);
 // A person steered the Turn once it was recorded: the note is with the Steps made before their words.
 const steered=pageMessages([asked,call,told,{role:'user',content:'and shorter',display_kind:'steer',...at()},{role:'assistant',content:'Done.',finish_reason:'stop',...at()}],[],[],'Lead',{profile,socket:true},true).filter(message=>message.author==='agent');
 assert.deepEqual(steered.map(message=>(message.files??[]).map(each=>each.name)),[['tts_1.mp3'],[]]);
});
