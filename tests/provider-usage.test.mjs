import test from 'node:test';
import assert from 'node:assert/strict';
import { readUsage } from '../lib/engine/models.mjs';
import { fakeHermes } from './fake-hermes.mjs';
import { until } from './until.mjs';

// #3707, the Models slice (docs/engine-probes/models.md M5): how much of each subscription's usage is spent and when it
// resets, from the `usage` the Engine puts on its model list (hermes_cli/inventory.py _apply_usage, v0.23.0). A provider
// with one account says it as the provider's windows; a provider with several says it per account, and gtmworks names
// the account by its pool entry, matched inside the driver by the Engine's label, which never leaves it.
const connection=(fake,profile='default')=>({address:fake.address,managementAddress:fake.managementAddress,key:fake.settings.key,profile});
const oauth=(id,label)=>({id,label,auth_type:/** @type {const} */('oauth'),source:'manual:device_code',priority:0,access_token:`token-${id}-0123456789`});

test('each subscription\'s spent share and reset are read as the Engine gives them, by provider or by account, and never its label',async()=>{
 const fake=await fakeHermes();
 try {
  fake.settings.defaultCredentials['openai-codex']='codex-token-usage-0123';
  fake.settings.defaultCredentials.anthropic='claude-token-usage-0123';
  fake.settings.defaultPool['openai-codex']=[oauth('a1b2c3','one@example.com'),oauth('d4e5f6','two@example.com'),oauth('a7a8a9','same@example.com'),oauth('b1b2b3','same@example.com')];
  fake.settings.defaultPool.anthropic=[oauth('c1c2c3','claude@example.com')];
  fake.settings.providerUsage.anthropic={windows:[{label:'Weekly',used_percent:93.4,resets_at:'2026-12-24T09:00:00+00:00',scope:'account'},
   {label:'Opus weekly',used_percent:140,resets_at:null,scope:'model'},{label:'Broken',used_percent:'lots',resets_at:'soon',scope:'account'}]};
  fake.settings.providerUsage['openai-codex']={accounts:[
   {id:'codex:acct:1',label:'one@example.com',state:'ready',resets_at:null,windows:[{label:'Session',used_percent:12,resets_at:'2026-12-20T14:00:00Z',scope:'account'}]},
   {id:'fp:0011',label:'two@example.com',state:'unknown',resets_at:null,windows:[]},
   {id:'fp:0022',label:'same@example.com',state:'ready',resets_at:null,windows:[{label:'Session',used_percent:50,resets_at:null,scope:'account'}]},
   {id:'fp:0033',label:'nobody@example.com',state:'ready',resets_at:null,windows:[{label:'Session',used_percent:5,resets_at:null,scope:'account'}]}]};
  const usage=await readUsage(connection(fake));
  assert.deepEqual(usage,{
   providers:{anthropic:[{label:'Weekly',used:93,resets:'2026-12-24T09:00:00.000Z',account:true},{label:'Opus weekly',used:100,resets:null,account:false}]},
   // An account the Engine could not read is not known; a label two entries share, or none, names no account.
   accounts:{a1b2c3:[{label:'Session',used:12,resets:'2026-12-20T14:00:00.000Z',account:true}],d4e5f6:null}});
  assert.equal(JSON.stringify(usage).includes('@'),false,'no label an account is known by leaves the driver');
  // A list that cannot be read is no answer, never a guess.
  fake.settings.modelOptionsFail=true;
  assert.equal(await readUsage(connection(fake)),null);
 } finally { await fake.close(); }
});

// #4163: a single account's provider-wide usage slot is only shown for the account it was read with; after the account
// is replaced the driver says it is reading, and the new account's own number lands once the Engine refreshes it.
test('a replaced single account never shows the old account\'s usage, and the new one\'s appears as reading ends',async()=>{
 const fake=await fakeHermes();
 try {
  const token=email=>`${Buffer.from(JSON.stringify({alg:'none'})).toString('base64url')}.${Buffer.from(JSON.stringify({['https://'+['api','openai','com'].join('.')+'/profile']:{email},sub:email})).toString('base64url')}.sig`;
  fake.settings.usageRefreshDelayMs=20;
  fake.settings.defaultCredentials['openai-codex']=token('old@example.com');
  fake.settings.defaultPool['openai-codex']=[{id:'c0dex1',label:'old@example.com',auth_type:'oauth',source:'device_code',priority:0,access_token:token('old@example.com')}];
  fake.settings.providerUsage['openai-codex']={windows:[{label:'Session',used_percent:100,resets_at:null,scope:'account'}]};
  const first=await readUsage(connection(fake));
  assert.deepEqual(first.providers['openai-codex'],[{label:'Session',used:100,resets:null,account:true}]);
  fake.settings.defaultCredentials['openai-codex']=token('new@example.com');
  fake.settings.defaultPool['openai-codex']=[{id:'c0dex2',label:'new@example.com',auth_type:'oauth',source:'device_code',priority:0,access_token:token('new@example.com')}];
  fake.settings.refreshedUsage['openai-codex']={windows:[{label:'Session',used_percent:0,resets_at:null,scope:'account'}]};
  const during=await readUsage(connection(fake));
  assert.equal(during.providers['openai-codex'],'reading','the old 100% is not drawn on the new account');
  const after=await until(async()=>{ const read=await readUsage(connection(fake)); return read.providers['openai-codex']!=='reading'&&read; },'the reading to end');
  assert.deepEqual(after.providers['openai-codex'],[{label:'Session',used:0,resets:null,account:true}]);
  assert.equal(JSON.stringify([during,after]).includes('@'),false,'no email leaves the usage read');
 } finally { await fake.close(); }
});
