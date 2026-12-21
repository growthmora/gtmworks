import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readCompanyEffort } from '../lib/company-effort.mjs';
import { companyEffortOf, companyEfforts } from '../lib/engine-effort.mjs';
import { engineServing } from './engine-records.mjs';
import { profileConfig } from '../lib/agent-toolsets.mjs';
import { provideProfile } from '../lib/engine/agents.mjs';

// #3986: the Company's default thinking level for a new Agent, read from the Company's row, and written into a profile
// gtmworks makes itself.
const company='10000000-0000-0000-0000-000000003986';

test('the Company default is one of Low, Medium or High, Medium when unknown, and unread when its row cannot be read', async () => {
 assert.deepEqual(companyEfforts, ['low', 'medium', 'high']);
 assert.equal(companyEffortOf('high'), 'high');
 assert.equal(companyEffortOf('loud'), 'medium');
 assert.equal(companyEffortOf(undefined), 'medium');
 const database = (row, error = null) => ({ from: (table) => {
  assert.equal(table, 'companies');
  const chain = { select: () => chain, eq: () => chain, maybeSingle: async () => ({ data: row, error }) };
  return chain;
 } });
 assert.equal(await readCompanyEffort(database({ default_effort: 'high' }), company), 'high');
 assert.equal(await readCompanyEffort(database({ default_effort: 'loud' }), company), 'medium');
 assert.equal(await readCompanyEffort(database(null), company), null);
 assert.equal(await readCompanyEffort(database({ default_effort: 'high' }, { message: 'down' }), company), null);
});

test('gtmworks writes the Company default thinking level into a profile it makes itself', async () => {
 const fake=await engineServing(company);
 try {
  const name=`ag-${'3'.repeat(32)}`;
  const install={ address: fake.address, managementAddress: fake.managementAddress, profile: 'default', key: 'test-only-key' };
  assert.equal((await provideProfile(install, { name, soul: '', config: profileConfig(name), effort: 'high' })).state, 'configured');
  assert.equal(fake.settings.profiles.get(name)?.config?.agent?.reasoning_effort, 'high');
  const other=`ag-${'4'.repeat(32)}`;
  assert.equal((await provideProfile(install, { name: other, soul: '', config: profileConfig(other), effort: 'max' })).state, 'configured');
  assert.equal(fake.settings.profiles.get(other)?.config?.agent?.reasoning_effort, undefined, 'a level outside the Company choices is not written');
 } finally { await fake.close(); }
});
