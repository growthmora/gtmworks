import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeHermes } from './fake-hermes.mjs';
import { hermesEngine as engineFor } from '../lib/engine/contract.mjs';

// #158: an Agent's models are the Engine's own list for its profile.
const writer={soul:'',provider:'anthropic',model:'claude-opus-4-6',key:'test-only-key',config:{},credentials:{anthropic:'signed-in'},env:{OPENROUTER_API_KEY:'set'}};
const connection=fake=>({address:fake.address,managementAddress:fake.managementAddress,profile:'writer',key:'test-only-key'});

test('an Agent\'s models are read from /api/model/options for its profile, with the one in use',async()=>{
 const fake=await fakeHermes(); fake.settings.profiles.set('writer',{...writer,credentials:{}});
 // A current provider that lost its sign-in is listed unauthenticated, and offers nothing.
 try {
  const engine=engineFor(connection(fake));
  assert.deepEqual(await engine.models(),{state:'found',current:{provider:'anthropic',model:'claude-opus-4-6'},models:[
   {provider:'openrouter',providerName:'OpenRouter',model:'anthropic/claude-opus-4.6'},
   {provider:'openrouter',providerName:'OpenRouter',model:'openai/gpt-5.5'}]});
  fake.settings.profiles.set('writer',writer);
  assert.deepEqual((await engine.models()).models.map(({provider,model})=>`${provider}:${model}`),['anthropic:claude-opus-4-6','openrouter:anthropic/claude-opus-4.6','openrouter:openai/gpt-5.5']);
  assert.ok(fake.settings.managementRequests.some(request=>request.path==='/api/model/options?profile=writer'));
  fake.settings.modelOptionsFail=true;
  assert.deepEqual(await engine.models(),{state:'unreachable',current:null,models:[]});
 } finally { await fake.close(); }
});
