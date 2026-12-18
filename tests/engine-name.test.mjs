import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { engineName } from './ui-words.mjs';

// A person never reads the Engine's name (#286). Message keys may keep it; no value may, and a What's new entry is read
// in Update ready and Settings › About (#1734).
const catalogues=readdirSync('lib/messages',{recursive:true}).filter(file=>file.endsWith('.json')).sort().map(file=>`lib/messages/${file}`);
const entries=readdirSync('lib/whats-new').filter(file=>file.endsWith('.json')).sort().map(file=>`lib/whats-new/${file}`);
const files=[...catalogues,...entries,'lib/whats-new.json'];
function values(node,path,found) {
 if(typeof node==='string') found.push([path,node]);
 else if(node&&typeof node==='object') for(const [key,value] of Object.entries(node)) values(value,`${path}.${key}`,found);
 return found;
}
const texts=path=>values(JSON.parse(readFileSync(path,'utf8')),path,[]);
// The check itself, run on a file's texts or on an entry held in memory.
const named=list=>list.filter(([,text])=>engineName.test(text)).map(([path])=>path);

// The catalogues are English only (ADR 0070); What's new entries written before it still carry Arabic, checked too.
test('every message catalogue and What\'s new entry is checked, the Arabic older entries carry included', () => {
 for(const file of ['lib/messages/areas/common.en.json','lib/messages/areas/settings.en.json']) assert.ok(catalogues.includes(file),file);
 assert.ok(entries.length>0,'lib/whats-new/ holds at least one entry');
 for(const path of files) assert.ok(texts(path).length>0,path);
});

test('no message value or What\'s new entry names the Engine, in any language', () => {
 assert.deepEqual(named(files.flatMap(texts)),[]);
});

test('a planted name fails the check, English and Arabic, every spelling included', () => {
 for(const word of ['Hermes','هيرمس','هيرمز','هرمس','هرمز']) assert.match(word,engineName,word);
 const planted={issue:1,date:'2026-12-08',en:{title:'Hermes',body:'A step through the tool bridge.'},ar:{title:'خطوة',body:'الخطوة على شات هيرمز نفسه.'}};
 assert.deepEqual(named(values(planted,'planted',[])),['planted.en.title','planted.ar.body']);
});
