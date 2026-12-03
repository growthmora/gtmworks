import { test } from 'node:test';
import assert from 'node:assert/strict';
import { questionsAt } from '../lib/conversation-questions.ts';

// #1328: a question an Agent asked with the Engine's clarify tool is read back from the Conversation's session, where the
// Engine keeps the call and, once its person answered, the tool's result with that answer (as measured in
// docs/engine-probes/bot-mode.md, question 7). gtmworks keeps nothing of it.
const user=(timestamp,content)=>({role:'user',content,timestamp});
const asked=(timestamp,id,args)=>({role:'assistant',content:'',finish_reason:'tool_calls',tool_calls:[{id,type:'function',function:{name:'clarify',arguments:JSON.stringify(args)}}],timestamp});
const result=(timestamp,id,content)=>({role:'tool',tool_call_id:id,tool_name:'clarify',content:JSON.stringify(content),timestamp});
const replied=(timestamp,content)=>({role:'assistant',content,finish_reason:'stop',timestamp});
const answered=(question,choices,response)=>({responses:[{question,choices_offered:choices,status:'answered',user_response:response}],outcome:'submitted'});

test('an answered question keeps the choice that was picked, or the words that were typed',()=>{
 const all=[user(1,'Plan the ads'),
  asked(2,'call_1',{questions:[{question:'Which city?',choices:['Cairo','Giza']}]}),result(3,'call_1',answered('Which city?',['Cairo','Giza'],'Giza')),
  asked(4,'call_2',{questions:[{question:'What is the course called?'}]}),result(5,'call_2',answered('What is the course called?',[],'Accounting 101')),
  replied(6,'Here is the plan.')];
 assert.deepEqual(questionsAt(all,1,true),[{key:'call_1:0',question:'Which city?',choices:['Cairo','Giza'],multiple:false,state:'answered',answer:'Giza'}]);
 assert.deepEqual(questionsAt(all,3,true),[{key:'call_2:0',question:'What is the course called?',choices:[],multiple:false,state:'answered',answer:'Accounting 101'}]);
 assert.deepEqual(questionsAt(all,0,true),[],'a person\'s message asks nothing');
 assert.deepEqual(questionsAt(all,5,true),[],'a reply asks nothing');
});

test('several picks are kept as the list that was sent, and several questions in one call each keep their own answer',()=>{
 const all=[user(1,'Plan'),
  asked(2,'call_1',{questions:[{question:'Which channels?',choices:['Ads','Email','SEO'],multi_select:true},{question:'Which month?',choices:['May','June']}]}),
  result(3,'call_1',{responses:[{question:'Which channels?',choices_offered:['Ads','Email','SEO'],status:'answered',user_response:'["Ads", "SEO"]'},
   {question:'Which month?',choices_offered:['May','June'],status:'answered',user_response:'June'}],outcome:'submitted'})];
 assert.deepEqual(questionsAt(all,1,true),[
  {key:'call_1:0',question:'Which channels?',choices:['Ads','Email','SEO'],multiple:true,state:'answered',answer:['Ads','SEO']},
  {key:'call_1:1',question:'Which month?',choices:['May','June'],multiple:false,state:'answered',answer:'June'}]);
});

test('a question never answered is closed; one the session still waits on at its end is open',()=>{
 const unanswered={responses:[{question:'Which city?',choices_offered:['Cairo','Giza'],status:'unanswered',user_response:null}],outcome:'timeout'};
 const ask=asked(2,'call_1',{questions:[{question:'Which city?',choices:['Cairo','Giza']}]});
 assert.equal(questionsAt([user(1,'Pick'),ask,result(3,'call_1',unanswered)],1,true)[0].state,'closed','the Engine stopped waiting');
 assert.equal(questionsAt([user(1,'Pick'),ask],1,true)[0].state,'open','the newest page ends on it: its Run may still wait');
 assert.equal(questionsAt([user(1,'Pick'),ask],1,false)[0].state,'closed','newer messages follow the page');
 assert.equal(questionsAt([user(1,'Pick'),ask,user(4,'Next')],1,true)[0].state,'closed','the Conversation went on without an answer');
});

test('the Engine\'s skip hint and recommended mark are not the Agent\'s words, and a call with no question is none',()=>{
 const all=[user(1,'Pick'),asked(2,'call_1',{question:'Which city?\nReply "skip" to skip this question.',choices:['Cairo (Recommended)','Giza']}),
  asked(3,'call_2',{questions:[{choices:['A']}]}),{role:'assistant',content:'',tool_calls:'not json',timestamp:4}];
 assert.deepEqual(questionsAt(all,1,false),[{key:'call_1:0',question:'Which city?',choices:['Cairo','Giza'],multiple:false,state:'closed'}]);
 assert.deepEqual(questionsAt(all,2,false),[]);
 assert.deepEqual(questionsAt(all,3,false),[]);
});

test('typed words that look like a list stay the words typed on a question of one answer',()=>{
 const all=[user(1,'Name it'),asked(2,'call_1',{questions:[{question:'What is the course called?'}]}),result(3,'call_1',answered('What is the course called?',[],'["Ads", "SEO"]'))];
 assert.deepEqual(questionsAt(all,1,true)[0],{key:'call_1:0',question:'What is the course called?',choices:[],multiple:false,state:'answered',answer:'["Ads", "SEO"]'});
});
