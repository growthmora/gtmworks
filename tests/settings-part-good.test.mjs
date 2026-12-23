import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { goodInShape, settledRead, waitingInShape } from '../lib/settings-part-good.mjs';
import { forgetKept, keepRead, keptKey, keptRead } from '../lib/settings-part-kept.mjs';

// #2997: the web process keeps a part's read only when it is good in its own shape, asking the same question the browser
// asks; a stopped Engine's `noEngine` is a definite answer, kept and shown over a list read before.
const company='0b7e3a52-1c4d-4f6a-9b8e-2d5c7f1a3e90';
const engine='http://engine-a:8642';
const signIns={'openai-codex':{state:'notConnected',flow:'device_code'},anthropic:{state:'connected',flow:'external'}};
const good={profile:'co-1',profiles:['co-1'],signIns,accounts:[]};
// What the route does with one read (app/api/settings-parts/route.ts): settles it, then keeps it when it is good.
const routeKeeps=(part,data,answered,readAt)=>{
 const key=keptKey({company,engine,person:'p',role:'owner',seen:[],part});
 const {good:kept}=settledRead(part,data,answered);
 keepRead(key,{data,readAt,engine,profiles:1,good:kept,company,person:'p',section:'models'});
 return keptRead(key)?.data;
};

test('the route keeps only a good sign-in read: unknown sign-ins or an unread list never replace the last good one',()=>{
 forgetKept();
 assert.deepEqual(routeKeeps('signIns',good,true,10),good);
 // A slow Engine (#2610): the sign-ins are unknown.
 assert.deepEqual(routeKeeps('signIns',{profile:'co-1',profiles:['co-1'],signIns:null},true,11),good,'unknown sign-ins are not kept');
 assert.deepEqual(routeKeeps('signIns',{profile:null,profiles:null,signIns:null},true,12),good,'no profiles named is not kept');
 // A stopped Engine (#3006): its refused connection is no good call, but its answer is definite.
 const stopped={profile:null,profiles:null,signIns:null,noEngine:true};
 assert.deepEqual(settledRead('signIns',stopped,false),{good:true,partial:false});
 assert.deepEqual(routeKeeps('signIns',stopped,false,13),stopped,'a stopped Engine is said, kept over the list');
 // A good shape whose Engine call did not answer is not kept, and is partial.
 assert.deepEqual(settledRead('signIns',good,false),{good:false,partial:true});
});

test('the key pool\'s quota read alone: none out is good, an unread pool is not kept; the sign-ins are whole without it',()=>{
 forgetKept();
 assert.deepEqual(routeKeeps('keysOut',{keysOut:[]},true,10),{keysOut:[]});
 assert.deepEqual(routeKeeps('keysOut',{keysOut:null},true,11),{keysOut:[]});
 assert.equal(goodInShape('keysOut',{keysOut:['anthropic']}),true);
 // #2997: a sign-in read whose pool was not read is a whole read of the sign-ins, kept over the last one; only the quota
 // is read again, on its own.
 const poolUnread={...good,accounts:[{provider:'anthropic',account:'acct-1',exhausted:false}],keysOut:null};
 assert.equal(goodInShape('signIns',poolUnread),true,'a sign-in read never waits on the pool');
 assert.deepEqual(routeKeeps('signIns',poolUnread,true,20),poolUnread,'the new account is kept');
});

test('every part the browser judges is judged the same by the route',()=>{
 assert.equal(goodInShape('models',{models:null}),false);
 assert.equal(goodInShape('models',{models:{default:{options:null},agents:[]}}),true,'unread choices are said by their own picker');
 assert.equal(goodInShape('agentModel',{models:null}),false);
 // Settings › Tools (#4405): a refused or unread answer names no keys, and no options.
 assert.deepEqual([{keys:null,unknown:null},{keys:[],unknown:[]}].map(data=>goodInShape('toolKeys',data)),[false,true]);
 for(const part of ['webSearch','videoBackend']) assert.deepEqual([{state:'failed',readAt:1},{state:'found',options:[],agents:[],readAt:1}].map(data=>goodInShape(part,data)),[false,true],part);
 assert.equal(goodInShape('keys',{keys:null}),false);
 assert.equal(goodInShape('providers',null),false);
 assert.equal(goodInShape('speech',{missing:null}),false);
 assert.equal(goodInShape('sandbox',{state:'found'}),true,'a part not named is good in its shape');
});

test('the route and the Models parts ask the one shared definition',async()=>{
 const route=await readFile(new URL('../app/api/settings-parts/route.ts',import.meta.url),'utf8');
 assert.match(route,/settledRead\(name!?,read\.value,read\.good\)/,'the route settles each read by its part before it keeps it');
 const parts=await readFile(new URL('../app/settings-models-parts.tsx',import.meta.url),'utf8');
 assert.match(parts,/from '@\/lib\/settings-part-good\.mjs'/);
 assert.doesNotMatch(parts,/data\.profiles!=null/,'no second copy of the sign-in question');
});

test('a stopped Engine and unread model choices are good reads that are still asked again; a found read is not (#3109)',()=>{
 const stopped={profile:null,profiles:null,signIns:null,noEngine:true};
 assert.equal(goodInShape('signIns',stopped),true);
 assert.equal(waitingInShape('signIns',stopped),true);
 assert.equal(waitingInShape('keysOut',{keysOut:null,noEngine:true}),true);
 assert.equal(waitingInShape('signIns',good),false);
 assert.equal(waitingInShape('keysOut',{keysOut:[]}),false);
 // #3430: a quota with some Agent's own pool unread is a good read, asked again until that pool answers.
 const someUnread={keysOut:[],agentsOut:{a1:null},agentsUnread:true};
 assert.deepEqual([goodInShape('keysOut',someUnread),waitingInShape('keysOut',someUnread)],[true,true]);
 const unread={models:{default:{options:null},agents:[]}};
 assert.equal(goodInShape('models',unread),true);
 assert.equal(waitingInShape('models',unread),true);
 assert.equal(waitingInShape('models',{models:{default:{options:[]},agents:[]}}),false,'no choice offered is a read, not an unread one');
 // #4163: a replaced account's usage being read is a good Models read, asked again until the new account's number lands.
 assert.equal(waitingInShape('models',{models:{default:{options:[]},agents:[],usage:{providers:{'openai-codex':'reading'},accounts:{}}}}),true);
 assert.equal(waitingInShape('models',{models:{default:{options:[]},agents:[],usage:{providers:{'openai-codex':[]},accounts:{}}}}),false);
 assert.equal(waitingInShape('models',{models:null}),false,'an unread part is a failed read, asked again as one');
 assert.equal(waitingInShape('agentModel',{models:{default:{options:[]},agents:[{options:null}]}}),true);
 assert.equal(waitingInShape('agentModel',{models:{default:{options:[]},agents:[{options:[]}]}}),false);
 assert.equal(waitingInShape('usage',[]),false);
});
