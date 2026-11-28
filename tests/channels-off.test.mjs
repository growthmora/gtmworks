import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { namedIn, productCode, productFiles } from './switched-off.mjs';

// Spec #921, #924: Channels are switched off. No product code (the app, its libraries, the worker, the scripts) names
// one of the Channel tables or a Channel database function; the tables, their functions and their rows stay, unread,
// until the removal spec drops them (ADR 0036 items 5 and 6). That spec reads the same list, tests/channel-names.json,
// to name what it drops. Migrations, the generated schema file and database tests are outside the check, and so is the
// word "channel" alone: a release channel (`--channel stable`) and a Card's marketing channel are other things.
const { tables, functions } = JSON.parse(readFileSync('tests/channel-names.json', 'utf8'));
const names = [...tables, ...functions];
/** @param {string} text */
const channelNames = text => namedIn(names, text, { word: ['channels'] });

// The product's code, and every file of the scripts: the install proof and the design comparison tool are scripts too.
const product = [...productFiles(productCode.filter(root => !root.startsWith('scripts/'))), ...productFiles(['scripts'], { all: true })];

test('the list holds the 11 Channel tables and every database function with a Channel in its name', () => {
 assert.deepEqual([...tables].sort(), ['channel_agents', 'channel_archives', 'channel_attachments', 'channel_invitees', 'channel_messages',
  'channel_notes', 'channel_people', 'channel_permissions', 'channel_reads', 'channel_runs', 'channels']);
 const schema = readFileSync('supabase/schema.sql', 'utf8');
 const inSchema = (/** @type {RegExp} */ kind) => [...new Set([...schema.matchAll(kind)].map(match => match[1]))].filter(name => name.includes('channel')).sort();
 assert.deepEqual(inSchema(/^CREATE TABLE public\.(\w+)/gm).filter(name => !tables.includes(name)), [], 'a Channel table the list leaves out');
 assert.deepEqual(inSchema(/\bFUNCTION public\.(\w+)\(/g).filter(name => !functions.includes(name)), [], 'a Channel function the list leaves out');
 assert.ok(functions.length >= 70, 'the functions are read from the schema, not left empty');
});

test('the check finds a Channel table or function named in code, and passes the other channels', () => {
 assert.deepEqual(channelNames("const {data}=await db.from('channel_messages').select('id');"), [{ name: 'channel_messages', line: 1 }]);
 assert.deepEqual(channelNames("a\nawait db.rpc('post_channel_message',{c})"), [{ name: 'post_channel_message', line: 2 }]);
 assert.deepEqual(channelNames("db.from('channels').select('id')"), [{ name: 'channels', line: 1 }]);
 assert.deepEqual(channelNames("insert into public.channels(id) values (1);"), [{ name: 'channels', line: 1 }]);
 assert.deepEqual(channelNames("db.from('companies').select('id,channels(name)')"), [{ name: 'channels', line: 1 }]);
 assert.deepEqual(channelNames("update channels set archived_at=now()"), [{ name: 'channels', line: 1 }]);
 // A release channel, a Card's marketing channel, the Engine's messaging channels and a socket's channel are not Channels.
 assert.deepEqual(channelNames([
  'curl -fsSL https://example.com/get.sh | bash -s -- --channel stable',
  'case "$channel" in stable|main) ;; esac',
  "const card={title:'Launch',channel:'Instagram'}; // a Card's marketing channel",
  "Compare cost per lead across our channels over the last 30 days",
  "export const dashboardPages=['keys','channels','webhooks'];",
  'const channels = new Map(); channels.get(company);',
  "db.from('channel_messages_seen'); my_channel_messages(); // channel_runsX",
 ].join('\n')), []);
});

test('no product code names a Channel table or a Channel database function (#924)', () => {
 const found = product.flatMap(file => channelNames(readFileSync(file, 'utf8')).map(({ name, line }) => `${file}:${line} ${name}`));
 assert.deepEqual(found, []);
});
