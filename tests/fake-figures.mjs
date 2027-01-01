import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';

// The Saved figures of a fake Engine (#5940): gtmworks's plugin's own Python over a stand-in App (fake-figures.py), so what the page, its
// route and the Agents' tool are given is what an install's Engine gives them. `answers` go among the fake Hermes's `adAnswers`.
// From the repository root: Playwright compiles this file to CommonJS, where import.meta does not exist.
const program=resolve('tests/fake-figures.py'), plugin=resolve('lib/engine/gtmworks-plugin');

/** @param {{address?:string,several?:boolean}} [given] `address` is gtmworks's, which the tool asks; with `several` a Company with an Agent beside its main one has figures already */
export function fakeFigures({address='http://127.0.0.1:3000',several=false}={}) {
 const folder=mkdtempSync(join(tmpdir(),'fake-figures-'));
 const python=spawn('python3',['-I',program,plugin,folder],{stdio:['pipe','pipe','inherit'],env:{...process.env,GTMWORKS_APP_ADDRESS:address}});
 /** @type {Map<number,{done:(answer:any)=>void,failed:(error:Error)=>void}>} */
 const waiting=new Map(); let n=0;
 createInterface({input:python.stdout}).on('line',line=>{
  const said=JSON.parse(line), asked=waiting.get(said.n); waiting.delete(said.n);
  if(said.error) asked?.failed(new Error(said.error)); else asked?.done(said.answer);
 });
 const ask=(/** @type {object} */ body)=>new Promise((done,failed)=>{ waiting.set(++n,{done,failed}); python.stdin.write(`${JSON.stringify({n,...body})}\n`); });
 const begun=new Set();
 const answer=(/** @type {string} */ kind)=>async(/** @type {any} */ body)=>{
  if(several&&body.profiles.length>1&&!begun.has(body.company)) { begun.add(body.company); await ask({do:'run',main:body.company,profiles:body.profiles,code:'several()'}); }
  return ask({do:kind,main:body.company,profiles:body.profiles,body});
 };
 return {
  answers:{'/gtmworks/figures':answer('page'),'/gtmworks/figures/agent':answer('agent'),'/gtmworks/figures/press':answer('press')},
  /** Python run for one Company, over the names of fake-figures.py: what it puts in `out`. @param {string} main @param {string[]} profiles @param {string} code @returns {Promise<any>} */
  run:(main,profiles,code)=>ask({do:'run',main,profiles,code}),
  /** What the page's own Apps say of any days, by the App's name. @param {string} main @param {Record<string,any>} says */
  own:(main,says)=>ask({do:'own',main,profiles:[main],says}),
  /** The Agents' tool, called in one Agent's profile. @param {string} profile @param {string} key @param {object} args @returns {Promise<any>} */
  tool:(profile,key,args)=>ask({do:'tool',profile,key,args}),
  close() { python.kill(); rmSync(folder,{recursive:true,force:true}); },
 };
}
