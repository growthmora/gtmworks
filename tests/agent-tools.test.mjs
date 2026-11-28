import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { channelToolSpecTexts, engineReady, runToolCall, toolSpecTexts } from '../lib/agent-tools.mjs';
import { fakeEngine } from './fake-engine.mjs';

const profile='co-10000000000000000000000000000001';
// `answer` is the database's answer to every call.
function harness(/** @type {object} */ engineOverride={},/** @type {object} */ answer={state:'saved',rule:'rule-1'}) {
 const fake=fakeEngine(); const engine={...fake.engineFor({}),...engineOverride}; const rpcs=/** @type {[string,object][]} */([]);
 const db={rpc:async(/** @type {string} */ name,/** @type {object} */ args)=>{ rpcs.push([name,args]); return {data:answer,error:null}; }};
 const call=(/** @type {string} */ name,/** @type {unknown} */ args)=>runToolCall({db,engine,profile,conversation:'conversation-1',run:'run-1'},{id:'call-0',name,arguments:args});
 return {fake,engine,rpcs,call};
}
const asked={name:' Meta Ads ',job:'Runs the Meta ads. ',apps:['Meta Ads Manager',' Canva']};

test('an unknown tool is ignored, and nothing is asked of the Engine or the database',async()=>{
 const {fake,rpcs,call}=harness();
 assert.deepEqual(await call('delete_company',asked),{state:'ignored'});
 assert.deepEqual([fake.agentReads,rpcs],[[],[]]);
});

// #887: making an Agent, asking for one, asking to open one and proposing a change to one are no tool of gtmworks's any
// more. The main Agent makes an Agent with the Engine plugin's own tool (spec #865), so no Run is told of these, and a
// reply that writes a call to one, in any Run, makes nothing: no Agent, no Agent request, no request to open an Agent
// and no change proposal, and neither the Engine nor the database is asked.
test('no Run is offered a tool that makes, asks for or opens an Agent or proposes a change, and a call to one makes nothing',async()=>{
 const gone=['create_agent','request_agent','ask_to_open_agent','propose_change'];
 const offered=[toolSpecTexts(),channelToolSpecTexts([{name:'Writer',job:'Writes.'}])];
 for(const texts of offered) for(const name of gone) assert.ok(!Object.hasOwn(texts,name),`${name} is offered to no Run`);
 for(const texts of offered) for(const text of Object.values(texts)) for(const name of gone) assert.ok(!text.includes(name),`no tool text names ${name}`);
 const {fake,rpcs,call}=harness({},{state:'shown',card:9});
 for(const name of gone) for(const args of [asked,{template:'writer'},{job:'Campaigns and ads'},{change:'model',value:'anthropic/claude-sonnet-5-5',reason:'Faster.'}])
  assert.deepEqual(await call(name,args),{state:'ignored'},`${name} ${JSON.stringify(args)}`);
 const channel=await runToolCall({db:{rpc:async(/** @type {string} */ name,/** @type {object} */ args)=>{ rpcs.push([name,args]); return {data:null,error:null}; }},engine:fake.engineFor({}),profile,channel:{message:17},run:'char:17'},{id:'call_1',name:'create_agent',arguments:asked});
 assert.deepEqual(channel,{state:'ignored'},'nor in a channel Run');
 assert.deepEqual([fake.agentReads,fake.appReads.count,rpcs],[[],0,[]]);
});

test('a save_rule call whose rule does not read is ignored, and nothing is asked of the database',async()=>{
 const {fake,rpcs,call}=harness();
 for(const args of /** @type {unknown[]} */([null,{},{rule:'  '},{rule:7},{rule:'x'.repeat(501)},{rule:'من دلوقتي\u0000'}]))
  assert.deepEqual(await call('save_rule',args),{state:'ignored'},JSON.stringify(args)?.slice(0,60));
 assert.deepEqual([fake.agentReads,rpcs],[[],[]]);
});

test('save_rule asks the database with the trimmed rule, whatever the Engine\'s profile, and answers what it saved',async()=>{
 const {fake,rpcs,call}=harness({},{state:'saved',rule:'rule-1'});
 assert.deepEqual(await call('save_rule',{rule:' من دلوقتي ما تبعتش حاجة للعميل من غير ما أشوفها\n'}),{state:'saved',rule:'rule-1'});
 assert.deepEqual(rpcs,[['agent_save_rule',{conversation:'conversation-1',run:'run-1',call:'call-0',rule:'من دلوقتي ما تبعتش حاجة للعميل من غير ما أشوفها'}]]);
 assert.deepEqual(fake.agentReads,[]);
 await call('save_rule',{rule:'y'.repeat(500)});
 assert.equal(rpcs.length,2);
});

test('suggest_rule reads its rule as save_rule does, asks the database the same, and answers the suggestion it kept',async()=>{
 const {fake,rpcs,call}=harness({},{state:'suggested',rule:'rule-2'});
 for(const args of /** @type {unknown[]} */([null,{},{rule:'  '},{rule:'x'.repeat(501)}])) assert.deepEqual(await call('suggest_rule',args),{state:'ignored'},JSON.stringify(args)?.slice(0,60));
 assert.deepEqual(await call('suggest_rule',{rule:' From now on, no emojis\n'}),{state:'suggested',rule:'rule-2'});
 assert.deepEqual(rpcs,[['agent_save_rule',{conversation:'conversation-1',run:'run-1',call:'call-0',rule:'From now on, no emojis'}]]);
 assert.deepEqual(fake.agentReads,[]);
 const specs=toolSpecTexts();
 assert.deepEqual(JSON.parse(specs.suggest_rule).parameters,JSON.parse(specs.save_rule).parameters,'the model gives the same argument to either');
 assert.match(JSON.parse(specs.suggest_rule).description,/suggestion for the whole team/);
});

// The version a Contributor's new run is offered (review of #340): the rule waits for an OK before it reaches the Agent.
test('suggest_team_rule keeps a rule as suggest_rule does, and says it reaches the Agent only once approved',async()=>{
 const {rpcs,call}=harness({},{state:'suggested',rule:'rule-3'});
 assert.deepEqual(await call('suggest_team_rule',{rule:' From now on, no emojis\n'}),{state:'suggested',rule:'rule-3'});
 assert.deepEqual(rpcs,[['agent_save_rule',{conversation:'conversation-1',run:'run-1',call:'call-0',rule:'From now on, no emojis'}]]);
 const specs=toolSpecTexts();
 assert.deepEqual(JSON.parse(specs.suggest_team_rule).parameters,JSON.parse(specs.suggest_rule).parameters);
 const {description}=JSON.parse(specs.suggest_team_rule);
 assert.match(description,/suggestion for the whole team/);
 assert.match(description,/once one of them approves it/);
 assert.doesNotMatch(description,/at once/,'it never says the rule reaches the teller before it is approved');
});

test('show_draft asks the database to show the draft as the model wrote it, trimmed and without NUL or a lone surrogate, and the Engine is not asked',async()=>{
 const {fake,rpcs,call}=harness({},{state:'shown',card:42});
 for(const args of /** @type {unknown[]} */([null,'Campaign plan',{title:'Plan',line:'Draft',rows:'Goal'}])) assert.deepEqual(await call('show_draft',args),{state:'ignored'},JSON.stringify(args));
 assert.deepEqual(await call('show_draft',{title:' خطة الحملة ',line:'مسودة · Meta Ads\n',rows:[{label:' الهدف',value:'ليدز على واتساب '}]}),{state:'shown',card:42});
 await call('show_draft',{title:'Plan\u0000',line:'Draft',rows:[{label:'Goal'},'Budget',{label:'Bud\u0000get',value:7}]});
 await call('show_draft',{line:'Draft'});
 await call('show_draft',{title:'Plan \ud83d',line:'Draft 🚀',rows:[{label:'Goal',value:'\ude80 leads'}]});
 const sent=(/** @type {string|null} */ title,/** @type {object} */ content)=>['agent_show_card',{conversation:'conversation-1',run:'run-1',call:'call-0',kind:'draft',title,content}];
 assert.deepEqual(rpcs,[sent('خطة الحملة',{line:'مسودة · Meta Ads',rows:[{label:'الهدف',value:'ليدز على واتساب'}]}),
  sent(null,{line:'Draft',rows:[{label:'Goal',value:null},{label:null,value:null},{label:null,value:null}]}),sent(null,{line:'Draft',rows:[]}),
  sent(null,{line:'Draft 🚀',rows:[{label:'Goal',value:null}]})]);
 assert.deepEqual(fake.agentReads,[]);
});

// #137: as show_draft's, and a verdict reaches the database only as the model's true or false; a review with no texts or no
// decision still goes to the database, which alone refuses it.
test('show_review asks the database to show the review as the model wrote it, trimmed, with each verdict only when it is true or false, and the Engine is not asked',async()=>{
 const {fake,rpcs,call}=harness({},{state:'shown',card:43});
 for(const args of /** @type {unknown[]} */([null,'Review'])) assert.deepEqual(await call('show_review',args),{state:'ignored'},JSON.stringify(args));
 assert.deepEqual(await call('show_review',{title:' مراجعة نصوص إعلانات ديسمبر ',line:'3 نصوص · Meta Ads\n',items:[{text:' أضمن طريق لأول وظيفة محاسبة',fine:false,note:'«أضمن» وعد مقدرش نثبته. '}],decision:' 2 جاهزين'}),{state:'shown',card:43});
 await call('show_review',{title:'Review',line:'Texts',items:[{text:'Hook',fine:'true',note:'Fine'},{text:'Hook\u0000',fine:1,note:7},'Hook',{text:'Hook',fine:true,note:'Fine \ud83d'}],decision:'Done'});
 await call('show_review',{title:'Review',line:'Texts',items:'Hook',decision:'Done'});
 await call('show_review',{title:'Review',line:'Texts',items:[{text:'Hook',fine:true,note:'Fine'}]});
 const sent=(/** @type {string|null} */ title,/** @type {object} */ content)=>['agent_show_card',{conversation:'conversation-1',run:'run-1',call:'call-0',kind:'review',title,content}];
 assert.deepEqual(rpcs,[sent('مراجعة نصوص إعلانات ديسمبر',{line:'3 نصوص · Meta Ads',items:[{text:'أضمن طريق لأول وظيفة محاسبة',fine:false,note:'«أضمن» وعد مقدرش نثبته.'}],decision:'2 جاهزين'}),
  sent('Review',{line:'Texts',items:[{text:'Hook',fine:null,note:'Fine'},{text:null,fine:null,note:null},{text:null,fine:null,note:null},{text:'Hook',fine:true,note:null}],decision:'Done'}),
  sent('Review',{line:'Texts',items:null,decision:'Done'}),sent('Review',{line:'Texts',items:[{text:'Hook',fine:true,note:'Fine'}],decision:null})]);
 assert.deepEqual(fake.agentReads,[]);
});

// #139: as show_draft's, and an address or a note left out (null, or blank as models often send it) stays out, and a note that cannot be kept (not a string, or holding NUL) is dropped and one over its limit cut, so the step still reaches its person of the card, while one given goes to the
// database as read, so an address that is not https, or not a string, is refused there rather than dropped.
test('hand_over asks the database to show the handed step as the model wrote it, trimmed, with an address or note only when given (a blank one is not given), a note that cannot be kept dropped or cut, and the Engine is not asked',async()=>{
 const {fake,rpcs,call}=harness({},{state:'shown',card:44});
 for(const args of /** @type {unknown[]} */([null,'Publish',{title:'Publish',line:'Ready',app:'WordPress',rows:'Title'}])) assert.deepEqual(await call('hand_over',args),{state:'ignored'},JSON.stringify(args));
 assert.deepEqual(await call('hand_over',{title:' انشر المقال ',line:'المسودة جاهزة\n',app:' WordPress',rows:[{label:' العنوان',value:'إزاي تبدأ في المحاسبة '}],url:' https://rslearning.example/wp-admin/post.php?post=812 ',note:'هتابع ترتيبه. '}),{state:'shown',card:44});
 await call('hand_over',{title:'Pay',line:'Ready',app:'Stripe',url:null,note:null});
 await call('hand_over',{line:'Ready',app:'WordPress',url:'http://example.com/draft'});
 await call('hand_over',{title:'Publish',line:'Ready',app:'WordPress',url:7,note:'Done\u0000'});
 await call('hand_over',{title:'Send',line:'Ready',app:'Klaviyo',url:'',note:'  '});
 await call('hand_over',{title:'Pay',line:'Ready',app:'Stripe',note:'n'.repeat(250)});
 await call('hand_over',{title:'Pay',line:'Ready',app:'Stripe',note:5});
 const sent=(/** @type {string|null} */ title,/** @type {object} */ content)=>['agent_show_card',{conversation:'conversation-1',run:'run-1',call:'call-0',kind:'hand',title,content}];
 assert.deepEqual(rpcs,[sent('انشر المقال',{app:'WordPress',line:'المسودة جاهزة',rows:[{label:'العنوان',value:'إزاي تبدأ في المحاسبة'}],url:'https://rslearning.example/wp-admin/post.php?post=812',note:'هتابع ترتيبه.'}),
  sent('Pay',{app:'Stripe',line:'Ready',rows:[]}),sent(null,{app:'WordPress',line:'Ready',rows:[],url:'http://example.com/draft'}),
  sent('Publish',{app:'WordPress',line:'Ready',rows:[],url:null}),sent('Send',{app:'Klaviyo',line:'Ready',rows:[]}),
  sent('Pay',{app:'Stripe',line:'Ready',rows:[],note:`${'n'.repeat(239)}…`}),sent('Pay',{app:'Stripe',line:'Ready',rows:[]})]);
 assert.deepEqual(fake.agentReads,[]);
 assert.match(JSON.parse(toolSpecTexts().hand_over).description,/do themselves.*Done it.*approves, publishes and spends nothing/s);
});

// #714: a step the Agent stopped at on its own Screen is handed over with `screen` true, which the card keeps, so its
// second button opens that Screen. Only the model's true sets it. A channel has no one person to open a Screen for: its
// tool has no such flag, and a call that sends one anyway keeps none.
test('hand_over keeps "on my screen" only for the model\'s true, and a channel\'s handed step never keeps it',async()=>{
 const {rpcs,call}=harness({},{state:'shown',card:44});
 await call('hand_over',{title:'Publish the campaign',line:'Ready in Meta Ads Manager',app:'Meta Ads',screen:true});
 await call('hand_over',{title:'Publish',line:'Ready',app:'WordPress',screen:false});
 await call('hand_over',{title:'Publish',line:'Ready',app:'WordPress',screen:'true'});
 const sent=(/** @type {string} */ title,/** @type {object} */ content)=>['agent_show_card',{conversation:'conversation-1',run:'run-1',call:'call-0',kind:'hand',title,content}];
 assert.deepEqual(rpcs,[sent('Publish the campaign',{app:'Meta Ads',line:'Ready in Meta Ads Manager',rows:[],screen:true}),
  sent('Publish',{app:'WordPress',line:'Ready',rows:[]}),sent('Publish',{app:'WordPress',line:'Ready',rows:[]})]);
 const spec=JSON.parse(toolSpecTexts().hand_over);
 assert.equal(spec.parameters.properties.screen.type,'boolean');
 assert.match(spec.parameters.properties.screen.description,/your own screen/);
 const channel=JSON.parse(channelToolSpecTexts([]).hand_over);
 assert.equal(channel.parameters.properties.screen,undefined);
 assert.doesNotMatch(channel.description,/screen/i);
 const posted=/** @type {[string,object][]} */([]);
 const db={rpc:async(/** @type {string} */ name,/** @type {object} */ args)=>{ posted.push([name,args]); return {data:{state:'shown',card:12},error:null}; }};
 await runToolCall({db,engine:fakeEngine().engineFor({}),profile,channel:{message:17},run:'char:17'},{id:'call_1',name:'hand_over',arguments:{title:'Publish',line:'Ready',app:'WordPress',screen:true}});
 assert.deepEqual(posted,[['channel_show_card',{message:17,run:'char:17',call:'call_1',kind:'hand',title:'Publish',content:{app:'WordPress',line:'Ready',rows:[]}}]]);
});

// #714: the step on the Screen is the button the Agent stopped at, such as "Publish", which the card keeps beside its
// title for the Screen's line, banner and toast. It is kept only with "on my screen", and a channel keeps neither.
test('hand_over keeps the button the Agent stopped at on its screen, and only with "on my screen"',async()=>{
 const {rpcs,call}=harness({},{state:'shown',card:45});
 await call('hand_over',{title:'Publish the campaign',line:'Ready',app:'Meta Ads',screen:true,step:'Publish'});
 await call('hand_over',{title:'Publish',line:'Ready',app:'WordPress',step:'Publish'});
 await call('hand_over',{title:'Pay',line:'Ready',app:'Stripe',screen:true,step:'   '});
 await call('hand_over',{title:'Pay',line:'Ready',app:'Stripe',screen:true,step:'P'.repeat(41)});
 const sent=(/** @type {string} */ title,/** @type {object} */ content)=>['agent_show_card',{conversation:'conversation-1',run:'run-1',call:'call-0',kind:'hand',title,content}];
 assert.deepEqual(rpcs,[sent('Publish the campaign',{app:'Meta Ads',line:'Ready',rows:[],screen:true,step:'Publish'}),
  sent('Publish',{app:'WordPress',line:'Ready',rows:[]}),sent('Pay',{app:'Stripe',line:'Ready',rows:[],screen:true}),
  sent('Pay',{app:'Stripe',line:'Ready',rows:[],screen:true,step:`${'P'.repeat(39)}…`})]);
 const spec=JSON.parse(toolSpecTexts().hand_over);
 assert.equal(spec.parameters.properties.step.type,'string');
 assert.match(spec.parameters.properties.step.description,/button/);
 // gtmworks does not hold the Agent still: the description promises nothing of the kind.
 assert.doesNotMatch(spec.parameters.properties.screen.description,/hold still/);
 const channel=JSON.parse(channelToolSpecTexts([]).hand_over);
 assert.equal(channel.parameters.properties.step,undefined);
 const posted=/** @type {[string,object][]} */([]);
 const db={rpc:async(/** @type {string} */ name,/** @type {object} */ args)=>{ posted.push([name,args]); return {data:{state:'shown',card:12},error:null}; }};
 await runToolCall({db,engine:fakeEngine().engineFor({}),profile,channel:{message:17},run:'char:17'},{id:'call_1',name:'hand_over',arguments:{title:'Publish',line:'Ready',app:'WordPress',screen:true,step:'Publish'}});
 assert.deepEqual(posted,[['channel_show_card',{message:17,run:'char:17',call:'call_1',kind:'hand',title:'Publish',content:{app:'WordPress',line:'Ready',rows:[]}}]]);
});

// #203: an Agent asks its person for an app on gtmworks's list that its own profile does not have connected. The Engine is
// asked for the Run's profile's apps, and only a listed app that is not connected there reaches the database; an unknown
// app, or one already connected, shows nothing, and an Engine that does not answer leaves the run open for a retry.
test('ask_for_app shows a card only for a listed app not connected in the Run\'s profile, with the reason trimmed, and leaves the run open while the Engine does not answer',async()=>{
 const {fake,rpcs,call}=harness({},{state:'shown',card:45});
 fake.settings.apps={notion:'connected',canva:'off',klaviyo:'attention'};
 for(const args of /** @type {unknown[]} */([null,'canva',{app:'ga4',reason:'Needed for sales'},{app:'toString',reason:'x'},{app:'canva'},{app:'canva',reason:7},{app:'canva',reason:'x'.repeat(201)},{app:'canva',reason:'Need\u0000it'}]))
  assert.deepEqual(await call('ask_for_app',args),{state:'ignored'},JSON.stringify(args));
 assert.deepEqual(rpcs,[],'nothing is asked of the database for an app off the list or a reason that cannot be kept');
 assert.deepEqual(await call('ask_for_app',{app:'notion',reason:'To read the briefs'}),{state:'ignored'},'one already connected for this Agent');
 assert.deepEqual(await call('ask_for_app',{app:'canva',reason:' محتاجه عشان أجيب التصميمات. '}),{state:'shown',card:45});
 await call('ask_for_app',{app:'klaviyo',reason:'The sign-in stopped working.'});
 fake.settings.apps={};
 assert.deepEqual(await call('ask_for_app',{app:'canva',reason:'x'}),{state:'ignored'},'an app the Engine does not offer this profile');
 fake.settings.apps='unreachable';
 assert.deepEqual(await call('ask_for_app',{app:'canva',reason:'x'}),{state:'engineUnreachable'});
 fake.settings.apps='refused';
 assert.deepEqual(await call('ask_for_app',{app:'canva',reason:'x'}),{state:'ignored'},'an Engine with no apps of its own for this profile');
 const sent=(/** @type {string} */ title,/** @type {object} */ content)=>['agent_show_card',{conversation:'conversation-1',run:'run-1',call:'call-0',kind:'connect',title,content}];
 assert.deepEqual(rpcs,[sent('Canva',{app:'canva',reason:'محتاجه عشان أجيب التصميمات.'}),sent('Klaviyo',{app:'klaviyo',reason:'The sign-in stopped working.'})]);
 assert.equal(fake.appReads.count,6,'the Engine is asked only once a call reads');
 const spec=JSON.parse(toolSpecTexts().ask_for_app);
 assert.equal(spec.parameters.properties.app.enum.length,86,'every catalogue app and ready-made server, never the form');
 for(const key of ['klaviyo','canva','notion','airtable','gamma','amplitude','mixpanel','meta-ads','hugging_face']) assert.ok(spec.parameters.properties.app.enum.includes(key),key);
 assert.ok(!spec.parameters.properties.app.enum.includes('own'));
 assert.equal(spec.parameters.properties.reason.maxLength,200);
 assert.match(spec.description,/connects it.*approves, publishes and spends nothing/s);
});

test('an Engine is ready for a new Agent only when it has the Company\'s profile ready',async()=>{
 const {fake,engine}=harness();
 assert.equal(await engineReady(engine,profile),'engineNotReady');
 await engine.createAgent({name:profile,instructions:''});
 assert.equal(await engineReady(engine,profile),'ready');
 assert.equal(await engineReady({...engine,readAgent:async()=>({state:'unreachable',agent:null})},profile),'engineUnreachable');
 assert.deepEqual(fake.agentReads,[profile,profile]);
});

// A run pinned before this version resends its pinned text, and Hermes refuses another body under the same key.
test('the tool texts a run may already be pinned with stay byte for byte as they were',()=>{
 const sha=(/** @type {string} */ value)=>createHash('sha256').update(value).digest('hex');
 const specs=toolSpecTexts();
 assert.deepEqual({save_rule:sha(specs.save_rule),suggest_rule:sha(specs.suggest_rule)},{
  save_rule:'57d671d0e25a566996b232a7502f7b5701de124fde7d637072b73d0148797093',
  suggest_rule:'b968872c1d39b12cceba952c080a66432d778dba12b77f1e155c032495a3ac2c',
 });
 assert.equal(sha(specs.show_draft),'14f3e489f8903145db328693857952e95f34678a9071a2b50a48f1180ff4754c','show_draft (#136)');
 assert.equal(sha(specs.show_review),'5370ac820042bd31ca7cb07dc9a1b7e7002a9e43427ed9ebb33fd6fd926dc9e1','show_review (#137)');
 // #714 gave it the optional "on my screen" with the button it stopped at, and the step the Agent wants its person to
 // do (ADR 0020): a Run pinned before keeps the earlier text in the database (pin_run) and resends that.
 assert.equal(sha(specs.hand_over),'956edb77ac1606c8255785557f3533e6cb386a9bd7012ba5de70e42eb7d34f4d','hand_over (#139, #714)');
});

// #148: a channel Run's card calls are kept against its channel message, not a Conversation, so the channel reads them
// under the Agent's reply.
test('a channel Run\'s draft and review calls are shown to the database for its message, and the Engine is not asked',async()=>{
 const fake=fakeEngine(); const rpcs=/** @type {[string,object][]} */([]);
 const db={rpc:async(/** @type {string} */ name,/** @type {object} */ args)=>{ rpcs.push([name,args]); return {data:{state:'shown',card:12},error:null}; }};
 const call=(/** @type {string} */ name,/** @type {unknown} */ args,/** @type {string} */ id='call_1')=>runToolCall({db,engine:fake.engineFor({}),profile:'profile-a',channel:{message:17},run:'char:17'},
  {id,name,arguments:args});
 assert.deepEqual(await call('show_draft',{title:'Plan',line:'Draft · Meta Ads',rows:[{label:'Goal',value:'Leads'}]}),{state:'shown',card:12});
 assert.deepEqual(await call('show_review',{title:'Review',line:'3 texts',items:[{text:'A',fine:true,note:'Fine'}],decision:'Ready'},'call_2'),{state:'shown',card:12});
 assert.deepEqual(rpcs,[
  ['channel_show_card',{message:17,run:'char:17',call:'call_1',kind:'draft',title:'Plan',content:{line:'Draft · Meta Ads',rows:[{label:'Goal',value:'Leads'}]}}],
  ['channel_show_card',{message:17,run:'char:17',call:'call_2',kind:'review',title:'Review',content:{line:'3 texts',items:[{text:'A',fine:true,note:'Fine'}],decision:'Ready'}}],
 ]);
 assert.deepEqual(fake.agentReads,[]);
});
