import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildLink, buildOf, choicesFor, isBuild } from '../lib/asked-build.mjs';

// #5027 (ADR 0089): a build's Permission request is known by the words the plugin gives it (builds.py), and who may answer it is held by them.
const command='<mcp__github__issue_write> (plugin approval rule)';
const asked=(description,more={})=>({description,command,...more});
const real=asked('gtmworks build: label\nshop/site#512\nAdd a size guide');

test('a build\'s request says its act, repository, number and title, and links to its issue on GitHub',()=>{
 const build=buildOf(real);
 assert.deepEqual(build,{act:'label',repository:'shop/site',number:512,title:'Add a size guide'});
 assert.equal(buildLink(build),'https://github.com/shop/site/issues/512');
 for(const act of ['words','comment','sub-issue','reopen','coding-agent']) assert.equal(buildOf(asked(`gtmworks build: ${act}\nshop/site#512\nx`))?.act,act);
});

test('anything that begins as a build does is answered as one, and drawn as one only when the Engine says a plugin asked and its words are whole',()=>{
 for(const like of [asked('gtmworks build: label\nshop/site#512\nx',{command:'rm -rf /'}),asked('gtmworks build: other\nshop/site#512\nx'),asked('gtmworks build: label\nshop/../x#512\nx'),asked('gtmworks build: label\nshop/site#512\none\ntwo'),asked(' gtmworks build:')]) {
  assert.equal(buildOf(like),null,JSON.stringify(like)); assert.equal(isBuild(like),true,JSON.stringify(like));
  assert.deepEqual(choicesFor(like,['once','session','always','deny'],true),['once','deny']);
 }
});

test('a build is allowed once and by an Administrator only; every other request keeps its choices',()=>{
 const all=/** @type {const} */(['once','session','always','deny']);
 assert.deepEqual(choicesFor(real,all,true),['once','deny']);
 assert.deepEqual(choicesFor(real,all,false),['deny']);
 assert.deepEqual(choicesFor(real,[],true),[]);
 for(const other of [asked('recursive delete'),asked('Remove the gtmworks build: label'),{}]) assert.deepEqual(choicesFor(other,all,false),[...all]);
});
