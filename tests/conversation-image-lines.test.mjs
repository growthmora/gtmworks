import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { withoutImages } from '../lib/engine/turns/send.mjs';
import { liveRows } from '../lib/compaction-carrier.mjs';
import { withWorkCopies } from '../lib/team-chat-words.mjs';

// The lines the pinned Engine writes after a person's words for the images sent with them (#5653), in each shape it stores: a Turn on
// a model that reads images itself, one on a model that does not, and the request restated as the session was summed up
// (docs/engine-probes/conversation-socket.md, part 18).
const root=pathToFileURL(`${process.cwd()}/`);
const file=url=>existsSync(url)&&statSync(url).isFile();
registerHooks({resolve(specifier,context,next) {
 if(specifier==='server-only') return {url:'data:text/javascript,export {};',shortCircuit:true};
 const base=specifier.startsWith('@/')?new URL(specifier.slice(2),root):/^\.\.?\//.test(specifier)&&context.parentURL?.startsWith('file:')?new URL(specifier,context.parentURL):null;
 if(base) for(const extension of ['','.ts','.tsx']) { const url=new URL(base.href+extension); if(file(url)) return {url:url.href,shortCircuit:true}; }
 return next(specifier,context);
}});
const {messageParts,pageMessages}=await import('../lib/conversation-messages.ts');

const profile=`ag-${'b'.repeat(32)}`;
const image=n=>`/opt/data/profiles/${profile}/images/upload_0a1b2c${n}.png`;
const said='Here is the shelf\nWhat is missing?';
const copied=(words,count)=>withWorkCopies(words,Array.from({length:count},(_,n)=>`/work/${profile}/attachments/shot-${n}.png`));
const turn=(words,count,...marks)=>[copied(words,count),...Array.from({length:count},(_,n)=>`@image:${image(n)}`),...marks].join('\n');
const restated=(words,count,...marks)=>[copied(words,count),'',...Array.from({length:count},(_,n)=>`[Image attached at: ${image(n)}]`),...marks].join('\n');
const row=(content,more={})=>({id:7,message_uid:'asked',role:'user',timestamp:1700000000,content,display_metadata:{presentation:'user'},...more});
const read=(content,trusted)=>{ const {body,images}=messageParts(row(content),profile,trusted); return [body,images]; };

for(const [name,content,count] of /** @type {[string,string,number][]} */([
 ['on a model that reads none',turn(said,1),1],
 ['on a model that reads images',turn(said,1,'[screenshot]'),1],
 ['on one that reads them in detail',turn(said,1,'[screenshot detail=high]'),1],
 ['of two images',turn(said,2,'[screenshot]','[screenshot]'),2],
 ['restated as the session was summed up',restated(said,1,'[image]'),1],
 ['restated, of two images',restated(said,2,'[image]','[image]'),2],
 ['restated under the other placeholder',restated(said,1,'[screenshot]'),1],
])) test(`a message's row ${name} is its words and its images, in order`,()=>{
 assert.deepEqual(read(content),[said,Array.from({length:count},(_,n)=>image(n))]);
 const [drawn]=pageMessages([row(content)],[],[],'Ads',{profile},true);
 assert.equal(drawn.body,said); assert.equal(drawn.files.length,count);
 assert.doesNotMatch(JSON.stringify(drawn),/Your copies|\/work\/|\/opt\/data|@image:|\[screenshot|\[image\]|Image attached/);
});

test('a placeholder count that is not the images\' leaves the row as words, and so does a placeholder with no image above it',()=>{
 for(const words of [`look\n@image:${image(0)}\n@image:${image(1)}\n[screenshot]`,`look\n@image:${image(0)}\n[screenshot]\n[screenshot]`,`look\n\n[Image attached at: ${image(0)}]`,`look\n\n[Image attached at: ${image(0)}]\n[image]\n[image]`,
  `look\n[Image attached at: ${image(0)}]\n[image]`,'The header goes here:\n[image]','As in my last one\n[screenshot]','[image]']) assert.deepEqual(read(words),[words,[]]);
 // A person's own last line stays theirs above the Engine's.
 assert.deepEqual(read(`The header:\n[image]\n@image:${image(0)}\n[screenshot]`),['The header:\n[image]',[image(0)]]);
});

test('an imported Conversation draws an image in either shape only when a Turn of its own staged it (#2009)',()=>{
 for(const content of [turn('look',1,'[screenshot]'),restated('look',1,'[image]')]) {
  assert.deepEqual(read(content,new Set([image(0)])),['look',[image(0)]]);
  assert.deepEqual(read(content,new Set()),[content,[]]);
 }
});

test('the request the Engine restates after summing the session up reads as the message did',()=>{
 const header='[STILL IN PROGRESS — this is the active request, restated after the compaction boundary because it was not finished yet. Continue it; do not start over.]';
 const summary='[CONTEXT COMPACTION — REFERENCE ONLY] Earlier work.\n\n--- END OF CONTEXT SUMMARY — respond to the message below, not the summary above ---';
 const words=`${header}\n${restated(said,1,'[image]')}`;
 const [live]=liveRows([row(`${summary}\n\n${words}`,{message_uid:'again',display_content:words,absorbed_message_uids:'["asked"]'})]);
 const {body,images}=messageParts(live,profile);
 assert.deepEqual([body,images],[said,[image(0)]]);
});

test('the words sent again are the person\'s, without the lines that name the images staged again',()=>{
 for(const content of [turn('look',2,'[screenshot]','[screenshot]'),turn('look',2),restated('look',2,'[image]','[image]')]) assert.equal(withoutImages(content,[image(0),image(1)]),copied('look',2));
 // Another image's line is not taken off, nor a person's own last line.
 assert.equal(withoutImages(`look\n@image:${image(5)}\n[screenshot]`,[image(0)]),`look\n@image:${image(5)}\n[screenshot]`);
 assert.equal(withoutImages('look\n[screenshot]',[image(0)]),'look\n[screenshot]');
});
