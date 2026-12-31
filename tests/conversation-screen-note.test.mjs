import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { sentText, typedAsk, withoutPreviewedImages, withoutSnippedImages } from '../lib/sent-ask.mjs';
import { withWorkCopies } from '../lib/team-chat-words.mjs';

// The line the Engine writes about an Agent's Screen at the end of a person's next message with an image (#5400), in the rows the
// pinned Engine stored (docs/engine-probes/conversation-socket.md, part 25).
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
const image=`/opt/data/profiles/${profile}/images/upload_0a1b2c.png`;
const running=held=>`Bot Screen: this profile's own headless desktop is RUNNING on display :21 (${held}). 'screen N' / ':N' / 'the bot screen' / 'your screen' means THIS screen: GUI apps you launch from the terminal already open there (their DISPLAY is routed to it), and display introspection (xrandr/xdotool/wmctrl) targets it. It is NOT the user's own display.`;
const notes={running:running('you hold it'),held:running('a human holds it — do not drive the screen; ask them or wait'),
 stopped:"Bot Screen: this profile's own headless desktop is no longer running. Do not refer to 'the bot screen' or route GUI launches at it; GUI apps from the terminal open on the user's own display again."};
const copies=words=>withWorkCopies(words,[`/work/${profile}/attachments/shot.png`]);
const stored=(words,note)=>`${words}\n\n[Image attached at: ${image}]\n[screenshot]\n${note}`;
const row=(content,typed)=>({id:7,role:'user',timestamp:1700000000,content,...(typed===undefined?{}:{display_metadata:{presentation:'user',typed_ask:typed}})});
const drawn=message=>pageMessages([message],[],[],'Ads',{profile},true)[0];

for(const [kind,note] of Object.entries(notes)) test(`a message with an image keeps its words and its image under the Engine's ${kind} note`,()=>{
 const words=copies('look at this');
 for(const message of [row(stored(words,note),`${words}\n@image:${image}`),{...row(stored(words,note)),display_metadata:JSON.stringify({typed_ask:`${words}\n@image:${image}`})}]) {
  const parts=messageParts(message,profile);
  assert.equal(parts.body,'look at this'); assert.deepEqual(parts.images,[image]);
 }
 const shown=drawn(row(stored(words,note),`${words}\n@image:${image}`));
 assert.equal(shown.body,'look at this'); assert.equal(shown.files.length,1); assert.equal(shown.files[0].image,true);
 assert.doesNotMatch(JSON.stringify(shown),/Bot Screen|\/opt\/data|\/work\/|Your copies/);
});

test('a row that lost what was typed drops the note, whole and at its end alone',()=>{
 for(const note of Object.values(notes)) assert.deepEqual([messageParts(row(stored('look at this',note)),profile).body,messageParts(row(stored('look at this',note)),profile).images],['look at this',[image]]);
 // Any other end is left as it is.
 const other=stored('look at this',`${notes.stopped} And more.`);
 assert.equal(sentText(row(other),other),other);
});

test('a person\'s own words that begin a line with "Bot Screen:" are drawn whole',()=>{
 for(const words of ['Bot Screen: is it on?','look\nBot Screen: my own line',`what does this mean?\n${notes.stopped}`]) {
  assert.equal(messageParts(row(words),profile).body,words);
  assert.equal(messageParts(row(stored(words,notes.running),`${words}\n@image:${image}`),profile).body,words);
 }
});

test('what was typed is read for each thing a message carries, and a row without it as before',()=>{
 const typed=`@file:/opt/data/profiles/${profile}/attachments/note.txt\n\nread this\n\n--- Attached Context ---\n\n📄 @file:/opt/data/profiles/${profile}/attachments/note.txt (2 tokens)\n\`\`\`\nthe file\n\`\`\`\n@image:${image}`;
 const shown=drawn(row(stored('read this',notes.running),typed));
 assert.equal(shown.body,'read this'); assert.deepEqual(shown.files.map(each=>each.name),['','note.txt']);
 const link=messageParts(row(stored('x',notes.stopped),`@url:https://example.com/page\n\nlook\n@image:${image}`),profile);
 assert.equal(link.body,'look'); assert.deepEqual(link.refs.map(each=>each.value),['https://example.com/page']);
 const marked=messageParts(row(stored('x',notes.stopped),`Sent by the assistant Claude through gtmworks.\n\nlook\n@image:${image}`),profile);
 assert.equal(marked.images.length,1);
 const two=messageParts(row(stored('x',notes.stopped),`one more\n\nand another\n@image:${image}\n@image:${image}`),profile);
 assert.equal(two.body,'one more\n\nand another'); assert.equal(two.images.length,2);
 assert.equal(typedAsk({role:'assistant',display_metadata:{typed_ask:'no'}}),null);
 assert.equal(messageParts(row(`look\n@image:${image}`),profile).body,'look');
});

test('a preview and a search excerpt show none of the lines the Engine wrote after the words',()=>{
 assert.equal(withoutPreviewedImages(`look at this [Image attached at: ${image}] [screens...`),'look at this');
 assert.equal(withoutPreviewedImages('look at this [Image att...'),'look at this');
 assert.equal(withoutPreviewedImages(`look at this @image:${image} [screenshot]`),'look at this');
 assert.equal(withoutPreviewedImages('look at this @image:/opt/da...'),'look at this');
 assert.equal(withoutPreviewedImages('look at @image:plans/shot.png please'),'look at @image:plans/shot.png please');
 assert.equal(withoutSnippedImages(`>>>look<<< at this\n@image:${image}\n[screenshot]`),'>>>look<<< at this');
 assert.equal(withoutPreviewedImages('look at this [draft] please'),'look at this [draft] please');
 assert.equal(withoutSnippedImages(`>>>look<<< at this\n\n[Image attached at: ${image}]\n[screenshot]\nBot Screen: this profile's own...`),'>>>look<<< at this');
 // Nobody wrote a match inside them.
 assert.equal(withoutSnippedImages(`look at this\n\n[Image attached at: ${image}]\n[screenshot]\nBot Screen: this profile's own headless >>>desktop<<<...`),'');
 assert.equal(withoutSnippedImages(`...you launch from the terminal already open there (their >>>DISPLAY<<< is routed to it), and display...`),'');
 assert.equal(withoutSnippedImages(`...images/upload_0a1b2c.png]\n[screenshot]\nBot Screen: this profile's own headless >>>desktop<<<...`),'');
 assert.equal(withoutSnippedImages('...my own >>>desktop<<< is\nBot Screen: slow...'),'...my own >>>desktop<<< is\nBot Screen: slow...');
});
