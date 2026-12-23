import { test } from 'node:test';
import assert from 'node:assert/strict';
import { modelFailure } from '../lib/engine/model-failure.mjs';
import { noProviderError, creditExhaustedError, apiKeyRefusedError, signInRefusedError, modelMissingError, modelEntitlementError, usageLimitFirstError, usageLimitError } from './fake-hermes.mjs';

// A Turn's or Run's failure words read as the cause a retry cannot fix (#422, #457, #642), one reading for both since
// every Company's Conversation runs on the socket (#1511).

test('each of the Engine\'s failure words names its cause, and words that name none name nothing',()=>{
 assert.deepEqual(modelFailure(noProviderError),{cause:'noModel'});
 assert.deepEqual(modelFailure(creditExhaustedError),{cause:'credit'});
 assert.deepEqual(modelFailure(apiKeyRefusedError),{cause:'key'});
 assert.deepEqual(modelFailure(signInRefusedError),{cause:'key'});
 // #4183: a provider with no sign-in left, as the pinned Engine says it (docs/engine-probes/conversation-socket.md 22.3).
 assert.deepEqual(modelFailure("The request failed. Your message was not answered. Details: No Anthropic credentials found. Run 'hermes auth add anthropic' to sign in"),{cause:'key'});
 assert.deepEqual(modelFailure("Details: No usable credentials found for provider 'zai'."),{cause:'key'});
 assert.deepEqual(modelFailure(modelMissingError),{cause:'model'});
 // #2103: a ChatGPT account that cannot use the model, and the Engine's code for it.
 assert.deepEqual(modelFailure(modelEntitlementError),{cause:'model'});
 assert.deepEqual(modelFailure('model_entitlement'),{cause:'model'});
 assert.equal(modelFailure('HTTP 500: upstream error'),null);
 assert.equal(modelFailure('is rate-limiting requests. Wait a moment'),null);
});

test('a usage that ran out names access and the reset its words name, to the minute or roughly, a week and a day at most',()=>{
 assert.deepEqual(modelFailure(usageLimitFirstError),{cause:'access',resetsIn:(120*60+58)*60});
 assert.deepEqual(modelFailure(usageLimitError),{cause:'access',resetsIn:121*3600});
 assert.deepEqual(modelFailure('custom is rate-limiting requests right now; its usage limit resets in ~45 min'),{cause:'access',resetsIn:45*60});
 assert.deepEqual(modelFailure('Your plan\'s usage limit has been reached.'),{cause:'access'});
 assert.deepEqual(modelFailure('The usage limit is reached; it resets in ~900h'),{cause:'access'});
});
