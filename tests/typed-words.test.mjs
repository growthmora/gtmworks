import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { asTyped, asWords } from '../lib/reference-text.mjs';

// A reference typed in a Team chat, or written by one Agent to another, is words: the Engine reads no file, folder or change
// of its own disk for it. The rule is written twice, in gtmworks's server for what a person sends and in its plugin for
// `message_agent`; both are held here to the pinned Engine's own pattern (v0.23.0 agent/context_references.py), and
// docs/engine-probes/team-chat-typed-reference.md runs both on that Engine.
const python=(code,input)=>{
 const run=spawnSync('python3',['-I','-c',`import json, pathlib, sys\nsys.path.insert(0, ${JSON.stringify(`${process.cwd()}/lib/engine/gtmworks-plugin`)})\ngiven = json.loads(sys.stdin.read())\n${code}`],{input:JSON.stringify(input),encoding:'utf8'});
 assert.equal(run.status,0,run.stderr); return JSON.parse(run.stdout);
};
const engine=String.raw`
import re
quoted = r'(?:${'`'}[^${'`'}\n]+${'`'}|"[^"\n]+"|\'[^\'\n]+\')'
pattern = re.compile(rf"(?<![\w/])@(?:(?P<simple>diff|staged)\b|(?P<kind>file|folder|git|url):(?P<value>{quoted}(?::\d+(?:-\d+)?)?|\S+))")
print(json.dumps([[found.group(0) for found in pattern.finditer(text)] for text in given]))`;
const typed=['look at @file:report.md','@folder:/anywhere/else please','"@file:`a b.txt`"','(@git:3) and @diff, @staged.','Read @file:résumé.pdf','one\n@file:x\n@file:y','@@file:x'];
const untouched=['write to mona@staged.example','see https://example.com/@file:x','@different ideas','read @url:https://example.com','@file and @folder','@Mona, hello'];

test('no reference a person types in a Team chat is one the Engine reads from its disk, and other words are not touched',()=>{
 assert.ok(python(engine,typed).every(found=>found.length),'each is a reference to the Engine as it was typed');
 assert.deepEqual(python(engine,typed.map(asWords)),typed.map(()=>[]));
 assert.deepEqual(untouched.map(asWords),untouched);
});

test('the thread draws the words as they were typed',()=>{
 for(const text of [...typed,...untouched]) assert.equal(asTyped(asWords(text)),text);
});

test('what an Agent writes to another is held by the same rule, in every part of the message, and any other call is left as it is',()=>{
 const said=python(`import surface\nprint(json.dumps([surface.words(one) for one in given]))`,
  [...typed.map(message=>({target:'@nova',message})),...untouched.map(message=>({target:'@nova',message})),{message:'hi',constraints:'as @file:x says',expecting:'@diff',expects_reply:true},'no call',{cancel:'d1'}]);
 assert.deepEqual(said.slice(0,typed.length),typed.map(message=>({message:asWords(message)})));
 assert.deepEqual(said.slice(typed.length,typed.length+untouched.length),untouched.map(()=>({})));
 assert.deepEqual(said.slice(-3),[{constraints:asWords('as @file:x says'),expecting:asWords('@diff')},{},{}]);
});
