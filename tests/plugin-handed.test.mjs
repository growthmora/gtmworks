import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, truncateSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { replyFileTags } from '../lib/media-tags.mjs';

// The Agent is told of a file its last reply named that the chat could not hand over (handed.py), over the plugin's own
// Python and a work folder of the test's own; docs/engine-probes/chat-surface/ asks the same of the pinned Engine.
const profile=`co-${'a'.repeat(32)}`; const space=`cs-${'a'.repeat(32)}`;
const base=mkdtempSync(join(tmpdir(),'handed-')); const work=join(base,'work'); const home=join(base,'profiles',profile);
for(const folder of [join(work,profile,'out'),join(work,space),join(work,`ag-${'b'.repeat(32)}`),join(home,'cache/generated/images')]) mkdirSync(folder,{recursive:true});
for(const file of [join(work,profile,'report.pdf'),join(work,profile,'out','Łódź sales report.pdf'),join(work,space,'plan.md'),join(work,`ag-${'b'.repeat(32)}`,'theirs.pdf'),join(home,'cache/generated/images/x.png'),join(work,profile,'big.zip')]) writeFileSync(file,'x');
truncateSync(join(work,profile,'big.zip'),26*1024*1024);
test.after(()=>rmSync(base,{recursive:true,force:true}));
const code="import json, sys\nsys.path.insert(0, 'lib/engine/gtmworks-plugin')\nimport handed\nhome, work, asks = json.loads(sys.stdin.read())\nprint(json.dumps([handed.note(history, platform, home, work) for history, platform in asks]))";
const notes=(asks,at=work)=>{ const ran=spawnSync('python3',['-c',code],{encoding:'utf8',input:JSON.stringify([home,at,asks])}); assert.equal(ran.status,0,ran.stderr); return JSON.parse(ran.stdout); };
const said=(reply,platform='cli')=>[[{role:'user',content:'the report please'},{role:'assistant',content:reply},{role:'user',content:'thanks'}],platform];
const at=name=>`/work/${profile}/${name}`;

test('a file that arrived is not mentioned, however it was written', () => {
 const there=[`MEDIA:${at('report.pdf')}`,`MEDIA:${at('out/Łódź sales report.pdf')}`,`[Report](${at('report.pdf')})`,`Here: ${at('report.pdf')}.`,'MEDIA:report.pdf',`**MEDIA:${at('report.pdf')}**`,
  `/work/${space}/plan.md`,`MEDIA:/opt/data/work/${profile}/report.pdf`,`MEDIA:${home}/cache/generated/images/x.png`,'All done, no file.','Social MEDIA: tips',`\`\`\`sh\ncat ${at('gone.pdf')}\n\`\`\``];
 assert.deepEqual(notes(there.map(reply=>said(reply))),there.map(()=>''));
});

test('a file that is gone, too large or outside the Agent\'s folders is told by its path and why, in both kinds of chat', () => {
 const reply=`Here you are:\nMEDIA:${at('gone.pdf')}\n[All](${at('big.zip')})\nMEDIA:/tmp/chart.png\nMEDIA:/work/ag-${'b'.repeat(32)}/theirs.pdf\nMEDIA:${at('report.pdf')}`;
 const [team,own]=notes([said(reply),said(reply,'tui')]);
 assert.equal(team,own);
 assert.match(team,/^\[From gtmworks, not from the person/);
 assert.match(team,/gone\.pdf: it is not there/);
 assert.match(team,/big\.zip: it is over 25 MB/);
 assert.match(team,/\/tmp\/chart\.png: it lies outside/);
 assert.match(team,/theirs\.pdf: it lies outside/);
 assert.doesNotMatch(team,/report\.pdf/);
});

test('only the last reply is read, only a chat is told, and a work folder that cannot be read says nothing', () => {
 const gone=`MEDIA:${at('gone.pdf')}`;
 const later=[...said(gone)[0],{role:'assistant',content:'You are welcome.'},{role:'user',content:'bye'}];
 assert.deepEqual(notes([[later,'cli'],said(gone,'cron'),said(gone,'kanban'),[null,'cli'],[[],'cli']]),['','','','','']);
 assert.deepEqual(notes([said(gone)],join(base,'not-mounted')),['']);
});

test('a file tagged beside a call of the last turn is read with its reply, and a path the Agent only worked on, or an older turn, is not', () => {
 const call=content=>({role:'assistant',content,tool_calls:[{id:'c',function:{name:'terminal',arguments:'{}'}}]});
 const turn=[{role:'user',content:'before'},call(`MEDIA:${at('older.pdf')}`),{role:'tool',content:'ok'},{role:'assistant',content:'ok'},
  {role:'user',content:'the chart'},call(`MEDIA:${at('gone.png')} then I read ${at('data.csv')}`),{role:'tool',content:'ok'},{role:'assistant',content:'Done.'},{role:'user',content:'thanks'}];
 const [told]=notes([[turn,'cli']]);
 assert.match(told,/gone\.png: it is not there/);
 assert.doesNotMatch(told,/older\.pdf|data\.csv/);
});

test('the plugin and the pages read the same files from one reply', () => {
 const own=spawnSync('python3',['-c',"import json, sys\nsys.path.insert(0, 'lib/engine/gtmworks-plugin')\nimport handed\nprint(json.dumps([handed.named(one) for one in json.loads(sys.stdin.read())]))"],{encoding:'utf8',input:JSON.stringify(forms())});
 assert.equal(own.status,0,own.stderr);
 assert.deepEqual(JSON.parse(own.stdout),forms().map(reply=>replyFileTags(reply,[profile]).paths));
});
function forms() {
 return [`MEDIA:${at('a.png')}`,`MEDIA: ${at('a b.png')}`,`**MEDIA:${at('a.png')}**`,`MEDIA:<${at('a b.png')}>`,`MEDIA:\`${at('a.png')}\``,`![Chart](${at('a.png')})`,`[r](${at('my report.pdf')})`,
  `[r](sandbox:${at('r.pdf')})`,`file://${at('r.pdf')}`,`/opt/data/work/${profile}/r.pdf`,`Saved: ${at('r.pdf')}, and ${at('s.pdf')}.`,`(${at('a.png')})`,`- ${at('Dvořák.pdf')}`];
}

test('a file of the attachments folder is told in a Team chat, which never hands one over, and not in a private one', () => {
 mkdirSync(join(work,profile,'attachments'),{recursive:true}); writeFileSync(join(work,profile,'attachments','prices.csv'),'x');
 const reply=`Here it is:\nMEDIA:${at('attachments/prices.csv')}`;
 const [team,own,short]=notes([said(reply),said(reply,'tui'),said('MEDIA:attachments/prices.csv')]);
 assert.match(team,/prices\.csv: it lies in your attachments folder[^\n]*copy it out of that folder first/);
 assert.equal(own,'');
 assert.match(short,/copy it out of that folder first/);
});
