import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// #4633: as a Turn begins the pinned Engine writes what it read of a message's references into the person's own row, after
// gtmworks's block of copies (docs/engine-probes/zip-read.md, line 6). The thread draws the person's words alone, and each
// file keeps the path the Agent's tools open it at, for the message sent again.
// The session reader imports its neighbours without `.ts`, as Next resolves them, and `server-only` is Next's.
const root=pathToFileURL(`${process.cwd()}/`);
const file=url=>existsSync(url)&&statSync(url).isFile();
registerHooks({resolve(specifier,context,next) {
 if(specifier==='server-only') return {url:'data:text/javascript,export {};',shortCircuit:true};
 const base=specifier.startsWith('@/')?new URL(specifier.slice(2),root):/^\.\.?\//.test(specifier)&&context.parentURL?.startsWith('file:')?new URL(specifier,context.parentURL):null;
 if(base) for(const extension of ['','.ts','.tsx']) { const url=new URL(base.href+extension); if(file(url)) return {url:url.href,shortCircuit:true}; }
 return next(specifier,context);
}});
const {pageMessages}=await import('../lib/conversation-messages.ts');
const {withWorkCopies}=await import('../lib/team-chat-words.mjs');

const profile=`ag-${'d'.repeat(32)}`;
const staged=name=>`@file:\`/opt/data/profiles/${profile}/attachments/${name}\``;
const copy=name=>`/work/${profile}/attachments/${name}`;
const said=content=>pageMessages([{role:'user',content,id:1,message_uid:'u1',timestamp:1700000000}],[],[],'Lead',{profile,socket:true},true)[0];
const inlined=name=>`📄 ${staged(name)} (5 tokens)\n\`\`\`\nitem,price\n\n--- Attached Context ---\n\`\`\``;
const binary=name=>`📎 ${staged(name)} (application/zip, 147 B) — binary file, not inlined as text.`;
const context=(...blocks)=>`\n\n--- Attached Context ---\n\n${blocks.join('\n\n')}`;

test('the words are the person\'s alone, and each file keeps its copy\'s path',()=>{
 const words=withWorkCopies('Raise every price',[copy('Łódź winter prices.csv'),copy('brief.zip')]);
 const shown=said(`${staged('Łódź winter prices.csv')}\n${staged('brief.zip')}\n\n${words}${context(inlined('Łódź winter prices.csv'),binary('brief.zip'))}`);
 assert.equal(shown.body,'Raise every price');
 assert.deepEqual(shown.files.map(file=>[file.name,file.copy]),[['Łódź winter prices.csv',copy('Łódź winter prices.csv')],['brief.zip',copy('brief.zip')]]);
});

test('a file sent with no words, a picture beside it, a paste with no copy, and a link that could not be read',()=>{
 const image=`@image:/opt/data/profiles/${profile}/images/upload_ab12.png`;
 const alone=said(`${staged('plan.docx')}\n\n${withWorkCopies('',[copy('plan.docx'),copy('shot.png')])}${context(binary('plan.docx'))}\n${image}`);
 assert.equal(alone.body,''); assert.deepEqual(alone.files.map(file=>file.copy??(file.image?'image':'none')),['image',copy('plan.docx')]);
 const paste=said(`${staged('pasted_content_20261224_101500_ab12.txt')}${context(inlined('pasted_content_20261224_101500_ab12.txt'))}`);
 assert.equal(paste.body,''); assert.deepEqual(paste.files.map(file=>[file.pasted,file.copy]),[[true,undefined]]);
 const link=said(`@url:https://example.com/a\n\nRead it\n\n--- Context Warnings ---\n- @url:https://example.com/a: no content extracted\n- @ context injection warning: 9 tokens exceeds the 25% soft limit (8).`);
 assert.equal(link.body,'Read it');
});

test('a reference among the words is read the same way, and words a person typed in that shape stay theirs',()=>{
 assert.equal(said(`Compare ${staged('a.csv')} with last week${context(inlined('a.csv'))}`).body,`Compare ${staged('a.csv')} with last week`);
 const typed='What does this mean?\n\n--- Attached Context ---\n\n📄 @file:/elsewhere/old.txt (3 tokens)\nquoted';
 assert.equal(said(typed).body,typed);
 assert.equal(said(`${staged('a.csv')}\n\n${typed}${context(inlined('a.csv'))}`).body,typed);
 // A row whose block names the picture alone, as a message sent before the files had copies: the file has no path.
 const before=said(`${staged('a.csv')}\n\n${withWorkCopies('Look',[copy('shot.png')])}\n@image:/opt/data/profiles/${profile}/images/upload_ab12.png`);
 assert.equal(before.body,'Look'); assert.equal(before.files.find(file=>file.name==='a.csv').copy,undefined);
});
