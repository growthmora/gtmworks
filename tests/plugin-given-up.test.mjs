import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { kanbanTold, kanbanWake } from './fake-hermes.mjs';
import { kanbanNotices } from '../lib/kanban-notice.mjs';

// #5018: the Agent that answers the news of a Task the Engine gave up on is told that no retry comes, over the plugin's own
// Python and the Engine's own words, in both kinds of chat.
const code="import json, sys\nsys.path.insert(0, 'lib/engine/gtmworks-plugin')\nimport given_up\nprint(json.dumps([given_up.note(words) for words in json.loads(sys.stdin.read())]))";
const notes=words=>{ const ran=spawnSync('python3',['-c',code],{encoding:'utf8',input:JSON.stringify(words)}); assert.equal(ran.status,0,ran.stderr); return JSON.parse(ran.stdout); };
const task=(id='t_1')=>({id,title:'Landing page',assignee:'ag-1'});
const over='✖ [default] @ag-1 Kanban t_1 gave up after repeated spawn failures\nworker exited';

test('news that the Engine gave up tells the Agent that no retry comes, by the Task, once', () => {
 const news=[kanbanWake(task(),'gaveUp'),`${over}\n${kanbanTold(task(),'crashed')}`,`${kanbanTold(task(),'crashed')}\n${over}`];
 for(const [at,told] of notes(news).entries()) {
  assert.match(told,/Hermes gave up on t_1\. No retry will come/,news[at]);
  assert.match(told,/a person passes it or sends it back/);
  assert.deepEqual(kanbanNotices(news[at]).map(each=>each.state),['gaveUp'],'the page draws the same');
 }
 assert.match(notes([`${over}\n${over.replaceAll('t_1','t_2')}`])[0],/gave up on t_1, t_2\./);
});

test('any other news, and a person\'s own words, tell nothing', () => {
 const said=[kanbanWake(task(),'crashed'),kanbanWake(task(),'completed','The first try gave up (retries exhausted).'),kanbanTold(task(),'completed','Kanban t_1 gave up on it'),kanbanTold(task(),'crashed'),'Why did Kanban t_1 gave up?',''];
 assert.deepEqual(notes(said),said.map(()=>''));
});
