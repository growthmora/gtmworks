import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { apps, appByKey, appKey, appState, appsTally, appsGroups, mergedState, appConfig, knownApp, serverKeyOf, offeredApp, presetOf, customApp, openDesignGuide, odooGuide, googleAnalyticsGuide, metaPageGuide, appSearchWords } from '../lib/app-catalogue.mjs';
import { startsWords } from '../lib/arabic-search.mjs';
import en from '../lib/messages/apps.en.json' with { type: 'json' };

// #458: the apps a Company's Agents may use are gtmworks's ready-made remote servers
// and one card for the Owner's own server. Under ADR 0020 each app comes with every tool it lists, so the list holds no
// per-app tool filter at all.

// Where Hugging Face asks for its sign-in (#4791). Built from parts, as tests/provider-hosts.test.mjs builds its own: nothing here reaches it.
const huggingFace=`https://${['huggingface','co'].join('.')}/mcp?login`;

// The names of Hermes's own last catalogue (v0.23.0, optional-mcps/*/manifest.yaml, read from the tag itself). A server a Company
// connected from it is saved under one of these, so each stays an App here, though v1.1.0 has no catalogue (#4864).
const pinned=['airtable','algolia','alltrails','amplitude','asana','atlassian','attio','aws-knowledge','betterstack','buildkite','calendly','canva','circleci','clickup','close','cloudflare','cloudinary','comfy-cloud','context7','craft','datadog','deepwiki','dropbox','figma','fireflies','gamma','gitlab','globalping','grafana','hugging_face','indeed','intercom','kiwi','klaviyo','linear','microsoft-learn','miro','mixpanel','monday','motherduck','n8n-official','neon','netlify','notion','paypal','plaid','postman','prisma-postgres','railway','rentahuman','robinhood','semgrep','sentry','square','strava','stripe','supabase','todoist','trivago','twelve-data','twilio-docs','unreal-engine','vercel','webflow','wolfram','wordpress-com'];

test('every App of the catalogue Hermes had is still offered, under the name its manifest gave', () => {
 for (const key of pinned) assert.equal(appByKey(key)?.source,'remote',key);
});

test('the list is unique, keyed by a server-safe name, and every card has a name, a mark and a category', () => {
 assert.equal(new Set(apps.map(app=>app.key)).size,apps.length);
 const categories=new Set(['ads','content','communication','analytics','sales','more']);
 for (const app of apps) {
  assert.match(app.key,appKey,app.key);
  assert.ok(app.name.trim()&&app.mark.trim(),app.key);
  assert.ok(categories.has(app.category),`${app.key}: ${app.category}`);
 }
});

test('a ready-made entry has an https address and its vendor documentation link, or asks for the address of a server of the Company\'s own', () => {
 const remote=apps.filter(app=>app.source==='remote');
 assert.ok(remote.length>=pinned.length+19,`${remote.length} ready-made entries`);
 // Unreal Engine's server is the program's own, on the machine it runs on.
 for (const app of remote) {
  if(app.fields?.some(field=>field.is==='address')) assert.equal(app.url,undefined,app.key);
  else assert.match(app.url,app.key==='unreal-engine'?/^http:\/\/127\.0\.0\.1:8000\/mcp$/:/^https:\/\/[^\s]+$/,`${app.key}: https address`);
  assert.match(app.docs,/^https:\/\/[^\s]+$/,`${app.key}: vendor documentation`);
  assert.ok(['oauth','header','none'].includes(app.auth),`${app.key}: ${app.auth}`);
 }
 const none=['alltrails','aws-knowledge','context7','deepwiki','kiwi','microsoft-learn','trivago','twilio-docs','unreal-engine','wolfram'];
 for (const key of pinned) assert.equal(appByKey(key)?.auth,none.includes(key)?'none':'oauth',key);
 // #4791: the address Hermes's catalogue gave Hugging Face asked nobody to sign in; this one does.
 assert.equal(appByKey('hugging_face')?.url,huggingFace);
 assert.deepEqual(remote.filter(app=>app.fields).map(app=>[app.key,app.fields.map(field=>field.is)]),[['asana',['clientId','clientSecret']],['n8n-official',['address']]]);
 // The marketing entries the issue started with, and the token-sign-in ones that shape the form.
 for (const key of ['meta-ads','tiktok-ads','apollo','semrush','ahrefs','supermetrics','similarweb','brevo','mailchimp-transactional','zapier','make','buffer','hootsuite-content','hootsuite-inbox','hootsuite-listening','typeform','clay','lusha','x']) assert.ok(appByKey(key),key);
 for (const key of ['similarweb','brevo','mailchimp-transactional','x']) assert.equal(appByKey(key)?.auth,'header',key);
});

test('apps that reach customer records or money are marked so their card can say it', () => {
 const care=key=>appByKey(key)?.care;
 for (const key of ['intercom','attio','close','calendly','lusha']) assert.equal(care(key),'customers',key);
 for (const key of ['stripe','paypal','square','plaid','robinhood']) assert.equal(care(key),'money',key);
 assert.equal(care('notion'),undefined);
 // An ad app's tools start campaigns and change budgets, which is spending (#3236).
 for (const app of apps.filter(entry=>entry.category==='ads')) assert.equal(app.care,'money',app.key);
});

test('the config written for an app turns it on and brings an OAuth sign-in back to gtmworks, with no tool filter', () => {
 for (const app of apps.filter(entry=>entry.source!=='own'&&entry.source!=='custom')) {
  const redirect=`https://gtm.example/api/apps/callback/${app.key}`;
  assert.deepEqual(appConfig(app,redirect),{mcp_servers:{[app.key]:{enabled:true,...(app.auth==='oauth'?{oauth:{redirect_uri:redirect}}:{})}}},app.key);
 }
});

// #1025: only a server that answered and refused is attention; a test the Engine never answered says nothing about the app.
test('an app is off until installed, connected once the Engine reaches it, needs attention when the server refused, and is unchecked when the Engine gave no answer', () => {
 assert.equal(appState(false,'connected'),'off');
 assert.equal(appState(false,'attention'),'off');
 assert.equal(appState(true,'connected'),'connected');
 assert.equal(appState(true,'attention'),'attention');
 assert.equal(appState(true,'refused'),'unchecked');
 assert.equal(appState(true,'failed'),'unchecked');
 assert.equal(appState(true,'unreachable'),'unchecked');
});

// #1362: an App on an Agent that nobody signed in to yet waits for its sign-in; it is neither connected nor broken.
test('an app nobody signed in to waits for its sign-in, a broken sign-in outranks it, and only connected apps are counted connected', () => {
 assert.equal(appState(true,'waiting'),'waiting');
 assert.equal(appState(false,'waiting'),'off');
 const agent=(state,own=true)=>({own,state});
 assert.equal(mergedState([agent('waiting'),agent('waiting'),agent('unchecked')]),'waiting');
 assert.equal(mergedState([agent('waiting'),agent('attention')]),'attention');
 assert.equal(mergedState([agent('waiting'),agent('connected')]),'connected');
 assert.equal(mergedState([agent('waiting',false),agent('off')]),'off','an Agent on the main profile adds nothing of its own');
 assert.deepEqual(appsTally([{state:'waiting'}]),{connected:0,waiting:1,attention:0,checking:0});
 assert.deepEqual(appsTally([{state:'connected'},{state:'waiting'},{state:'attention'},{state:'unchecked'},{state:'checking'},{state:'off'}]),{connected:1,waiting:1,attention:1,checking:1});
 // #2513: "Connected" holds the apps that work; every other app that is on waits; the rest are off. #3042: an app
 // still being checked waits for nothing from the person: it stays under "Connected" (whose count is held back meanwhile)
 // and moves to "Waiting for you" only once its test says it waits, so that group counts only the apps that wait.
 const groups=appsGroups(['connected','waiting','attention','checking','unchecked','off'].map(state=>({state})));
 assert.deepEqual(groups.connected.map(item=>item.state),['connected','checking']);
 assert.deepEqual(groups.waiting.map(item=>item.state),['waiting','attention','unchecked']);
 assert.deepEqual(groups.off.map(item=>item.state),['off']);
});

test('a server key is the name’s own words, and a known app is found by its name in any case', () => {
 assert.equal(serverKeyOf('My CRM'),'my-crm');
 assert.equal(serverKeyOf('  Acme  Tools!  '),'acme-tools');
 assert.equal(serverKeyOf(42),'');
 assert.equal(knownApp('hugging face')?.key,'hugging_face');
 assert.equal(appByKey('own')?.source,'own','the form is a card, never a server');
});

// #458: every offered app says what it is for and its search words; what it can do is one line (#4458), its own only where it
// differs from the rest.
test('every catalogue key has use and alias lines, and one line says what an app can do', () => {
 const en=JSON.parse(readFileSync(new URL('../lib/messages/apps.en.json',import.meta.url),'utf8'));
 for (const app of apps) for (const key of ['can.app',`use.${app.key}`,`alias.${app.key}`]) {
  assert.equal(typeof en[key],'string',key);
  assert.ok(en[key].trim(),key);
 }
});

// #5572: Hootsuite's content server (Perch) saves drafts and never sends one, a dated draft included
// (https://developer.hootsuite.com/ai-mcp/perch/).
test('the Hootsuite content App says it prepares drafts, never that it schedules and publishes', () => {
 assert.match(en['use.hootsuite-content'],/\bdrafts\b/i);
 assert.doesNotMatch(en['use.hootsuite-content'],/^Schedule and publish/);
});

// Decision 0079 (ADR 0035): Open Design is a preset of the own-tool card, never an app gtmworks connects itself. A command
// server added under its name keeps its name and guide; any other server of that name is the Owner's own.
test('Open Design is a preset of the command card, linking its guide, and no app source runs it', () => {
  const entry = presetOf('open-design');
  assert.equal(entry?.source, 'own');
  assert.equal(entry.auth, 'command');
  assert.equal(entry.docs, openDesignGuide);
  assert.deepEqual(entry.preset, { command: 'node', args: ['/home/pn/open-design/apps/daemon/dist/cli.js', 'mcp', '--daemon-url', 'http://127.0.0.1:7456'] });
  assert.equal(offeredApp('open-design'), undefined);
  assert.equal(presetOf('own'), undefined);
  assert.ok(!apps.some(app => !['engine', 'remote', 'own'].includes(app.source)), 'no other source kind');
  assert.deepEqual([customApp('open-design', { command: true }).name, customApp('open-design', { command: true }).docs], ['Open Design', openDesignGuide]);
  assert.deepEqual([customApp('open-design').name, customApp('open-design').docs], ['open-design', undefined]);
  assert.equal(knownApp('Open Design')?.key, 'open-design', 'an Agent can ask for it by name');
});

// #1024: Odoo, Google Analytics and Meta Page are presets of the same command card, each with its guide, command, arguments
// and key names, and no app source runs them.
test('Odoo, Google Analytics and Meta Page are presets of the command card, linking their guides, and no app source runs them', () => {
  const entries = {
    odoo: {
      name: 'Odoo', category: 'sales', docs: odooGuide,
      preset: {
        command: 'env',
        args: ['ODOO_URL=https://your-company.odoo.com', 'ODOO_YOLO=read', 'ODOO_RPC_TRANSPORT=json2', 'UV_PYTHON_PREFERENCE=only-system', '/usr/local/bin/uvx', 'mcp-server-odoo==0.9.0'],
        keys: [{ name: 'ODOO_API_KEY' }]
      }
    },
    'google-analytics': {
      name: 'Google Analytics', category: 'analytics', docs: googleAnalyticsGuide,
      preset: {
        command: 'env',
        args: ['UV_PYTHON_PREFERENCE=only-system', '/usr/local/bin/uvx', 'analytics-mcp==1.1.0'],
        keys: [{ name: 'GOOGLE_APPLICATION_CREDENTIALS', file: true }]
      }
    },
    'meta-page': {
      name: 'Meta Page', category: 'communication', docs: metaPageGuide,
      preset: {
        command: 'env',
        args: ['FB_TOOL_PACKAGES=reader,insights,moderation', 'FB_PACKAGES_READONLY=all', 'npx', '--yes', '@ivanbaev/facebook-mcp@0.8.0'],
        keys: [{ name: 'FB_PAGE_TOKEN' }, { name: 'FB_PAGE_ID' }]
      }
    }
  };
  for (const [key, expected] of Object.entries(entries)) {
    const entry = presetOf(key);
    assert.equal(entry?.source, 'own', key);
    assert.equal(entry.name, expected.name, key);
    assert.equal(entry.category, expected.category, key);
    assert.equal(entry.auth, 'command', key);
    assert.equal(entry.docs, expected.docs, key);
    assert.deepEqual(entry.preset, expected.preset, key);
    assert.equal(offeredApp(key), undefined, key);
    assert.deepEqual([customApp(key, { command: true }).name, customApp(key, { command: true }).docs], [expected.name, expected.docs], key);
    assert.deepEqual([customApp(key).name, customApp(key).docs], [key, undefined], key);
  }
});

// #3236: the Connect apps search reads each App's own words at word starts, never the "Access" line Apps share.
test('searching the apps for "ads" finds the ad apps alone, and "reads" finds none by the access line apps share', () => {
 const listed=[...apps.map(app=>({key:app.key,words:appSearchWords({name:app.name,style:app.key,category:app.category},[en])})),
  {key:'ads-tracker',words:appSearchWords({name:'Ads tracker',style:'custom',category:'more'},[en])}];
 const found=query=>listed.filter(app=>startsWords(app.words,query)).map(app=>app.key);
 assert.deepEqual(found('ads'),['meta-ads','tiktok-ads','ads-tracker']);
 assert.deepEqual(found('reads'),[]);
 assert.deepEqual(found('tiktok'),['tiktok-ads']);
 // An App's alias holds the names a person may type in Arabic (ADR 0070 keeps what people write searchable).
 assert.deepEqual(found('اعلانات'),['meta-ads','tiktok-ads']);
 assert.deepEqual(found('كانفا'),['canva']);
 assert.ok(found('').length===listed.length);
});
