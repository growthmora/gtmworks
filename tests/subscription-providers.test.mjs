import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { subscriptionIds, subscriptionNames, subscriptionProviders } from '../lib/subscription-providers.mjs';
import { signInProviders } from '../lib/engine/providers.mjs';
import { messages as appMessages } from '../lib/i18n.mjs';

// Each subscription Provider is described once (#1081): its Engine id, its name, its logo and its message key.
test('each subscription Provider is described once, and the Engine driver reads the same list', () => {
 assert.deepEqual(subscriptionProviders, [
  { id: 'openai-codex', name: 'ChatGPT', logo: 'openai', message: 'signInChatGPT' },
  { id: 'anthropic', name: 'Claude', logo: 'claude', message: 'signInClaude' },
 ]);
 assert.deepEqual(subscriptionIds, ['openai-codex', 'anthropic']);
 assert.deepEqual(subscriptionNames, { 'openai-codex': 'ChatGPT', anthropic: 'Claude' });
 assert.equal(signInProviders, subscriptionIds);
 for (const language of ['en', 'ar']) {
  const messages = appMessages[language];
  for (const provider of subscriptionProviders) assert.equal(typeof messages[provider.message], 'string', `${language}: ${provider.message}`);
 }
});

// The database refuses a sign-in of any other Provider (record_subscription_change) and the Company log takes a row of
// no other (company_audit_values): those lists stay in the database and are held equal to the module's here, read from
// supabase/schema.sql, which is written from a freshly migrated database and checked against one (#780).
test("the database's subscription Providers are exactly the module's", () => {
 const schema = readFileSync('supabase/schema.sql', 'utf8');
 const body = /CREATE FUNCTION public\.record_subscription_change\([\s\S]*?end \$_\$;/.exec(schema)?.[0];
 assert.ok(body, 'the database has record_subscription_change');
 const list = text => [...text.matchAll(/'([^']*)'/g)].map(([, id]) => id);
 assert.deepEqual(list(/coalesce\(provider,''\) not in \(([^)]*)\)/.exec(body)?.[1] ?? ''), subscriptionIds, 'record_subscription_change');
 const check = /CONSTRAINT company_audit_values CHECK \((.*)$/m.exec(schema)?.[1] ?? '';
 const lists = [...check.matchAll(/provider = ANY \(ARRAY\[([^\]]*)\]\)/g)].map(([, ids]) => list(ids));
 assert.equal(lists.length, 2, 'company_audit_values names the subscriptions for a sign-in change and a switch');
 for (const ids of lists) assert.deepEqual(ids, subscriptionIds, 'company_audit_values');
});
