import test from 'node:test';
import assert from 'node:assert/strict';
import { messages as appMessages } from '../lib/i18n.mjs';

// A member row shows the person's Role and, for a Contributor seen by an Owner, the Agent role key beside it
// (GLOSSARY). Neither label may be read as the other: a label lookup by one name must never also find the other field.
test('the member Role and the Agent role are told apart',()=>{
 const messages=appMessages;
 const member=messages.role.toLocaleLowerCase('en'), agent=messages.agentRole.toLocaleLowerCase('en');
 assert.ok(!agent.includes(member),`"${messages.agentRole}" contains "${messages.role}"`);
 assert.ok(!member.includes(agent),`"${messages.role}" contains "${messages.agentRole}"`);
});
