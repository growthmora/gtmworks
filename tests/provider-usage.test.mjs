import test from 'node:test';
import assert from 'node:assert/strict';
import { readUsage } from '../lib/engine/models.mjs';
import { fakeHermes } from './fake-hermes.mjs';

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
