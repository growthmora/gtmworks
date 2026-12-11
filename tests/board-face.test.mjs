import { test } from 'node:test';
import assert from 'node:assert/strict';
import { staleIn, staleOf, staleness } from '../lib/board-stale.mjs';
import { ageWords } from '../lib/board-age.mjs';

// A Task's face (spec #2118, #2156): the amber and red borders the Engine's own Kanban page gives a Task that sat too long
// (Hermes v0.23.0 plugins/kanban/dashboard/dist/index.js STALENESS), and how long ago it says the Task was made.
const minute=60, hour=60*minute, day=24*hour;

test('the thresholds are the pinned Engine page\'s: Ready, Running, Blocked and Todo go amber then red', () => {
 assert.deepEqual(staleness,{ready:{amber:hour,red:day},running:{amber:10*minute,red:hour},blocked:{amber:hour,red:day},todo:{amber:7*day,red:30*day}});
});

test('a Task is amber at its amber age and red at its red age, by the Engine\'s own age of it', () => {
 const made=seconds=>({created:seconds,started:null});
 for(const [status,{amber,red}] of Object.entries(staleness).filter(([status])=>status!=='running')) {
  assert.equal(staleOf(status,made(amber-1)),null,`${status} just under amber`);
  assert.equal(staleOf(status,made(amber)),'amber',`${status} at amber`);
  assert.equal(staleOf(status,made(red-1)),'amber',`${status} just under red`);
  assert.equal(staleOf(status,made(red)),'red',`${status} at red`);
 }
});

test('a Running Task\'s age counts from its current Run\'s start, not from when it was made', () => {
 assert.equal(staleOf('running',{created:3*day,started:5*minute}),null);
 assert.equal(staleOf('running',{created:minute,started:11*minute}),'amber');
 assert.equal(staleOf('running',{created:minute,started:2*hour}),'red');
 assert.equal(staleOf('running',{created:3*day,started:null}),null);
});

test('no other column goes stale, and a Task with no age is never marked', () => {
 for(const status of ['triage','scheduled','review','done','archived']) assert.equal(staleOf(status,{created:90*day,started:90*day}),null,status);
 assert.equal(staleOf('ready',{created:null,started:null}),null);
 assert.equal(staleOf('ready',undefined),null);
 assert.equal(staleOf('constructor',{created:90*day,started:null}),null);
});

test('a Task says how long ago it was made in the reader\'s language, with its largest whole unit', () => {
 const now=Date.UTC(2026,11,10,12)/1000*1000, at=seconds=>now/1000-seconds;
 assert.equal(ageWords(at(5),'en-US-u-nu-latn',now),'5 sec. ago');
 assert.equal(ageWords(at(61),'en-US-u-nu-latn',now),'1 min. ago');
 assert.equal(ageWords(at(3*hour+5),'en-US-u-nu-latn',now),'3 hr. ago');
 assert.equal(ageWords(at(2*day),'en-US-u-nu-latn',now),'2 days ago');
 assert.match(ageWords(at(2*day),'ar-EG-u-nu-latn',now),/يومين|2/);
 assert.equal(ageWords(null,'en-US-u-nu-latn',now),'');
 assert.equal(ageWords(now/1000+30,'en-US-u-nu-latn',now),'0 sec. ago');
});

test('a Task says how long until its border next changes, so a quiet board reads again when one is due', () => {
 assert.equal(staleIn('ready',{created:hour-10,started:null}),10);
 assert.equal(staleIn('ready',{created:hour,started:null}),day-hour);
 assert.equal(staleIn('ready',{created:day,started:null}),null);
 assert.equal(staleIn('running',{created:day,started:5*minute}),5*minute);
 assert.equal(staleIn('done',{created:day,started:null}),null);
 assert.equal(staleIn('ready',null),null);
});
