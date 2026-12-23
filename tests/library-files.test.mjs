import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileKind, filterLibrary, libraryAgents, libraryKey, libraryWhen, newestFirst, sources } from '../lib/library-files.mjs';

// #2786: the Library lists every file the Agents made in the reader's own Conversations and in the Company's Tasks they
// may see, newest first; a search, the source segment and the Agent chips filter together; each row has a kind, a day
// and time, and its origin; Waiting on you comes only from the origin Task's own state.
const lead={id:'a1',name:'Lead'}, ads={id:'a2',name:'Ads'}, critic={id:'a3',name:'Critic'};
const file=(over)=>({key:'r1-0',name:'notes.txt',kind:'document',image:false,at:'2026-12-10T12:00:00.000Z',agent:lead,
 origin:{type:'conversation',id:'c1',name:'Good morning'},waiting:false,...over});
const rows=[
 file({key:'r2-0',name:'facebook-post-excel-certificate.txt',at:'2026-12-10T15:05:00.000Z',origin:{type:'task',id:'t_45be8db8',name:'Excel certificate post'},waiting:true}),
 file({key:'r3-0',name:'weekly-report.md',at:'2026-12-13T09:00:00.000Z',agent:critic,origin:{type:'task',id:'t_1',name:'Weekly report'}}),
 file({key:'r4-0',name:'ad-15-percent.png',image:true,at:'2026-12-12T18:40:00.000Z',agent:ads,origin:{type:'conversation',id:'c2',name:'December ad images'}}),
 file({key:'r5-0',name:'morning-brief.txt',at:'2026-12-13T08:00:00.000Z'}),
];

test('a file\'s kind comes from its name: a post, a report, a review, an image, a table, a document, code, a video script, else a file', () => {
 assert.equal(fileKind('facebook-post-excel-certificate.txt'),'post');
 assert.equal(fileKind('بوست-فيسبوك.md'),'post');
 assert.equal(fileKind('weekly-report.md'),'report');
 assert.equal(fileKind('review-tax-diploma-page.md'),'review');
 assert.equal(fileKind('ad-15-percent.png'),'image');
 assert.equal(fileKind('keywords.csv'),'table');
 assert.equal(fileKind('budget.xlsx'),'table');
 assert.equal(fileKind('morning-brief.txt'),'document');
 assert.equal(fileKind('landing.html'),'code');
 assert.equal(fileKind('video-script-launch.md'),'videoScript');
 assert.equal(fileKind('archive.zip'),'file');
 assert.equal(fileKind(''),'file');
});

test('the Library is newest first, and a file\'s key names its origin so its dialog has an address of its own', () => {
 assert.deepEqual(newestFirst(rows).map(row=>row.name),['weekly-report.md','morning-brief.txt','ad-15-percent.png','facebook-post-excel-certificate.txt']);
 assert.equal(libraryKey(rows[0]),'t.t_45be8db8.r2-0');
 assert.equal(libraryKey(rows[3]),'c.c1.r5-0');
 // An imported board keeps its Tasks' ids, so a Task on another board is told apart by its board.
 const copy={...rows[0],origin:{...rows[0].origin,board:'launch'}};
 assert.equal(libraryKey(copy),'t@launch.t_45be8db8.r2-0');
 assert.notEqual(libraryKey(copy),libraryKey(rows[0]));
});

test('search, the source segment and the Agent chips filter together, and none of them is a filter by default', () => {
 assert.deepEqual(sources,['all','mine','tasks']);
 assert.equal(filterLibrary(rows,{q:'',source:'all',agent:'all'}).length,4);
 assert.deepEqual(filterLibrary(rows,{q:'',source:'mine',agent:'all'}).map(row=>row.name),['ad-15-percent.png','morning-brief.txt']);
 assert.deepEqual(filterLibrary(rows,{q:'',source:'tasks',agent:'all'}).map(row=>row.name),['facebook-post-excel-certificate.txt','weekly-report.md']);
 assert.deepEqual(filterLibrary(rows,{q:'',source:'all',agent:'a1'}).map(row=>row.name),['facebook-post-excel-certificate.txt','morning-brief.txt']);
 // The search reads the title, the Agent, the origin's name and the kind, without case.
 assert.deepEqual(filterLibrary(rows,{q:'FACEBOOK',source:'all',agent:'all'}).map(row=>row.name),['facebook-post-excel-certificate.txt']);
 assert.deepEqual(filterLibrary(rows,{q:'critic',source:'all',agent:'all'}).map(row=>row.name),['weekly-report.md']);
 assert.deepEqual(filterLibrary(rows,{q:'december ad',source:'all',agent:'all'}).map(row=>row.name),['ad-15-percent.png']);
 assert.deepEqual(filterLibrary(rows,{q:'image',source:'all',agent:'all'},{image:'Image'}).map(row=>row.name),['ad-15-percent.png'],'the kind in the reader\'s words');
 assert.deepEqual(filterLibrary(rows,{q:'post',source:'mine',agent:'all'}),[],'filters combine');
 assert.deepEqual(filterLibrary(rows,{q:'excel',source:'tasks',agent:'a1'}).map(row=>row.waiting),[true]);
});

test('an Arabic name is found however its hamza, its marks or its teh marbuta were typed',()=>{
 const arabic=[file({key:'r9-0',name:'خطة الإعلانات.pdf'})];
 for(const q of ['اعلانات','الاعلانات','خطه','خُطّة']) assert.equal(filterLibrary(arabic,{q,source:'all',agent:'all'}).length,1,q);
});

test('the Agent chips are the Agents that have a file, in the Company\'s order', () => {
 assert.deepEqual(libraryAgents(rows,[lead,{id:'a9',name:'Coder'},ads,critic]).map(agent=>agent.name),['Lead','Ads','Critic']);
 assert.deepEqual(libraryAgents([],[lead]),[]);
});

test('a row\'s day is Today, Yesterday, else its weekday and date, each with its time in Latin digits', () => {
 const now=new Date(2026,11,13,12,0);
 assert.equal(libraryWhen(new Date(2026,11,13,11,20).toISOString(),now).day,'today');
 assert.equal(libraryWhen(new Date(2026,11,12,21,30).toISOString(),now).day,'yesterday');
 const earlier=libraryWhen(new Date(2026,11,10,17,5).toISOString(),now);
 assert.equal(earlier.day,'earlier');
 assert.equal(earlier.date,'Thursday, Dec 10');
 assert.equal(earlier.time,'5:05 PM');
});
