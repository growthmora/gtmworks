import { test } from 'node:test';
import assert from 'node:assert/strict';
import { agentsAnswering } from '../lib/agents-answering.mjs';

// #2705: Settings › Providers says first whether the Agents can answer, from the Engine's own state: each Agent's model
// and Fallback (its profile), each account's switch and whether its pool found it out (the credential pool), and when a
// provider whose every account is out is back (its model list).
const lead={id:'a1',name:'Lead',model:'anthropic/claude-opus-4-6',fallback:{model:null}};
const ads={id:'a2',name:'Ads',model:'anthropic/claude-sonnet-4-6',fallback:{model:null}};
const coder={id:'a3',name:'Coder',model:'opencode-go/qwen3-coder',fallback:{model:null}};
const claude={provider:'anthropic',on:true,out:false};
const go={provider:'opencode-go',on:true,out:false};
const codex={provider:'openai-codex',on:true,out:false};
const known=['anthropic','openai-codex','opencode-go','openrouter'];
const options=[{provider:'anthropic',providerName:'Anthropic',model:'claude-opus-4-6'},{provider:'openai-codex',providerName:'ChatGPT',model:'gpt-5'},
 {provider:'opencode-go',providerName:'OpenCode Go',model:'qwen3-coder'}];
const back='2026-12-13T19:40:00.000Z';

test('every Agent answering on a working account is "all answer", each on its own model', () => {
 const read=agentsAnswering({agents:[lead,coder],accounts:[claude,go],known,limits:{},options});
 assert.equal(read.state,'all');
 assert.deepEqual(read.agents.map(row=>[row.id,row.state,row.model]),[['a1','answering','anthropic/claude-opus-4-6'],['a3','answering','opencode-go/qwen3-coder']]);
});

test('an Agent on an account that hit its limit, with no Fallback, is stopped until the reset, and comes first', () => {
 const read=agentsAnswering({agents:[coder,lead,ads],accounts:[{...claude,out:true},go,codex],known,limits:{anthropic:back},options});
 assert.equal(read.state,'stopped');
 assert.equal(read.count,2);
 assert.equal(read.provider,'anthropic');
 assert.equal(read.reason,'limit');
 assert.equal(read.until,back);
 assert.deepEqual(read.agents.map(row=>[row.id,row.state]),[['a1','stopped'],['a2','stopped'],['a3','answering']]);
 assert.equal(read.agents[0].until,back);
 assert.equal(read.noFallback,true);
 // The model to continue on: one of another account that works, the one a working Agent already runs on first.
 assert.deepEqual(read.suggestion,{provider:'opencode-go',providerName:'OpenCode Go',model:'qwen3-coder'});
});

test('the limit is said from the pool alone when the Engine names no reset time', () => {
 const read=agentsAnswering({agents:[lead],accounts:[{...claude,out:true}],known,limits:{},options});
 assert.equal(read.state,'stopped');
 assert.equal(read.reason,'limit');
 assert.equal(read.until,null);
 assert.equal(read.suggestion,null,'no other account works: nothing to continue on');
});

test('a second account of the same kind that still works keeps the Agents answering', () => {
 const read=agentsAnswering({agents:[lead],accounts:[{...claude,out:true},claude],known,limits:{},options});
 assert.equal(read.state,'all');
});

test('an account switched off, or removed, stops the Agents on it, and says which', () => {
 const off=agentsAnswering({agents:[lead],accounts:[{...claude,on:false},go],known,limits:{},options});
 assert.equal(off.state,'stopped'); assert.equal(off.reason,'off'); assert.equal(off.until,null);
 const removed=agentsAnswering({agents:[lead],accounts:[go],known,limits:{},options});
 assert.equal(removed.state,'stopped'); assert.equal(removed.reason,'removed');
 // A provider gtmworks does not connect (a model the Engine reaches some other way) is not said to be removed.
 const elsewhere=agentsAnswering({agents:[{...lead,model:'custom/local-llm'}],accounts:[go],known,limits:{},options});
 assert.equal(elsewhere.state,'all');
});

test('Agents that continue on their Fallback model answer "for now", on a working account', () => {
 const fallback={model:'openai-codex/gpt-5'};
 const read=agentsAnswering({agents:[{...lead,fallback},{...ads,fallback},coder],accounts:[{...claude,out:true},go,codex],known,limits:{anthropic:back},options});
 assert.equal(read.state,'fallback');
 assert.equal(read.count,2);
 assert.equal(read.fallback,'openai-codex/gpt-5');
 assert.equal(read.provider,'anthropic');
 assert.equal(read.until,back);
 assert.deepEqual(read.agents.map(row=>[row.id,row.state,row.model]),[['a1','fallback','openai-codex/gpt-5'],['a2','fallback','openai-codex/gpt-5'],['a3','answering','opencode-go/qwen3-coder']]);
 // The Engine walks a chain past an entry whose provider is out: the first entry that works is where the Agent answers.
 const chain=agentsAnswering({agents:[{...lead,fallback:{model:'anthropic/claude-sonnet-4-6, openai-codex/gpt-5'}}],accounts:[{...claude,out:true},codex],known,limits:{},options});
 assert.equal(chain.state,'fallback');
 assert.deepEqual(chain.agents.map(row=>[row.state,row.model]),[['fallback','openai-codex/gpt-5']]);
 // A Fallback on an account that is out too does not keep the Agent answering, nor does a chain every entry of which is out.
 const both=agentsAnswering({agents:[{...lead,fallback:{model:'anthropic/claude-sonnet-4-6, openai-codex/gpt-5'}}],accounts:[{...claude,out:true},{...codex,out:true}],known,limits:{},options});
 assert.equal(both.state,'stopped');
 // It has a Fallback model, so it is not said to have none to continue on.
 assert.equal(both.noFallback,false);
 // An entry not known, with none that works, is "not sure".
 const unsure=agentsAnswering({agents:[{...lead,fallback:{model:'anthropic/claude-sonnet-4-6, openai-codex/gpt-5'}}],accounts:[{...claude,out:true},{...codex,out:null}],known,limits:{},options});
 assert.equal(unsure.state,'unknown');
 // Agents on different Fallback models: the line counts those on the model most of them answer on, each row names its own.
 const apart=agentsAnswering({agents:[{...lead,fallback:{model:'openai-codex/gpt-5'}},{...ads,fallback:{model:'opencode-go/qwen3-coder'}},{...lead,id:'a4',name:'Writer',fallback:{model:'openai-codex/gpt-5'}}],
  accounts:[{...claude,out:true},go,codex],known,limits:{},options});
 assert.equal(apart.state,'fallback');
 assert.equal(apart.fallback,'openai-codex/gpt-5');
 assert.equal(apart.count,2);
 assert.deepEqual(apart.agents.map(row=>[row.id,row.model]),[['a1','openai-codex/gpt-5'],['a2','opencode-go/qwen3-coder'],['a4','openai-codex/gpt-5']]);
});

test('an account whose state could not be read is "not sure", never answering or stopped', () => {
 const unread=agentsAnswering({agents:[lead,coder],accounts:null,known,limits:null,options:null});
 assert.equal(unread.state,'unknown');
 assert.deepEqual(unread.agents.map(row=>row.state),['unsure','unsure']);
 assert.deepEqual(unread.unsure,['Lead','Coder']);
 const pool=agentsAnswering({agents:[lead,coder],accounts:[{...claude,out:null},go],known,limits:{},options});
 assert.equal(pool.state,'unknown');
 assert.deepEqual(pool.agents.map(row=>[row.id,row.state]),[['a1','unsure'],['a3','answering']]);
 // An Agent out of quota whose Fallback could not be read may or may not continue.
 const fallbackUnread=agentsAnswering({agents:[{...lead,fallback:null}],accounts:[{...claude,out:true}],known,limits:{},options});
 assert.equal(fallbackUnread.state,'unknown');
 // A stopped Agent is said before one that is not sure.
 const mixed=agentsAnswering({agents:[{...coder,fallback:null},lead],accounts:[{...claude,out:true},{...go,out:null}],known,limits:{},options});
 assert.equal(mixed.state,'stopped');
 assert.deepEqual(mixed.agents.map(row=>row.state),['stopped','unsure']);
});

test('an Agent with no model yet is stopped for want of one once the accounts are read, and not sure before', () => {
 const none={...lead,model:null};
 const read=agentsAnswering({agents:[none,coder],accounts:[go],known,limits:{},options});
 assert.equal(read.state,'stopped');
 assert.equal(read.reason,'none');
 assert.equal(read.provider,null);
 assert.deepEqual(read.agents.map(row=>[row.id,row.state]),[['a1','stopped'],['a3','answering']]);
 assert.equal(agentsAnswering({agents:[none],accounts:null,known,limits:{},options}).state,'unknown');
});

// #3406: a key is each Agent's own copy, and the Engine marks it out only in the pool of the profile whose run hit the
// limit, so an Agent given its own pool's answer is judged on its key from it alone.
test('an Agent whose own pool found the key out is stopped until its reset, while one whose pool was not hit answers', () => {
 const until='2026-12-18T08:00:00.000Z';
 const key={...go,out:true,key:true};
 const read=agentsAnswering({agents:[{...coder,keysOut:{'opencode-go':until}},{...coder,id:'a4',name:'Watch',keysOut:{}}],accounts:[key],known,limits:{},options});
 assert.deepEqual([read.state,read.count,read.provider,read.reason,read.until],['stopped',1,'opencode-go','limit',until]);
 assert.deepEqual(read.agents.map(row=>[row.id,row.state,row.until]),[['a3','stopped',until],['a4','answering',null]]);
 // Its own pool unread is "not sure", never answering; a subscription is never judged from an Agent's pool.
 const unread=agentsAnswering({agents:[{...coder,keysOut:null},{...lead,keysOut:null}],accounts:[key,claude],known,limits:{},options});
 assert.deepEqual(unread.agents.map(row=>[row.id,row.state]),[['a3','unsure'],['a1','answering']]);
 // Its Fallback on another key is judged from the same pool.
 const chained=agentsAnswering({agents:[{...lead,model:'opencode-go/qwen3-coder',fallback:{model:'openrouter/kimi'},keysOut:{'opencode-go':null,openrouter:null}}],
  accounts:[key,{provider:'openrouter',on:true,out:false,key:true}],known,limits:{},options});
 assert.deepEqual([chained.state,chained.agents[0].state,chained.until],['stopped','stopped',null]);
});

// #3431: the model to continue the stopped Agents on is judged by their own pools, not the Company-wide state: a key out
// for another Agent is still offered to a stopped Agent whose own copy of it works.
test('the model to continue on is one whose key works in the stopped Agents\' own pools', () => {
 const until='2026-12-18T08:00:00.000Z';
 const router={provider:'openrouter',on:true,out:true,key:true};
 const routerOption={provider:'openrouter',providerName:'OpenRouter',model:'moonshotai/kimi-k2'};
 // Lead is stopped on Anthropic; its own pool marks nothing of OpenRouter, while Coder's found the OpenRouter key out.
 const read=agentsAnswering({agents:[{...lead,keysOut:{}},{...coder,model:'opencode-go/qwen3-coder',keysOut:{openrouter:until}}],
  accounts:[{...claude,out:true},router,go],known,limits:{anthropic:back},options:[routerOption]});
 assert.equal(read.state,'stopped');
 assert.deepEqual(read.agents.map(row=>[row.id,row.state]),[['a1','stopped'],['a3','answering']]);
 assert.deepEqual(read.suggestion,routerOption);
 // A key out in the stopped Agent's own pool is not offered.
 const own=agentsAnswering({agents:[{...lead,keysOut:{openrouter:until}}],accounts:[{...claude,out:true},router],known,limits:{anthropic:back},options:[routerOption]});
 assert.equal(own.suggestion,null);
});

// #3430: the Engine cools one model of a provider on every usable entry (its model list's `limit: {scope: "models"}`,
// credential_pool_model_cooldowns.py limit_state), read into the Agent's own `keysOut` as `provider/model`. An Agent on
// that model is stopped until the reset, or answers on its Fallback; another model of the same key still answers.
test('an Agent whose own model the Engine cooled on every key is stopped until that reset, not answering', () => {
 const until='2026-12-15T06:00:00.000Z';
 const key={...go,out:true,key:true};
 const cooled={'opencode-go/qwen3-coder':until};
 const read=agentsAnswering({agents:[{...coder,keysOut:cooled},{...coder,id:'a4',name:'Watch',model:'opencode-go/glm-5',keysOut:cooled}],accounts:[key],known,limits:{},options});
 assert.deepEqual([read.state,read.count,read.provider,read.reason,read.until],['stopped',1,'opencode-go','limit',until]);
 assert.deepEqual(read.agents.map(row=>[row.id,row.state,row.until]),[['a3','stopped',until],['a4','answering',null]]);
 // Its Fallback on the same key, a model not cooled, keeps it answering; a Fallback model also cooled does not.
 const moved=agentsAnswering({agents:[{...coder,fallback:{model:'opencode-go/glm-5'},keysOut:cooled}],accounts:[key],known,limits:{},options});
 assert.deepEqual([moved.state,moved.agents[0].model,moved.until],['fallback','opencode-go/glm-5',until]);
 const both=agentsAnswering({agents:[{...coder,fallback:{model:'opencode-go/glm-5'},keysOut:{...cooled,'opencode-go/glm-5':until}}],accounts:[key],known,limits:{},options});
 assert.deepEqual([both.state,both.agents[0].state],['stopped','stopped']);
});

// #3435 review: the model to continue on may be another model of the same key when only the stopped Agent's model is
// cooled, and it is judged for every Agent the Company's Fallback reaches now (stopped, or answering on its Fallback),
// as Continue writes it to each of them.
test('the model to continue on may be on the cooled model\'s own key, and works for every Agent on its Fallback too', () => {
 const until='2026-12-15T06:00:00.000Z';
 const glm={provider:'opencode-go',providerName:'OpenCode Go',model:'glm-5'};
 const router={provider:'openrouter',providerName:'OpenRouter',model:'moonshotai/kimi-k2'};
 const key={...go,out:true,key:true}; const routerKey={provider:'openrouter',on:true,out:true,key:true};
 const read=agentsAnswering({agents:[{...coder,keysOut:{'opencode-go/qwen3-coder':until}}],accounts:[key],known,limits:{},options:[glm]});
 assert.equal(read.state,'stopped');
 assert.deepEqual(read.suggestion,glm);
 // Ads answers on its Fallback (Anthropic is at its limit for it) and its own pool found the OpenRouter key out: Continue
 // would move Ads to OpenRouter too, so OpenRouter is not offered, though it works for Coder.
 const fallbackRead=agentsAnswering({agents:[{...coder,keysOut:{'opencode-go':until}},{...ads,fallback:{model:'openai-codex/gpt-5'},keysOut:{openrouter:until}}],
  accounts:[{...claude,out:true},key,routerKey,codex],known,limits:{anthropic:back},options:[router]});
 assert.deepEqual(fallbackRead.agents.map(row=>[row.id,row.state]),[['a3','stopped'],['a2','fallback']]);
 assert.equal(fallbackRead.suggestion,null,'OpenRouter is out for Ads, which answers on its Fallback now');
});

// #3442 review: Continue writes the model to every Agent, so it never replaces a Fallback an Agent can use with one known
// out for that Agent (its own pool cooled it, or its key is at its limit there), whether that Agent is not sure or
// answering on its own model. An Agent with no Fallback it can use loses nothing, so it holds the line back no more than
// a state only unknown does.
test('the model to continue on never replaces a Fallback an Agent can use with one known out for it', () => {
 const until='2026-12-15T06:00:00.000Z';
 const glm={provider:'opencode-go',providerName:'OpenCode Go',model:'glm-5'};
 const key={...go,out:true,key:true};
 const stoppedCoder={...coder,keysOut:{'opencode-go/qwen3-coder':until}};
 const onCodex={model:'openai-codex/gpt-5'};
 // Ads answers on its own model, its Fallback on ChatGPT works, and its own pool cooled glm-5.
 const answering=agentsAnswering({agents:[stoppedCoder,{...ads,fallback:onCodex,keysOut:{'opencode-go/glm-5':until}}],accounts:[key,claude,codex],known,limits:{},options:[glm]});
 assert.deepEqual(answering.agents.map(row=>[row.id,row.state]),[['a3','stopped'],['a2','answering']]);
 assert.equal(answering.suggestion,null);
 // Ads is not sure (its own key's state unread), with the same Fallback and the same cooled model.
 const deepseek={provider:'deepseek',on:true,out:null};
 const unsure=agentsAnswering({agents:[stoppedCoder,{...ads,model:'deepseek/v4',fallback:onCodex,keysOut:{'opencode-go/glm-5':until}}],
  accounts:[key,deepseek,codex],known:[...known,'deepseek'],limits:{},options:[glm]});
 assert.deepEqual(unsure.agents.map(row=>[row.id,row.state]),[['a3','stopped'],['a2','unsure']]);
 assert.equal(unsure.suggestion,null);
 // With no Fallback to lose, or with glm-5 only unknown for it, Ads holds nothing back.
 const none=agentsAnswering({agents:[stoppedCoder,{...ads,keysOut:{'opencode-go/glm-5':until}}],accounts:[key,claude],known,limits:{},options:[glm]});
 assert.deepEqual(none.suggestion,glm);
 const unknown=agentsAnswering({agents:[stoppedCoder,{...ads,model:'deepseek/v4',fallback:onCodex,keysOut:null}],accounts:[key,deepseek,codex],known:[...known,'deepseek'],limits:{},options:[glm]});
 assert.deepEqual(unknown.suggestion,glm);
});

// #3443: Continue writes the model it offers as every Agent's Fallback (app/settings-providers-status.tsx, the Company's
// fallback write). An Agent answering on its own Fallback needs it now, so a model cooled in its own pool is not offered:
// Continue would move it from a Fallback that works onto one that does not. An Agent whose own pool could not be read and
// that needs nothing now does not hide Continue (#3442's rule).
test('the model to continue on is not one cooled for an Agent answering on its own Fallback', () => {
 const until='2026-12-18T08:00:00.000Z';
 const key={...go,out:false,key:true};
 const goOption={provider:'opencode-go',providerName:'OpenCode Go',model:'qwen3-coder'};
 const codexOption={provider:'openai-codex',providerName:'ChatGPT',model:'gpt-5'};
 // Lead is stopped on Anthropic. Ads answers on its own Fallback (ChatGPT), and its own pool cooled the Go model.
 const agents=[{...lead,keysOut:{}},{...ads,fallback:{model:'openai-codex/gpt-5'},keysOut:{'opencode-go/qwen3-coder':until}}];
 const read=agentsAnswering({agents,accounts:[{...claude,out:true},key,codex],known,limits:{anthropic:back},options:[goOption,codexOption]});
 assert.deepEqual(read.agents.map(row=>[row.id,row.state]),[['a1','stopped'],['a2','fallback']]);
 assert.deepEqual(read.suggestion,codexOption,'the cooled model would stop Ads: the one that works for both is offered');
 // No model works for both: nothing to continue on.
 const none=agentsAnswering({agents,accounts:[{...claude,out:true},key,codex],known,limits:{anthropic:back},options:[goOption]});
 assert.equal(none.suggestion,null);
 // An Agent answering on its own model whose pool could not be read does not hide the Go model from the stopped Lead.
 const watch={id:'a5',name:'Watch',model:'openai-codex/gpt-5',fallback:{model:null},keysOut:null};
 const unread=agentsAnswering({agents:[{...lead,keysOut:{}},watch],accounts:[{...claude,out:true},key,codex],known,limits:{anthropic:back},options:[goOption]});
 assert.deepEqual(unread.agents.map(row=>[row.id,row.state]),[['a1','stopped'],['a5','answering']]);
 assert.deepEqual(unread.suggestion,goOption);
});

// #4360
test('an Agent on an account whose sign-in ended is stopped for that, and never as on a limit that comes back', () => {
 const dead={...claude,out:true,dead:true};
 const read=accounts=>(({state,reason,until})=>[state,reason,until])(agentsAnswering({agents:[lead],accounts,known,limits:{},options}));
 assert.deepEqual(read([dead]),['stopped','signedOut',null]);
 assert.deepEqual(read([dead,{...claude,out:true}]),['stopped','limit',null],'one of them only ran out, and comes back');
 assert.equal(read([dead,claude])[0],'all'); assert.deepEqual(read([{...dead,on:false}]),['stopped','off',null]);
});

// #4660: a key whose quota is still on its first read is being checked, which is not the "not sure" of a read that failed.
// What does not depend on that quota is said at once.
test('an Agent whose answer waits on a quota still being read is being checked, never not sure', () => {
 const reading={...claude,out:null,key:true,reading:true};
 const states=read=>[read.state,...read.agents.map(row=>`${row.id} ${row.state}`)];
 const read=(agents,accounts)=>states(agentsAnswering({agents,accounts,known,limits:{},options}));
 const onCodex={...ads,id:'a5',model:'openai-codex/gpt-5'};
 assert.deepEqual(read([lead,onCodex],[reading,codex]),['reading','a1 reading','a5 answering']);
 assert.deepEqual(read([onCodex],[reading,codex]),['all','a5 answering'],'a subscription needs no quota of a key');
 assert.deepEqual(read([lead],[{...reading,on:false}]),['stopped','a1 stopped'],'switched off is known');
 assert.deepEqual(read([lead,onCodex],[reading]),['stopped','a5 stopped','a1 reading'],'a removed account is known');
 assert.deepEqual(read([lead],[reading,{...claude,out:true}]),['reading','a1 reading'],'the key may still answer for the account that ran out');
 assert.deepEqual(read([lead],[reading,claude]),['all','a1 answering'],'an account that works needs no other');
 assert.deepEqual(read([lead,onCodex],[reading,{...codex,out:null}]),['unknown','a5 unsure','a1 reading'],'a failed read is still not sure');
 // Its own model is out and its Fallback is on the key: checked, and with a known Fallback after it, answering for now.
 assert.deepEqual(read([{...onCodex,fallback:{model:'anthropic/claude-opus-4-6'}}],[reading,{...codex,out:true}]),['reading','a5 reading']);
 const moved={...onCodex,id:'a6',fallback:{model:'deepseek/v4'}};
 assert.deepEqual(read([lead,moved],[reading,{...codex,out:true},{provider:'deepseek',on:true,out:false}]),['reading','a1 reading','a6 fallback'],'"all agents are answering" waits for the check');
 // Once the Agent's own pool answered, that is what is said.
 assert.deepEqual(read([{...lead,keysOut:{}}],[reading]),['all','a1 answering']);
 assert.deepEqual(read([{...lead,keysOut:null}],[reading]),['unknown','a1 unsure']);
});
