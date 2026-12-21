import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

// #3908: a person's labels and marks on Conversations are their own, per Company. The real route runs with only its I/O
// replaced (as sidebar-view-route.test.mjs does): the database holds each person's labels, marks and Conversions as
// public.conversation_labels, public.conversation_label_marks and public.conversations keep them, and each browser is
// its own request.
const company='c3908000-0000-4000-8000-000000000001';
const other='c3908000-0000-4000-8000-000000000002';
const omar='a3908000-0000-4000-8000-000000000001', sara='a3908000-0000-4000-8000-000000000002', nour='a3908000-0000-4000-8000-000000000003';
const omarChat='b3908000-0000-4000-8000-000000000001', saraChat='b3908000-0000-4000-8000-000000000002', goneChat='b3908000-0000-4000-8000-000000000003';
const require=createRequire(import.meta.url);
function load(file,imports) {
 const exports={};
 const {outputText}=ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ESNext,esModuleInterop:true}});
 runInNewContext(outputText,{exports,require:name=>imports[name]??require(name.replace(/^@\//,'../')),URL,URLSearchParams,Error,Response,Request,Headers,process});
 return exports;
}

// The server: labels and marks by Company, people and Conversation; `members` the Companies each person is a Member of;
// `roles` each person's Role there (a Contributor unless named); `conversations` each Conversation's owner;
// `failing` an RPC that errs.
function server({members={[omar]:[company],[sara]:[company]},roles={[omar]:'owner'},failing=null}={}) {
 const labels=[]; const marks=[]; const calls=[]; let next=0;
 const conversations=new Map([[omarChat,omar],[saraChat,sara],[goneChat,omar]]);
 const mine=(person,label)=>label.company_id===person.company&&label.person_id===person.id;
 const accessible=(person,conversation)=>conversations.get(conversation)===person.id||roles[person.id]==='owner';
 const id=()=>`e3908000-0000-4000-8000-${String(++next).padStart(12,'0')}`;
 const client=person=>({auth:{getUser:async()=>({data:{user:person?{id:person}:null}})},
  rpc:async(name,args)=>{
   calls.push([name,args]);
   if(failing===name) return {data:null,error:{message:'down'}};
   const who={id:person,company:args.c};
   const member=(members[person]??[]).includes(args.c);
   if(name==='conversation_labels_read') {
    if(!member) return {data:null,error:null};
    const own=labels.filter(label=>mine(who,label));
    const grouped={};
    for(const mark of marks) {
     const label=labels.find(one=>one.id===mark.label_id);
     if(!label||!mine(who,label)||!accessible(who,mark.conversation_id)) continue;
     (grouped[mark.conversation_id]??=[]).push(label.id);
    }
    return {data:{labels:own.map(({id,name,color})=>({id,name,color})),marks:grouped},error:null};
   }
   if(!member) return {data:null,error:null};
   if(name==='make_conversation_label') {
    const label={id:id(),company_id:args.c,person_id:person,name:args.name,color:args.color};
    labels.push(label);
    return {data:{id:label.id,name:label.name,color:label.color},error:null};
   }
   if(name==='rename_conversation_label') {
    const label=labels.find(one=>one.id===args.label&&mine(who,one));
    if(!label) return {data:null,error:null};
    label.name=args.name;
    return {data:{id:label.id,name:label.name,color:label.color},error:null};
   }
   if(name==='delete_conversation_label') {
    const at=labels.findIndex(one=>one.id===args.label&&mine(who,one));
    if(at<0) return {data:false,error:null};
    labels.splice(at,1);
    for(let index=marks.length-1;index>=0;index--) if(marks[index].label_id===args.label) marks.splice(index,1);
    return {data:true,error:null};
   }
   assert.equal(name,'set_conversation_label');
   const label=labels.find(one=>one.id===args.label&&mine(who,one));
   if(!label||!accessible(who,args.conversation)) return {data:false,error:null};
   const at=marks.findIndex(one=>one.label_id===args.label&&one.conversation_id===args.conversation);
   if(args.marked&&at<0) marks.push({label_id:args.label,conversation_id:args.conversation});
   if(!args.marked&&at>=0) marks.splice(at,1);
   return {data:true,error:null};
  }});
 const browser=(person,drawnFor=person)=>{
  const {NextRequest}=require('next/server');
  const route=load('app/api/conversation-labels/route.ts',{
   '@/lib/supabase':{supabase:async()=>client(person)},
   '@/lib/route-permissions.mjs':{
    routePermission:async(db,file,method,asked,who)=>{ assert.equal(file,'app/api/conversation-labels/route.ts'); return (members[who]??[]).includes(asked)?'allowed':'refused'; },
   },
  });
  const answered=async answer=>({status:answer.status,body:await answer.json()});
  return {
   read:async(at=company)=>answered(await route.GET(new NextRequest(`http://app.test/api/conversation-labels?company=${at}&person=${drawnFor}`))),
   post:async(body,at=company)=>{
    const json={company:at,person:drawnFor,...body};
    return answered(await route.POST(new NextRequest('http://app.test/api/conversation-labels',{method:'POST',headers:{'Content-Type':'application/json'},body:json===null?null:JSON.stringify(json)})));
   },
  };
 };
 return {browser,labels,marks,calls};
}

test('a person reads and writes only their own labels, and labels another person\'s Conversation only as an Administrator (#3908)', async () => {
 const {browser,labels,marks}=server();
 const omarPage=browser(omar), saraPage=browser(sara);
 assert.deepEqual((await omarPage.read()).body,{labels:[],marks:{}});
 const omarMade=await omarPage.post({act:'make',name:'Client',color:'jade'});
 assert.equal(omarMade.status,200);
 assert.equal(omarMade.body.labels.length,1);
 assert.equal(omarMade.body.labels[0].name,'Client');
 const omarLabel=omarMade.body.labels[0].id;
 assert.equal((await saraPage.read()).body.labels.length,0,'another person reads none of their labels');
 const saraMade=await saraPage.post({act:'make',name:'Personal',color:'rose'});
 assert.equal(saraMade.status,200);
 assert.deepEqual(saraMade.body.labels.map(label=>label.name),['Personal']);
 assert.deepEqual((await omarPage.read()).body.labels.map(label=>label.name),['Client'],'each person reads their own labels alone');
 const saraLabel=saraMade.body.labels[0].id;
 // Another person cannot rename or delete a label that is not theirs, nor put it on a Conversation.
 assert.equal((await saraPage.post({act:'rename',id:omarLabel,name:'Stolen'})).status,404);
 assert.equal((await saraPage.post({act:'delete',id:omarLabel})).status,404);
 assert.equal((await saraPage.post({act:'mark',id:omarLabel,conversation:saraChat,marked:true})).status,404);
 assert.equal(labels.find(label=>label.id===omarLabel).name,'Client');
 assert.equal(marks.length,0);
 // The label's owner puts it on their own Conversation.
 assert.equal((await omarPage.post({act:'mark',id:omarLabel,conversation:omarChat,marked:true})).status,200);
 // An Administrator's labels on another person's Conversation are the Administrator's: visible to them, not to its owner.
 const adminMark=await omarPage.post({act:'mark',id:omarLabel,conversation:saraChat,marked:true});
 assert.equal(adminMark.status,200);
 assert.deepEqual(adminMark.body.marks[saraChat],[omarLabel]);
 assert.deepEqual((await saraPage.read()).body.marks,{},'the Conversation\'s owner sees none of the Administrator\'s labels');
 // A Contributor puts their own label on their own Conversation.
 assert.equal((await saraPage.post({act:'mark',id:saraLabel,conversation:saraChat,marked:true})).status,200);
 assert.deepEqual((await saraPage.read()).body.marks[saraChat],[saraLabel]);
 assert.deepEqual((await omarPage.read()).body.marks[saraChat],[omarLabel],'each reads only their own marks');
 // A Contributor cannot label a Conversation they may not open.
 assert.equal((await saraPage.post({act:'mark',id:saraLabel,conversation:omarChat,marked:true})).status,404);
 // Renaming and deleting touch the person's own label and its marks alone.
 const renamed=await saraPage.post({act:'rename',id:saraLabel,name:'Work'});
 assert.equal(renamed.status,200);
 assert.equal(renamed.body.labels[0].name,'Work');
 const removed=await saraPage.post({act:'delete',id:saraLabel});
 assert.equal(removed.status,200);
 assert.deepEqual(removed.body.marks,{});
 assert.ok(labels.some(label=>label.id===omarLabel),'another person\'s label stays');
 const omarRemoved=await omarPage.post({act:'delete',id:omarLabel});
 assert.equal(omarRemoved.status,200);
 assert.deepEqual(omarRemoved.body,{labels:[],marks:{}});
 assert.equal(marks.length,0,'a deleted label takes its marks with it');
});

test('a page drawn for another person, an outsider, a bad body and a database that cannot answer say so (#3908)', async () => {
 const {browser,calls}=server({members:{[omar]:[company],[sara]:[company],[nour]:[other]}});
 const stale=browser(sara,omar);
 assert.deepEqual(await stale.read(),{status:409,body:{error:'readerChanged'}});
 assert.deepEqual(await stale.post({act:'make',name:'Mine',color:'jade'}),{status:409,body:{error:'readerChanged'}});
 const outsider=browser(nour);
 assert.equal((await outsider.read()).status,404);
 assert.equal((await outsider.post({act:'make',name:'Mine',color:'jade'})).status,404);
 assert.equal((await browser(null).read()).status,401);
 assert.equal((await browser(omar).read('not-a-company')).status,400);
 assert.equal(calls.length,0,'refused requests never reached the database');
 const page=browser(omar);
 for(const body of [{act:'colour'},{act:'make',name:'',color:'jade'},{act:'make',name:'x'.repeat(61),color:'jade'},{act:'make',name:'Mine',color:'orange'},
  {act:'rename',id:'not-a-label',name:'Mine'},{act:'delete',id:'not-a-label'},{act:'mark',id:'e3908000-0000-4000-8000-000000000001',conversation:omarChat,marked:'yes'}])
  assert.equal((await page.post(body)).status,400,JSON.stringify(body));
 assert.equal(calls.length,0);
 assert.deepEqual(await server({failing:'conversation_labels_read'}).browser(omar).read(),{status:503,body:{error:'conversationLabelUnavailable'}});
 assert.deepEqual(await server({failing:'make_conversation_label'}).browser(omar).post({act:'make',name:'Mine',color:'jade'}),{status:503,body:{error:'conversationLabelUnavailable'}});
});
