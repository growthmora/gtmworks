import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { stepWords } from '../lib/step-words.mjs';

// #4665: the line under a chat read `gtmworks_offer_skill… 1:18`. The names are read from the plugin itself, so a tool it
// gains later is asked too.
const plugin=fileURLToPath(new URL('../lib/engine/gtmworks-plugin/',import.meta.url));
const messages=JSON.parse(readFileSync(new URL('../lib/messages/conversation.en.json',import.meta.url),'utf8'));
const tools=[...readFileSync(`${plugin}plugin.yaml`,'utf8').matchAll(/^\s+- ((?:gtmworks|plan|whiteboard)_\w+)$/gm)].map(found=>found[1]);

test('every tool of gtmworks\'s own plugin, and each that waits on a person, is drawn in words and never by its name',()=>{
 const named=new Set(readdirSync(plugin).filter(file=>file.endsWith('.py')).flatMap(file=>[...readFileSync(plugin+file,'utf8').matchAll(/^[A-Z_]*TOOL = "(gtmworks_\w+)"/gm)].map(found=>found[1])));
 assert.ok(tools.length>=20&&named.size>=12,'the plugin\'s own list was read'); assert.deepEqual([...named].filter(tool=>!tools.includes(tool)),[]);
 for(const tool of [...tools,'manage_connections','clarify']) {
  const words=stepWords(tool);
  for(const key of [words?.now,words?.done]) { const said=messages[key??'']; assert.ok(said,`${tool} has words`); assert.doesNotMatch(said,/_/); }
 }
 for(const tool of ['gtmworks_voice_note','gtmworks_react','gtmworks_offer_skill','gtmworks_offer_plugin']) assert.notEqual(stepWords(tool)?.now,'stepGtmworks',`${tool} says what it does`);
 assert.equal(stepWords('gtmworks_not_yet_made')?.now,'stepGtmworks');
});

test('a tool of an App, or one gtmworks does not know, keeps the name Hermes gives it',()=>{
 for(const tool of ['connectors__gmail__search','mcp_notion_search','constructor']) assert.equal(stepWords(tool),undefined);
});
