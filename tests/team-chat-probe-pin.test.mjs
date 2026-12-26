import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// #2081, ADR 0041: the Team chat's watch leans on Engine internals (`hermes_cli.gateway_client`, the dashboard's plugin
// routes), so each bump of the Engine pin runs `sh docs/engine-probes/team-chat-viewer/run.sh` again and records its answer.
// The bump fails here until the record's run names the image the pin names, and the run that is recorded answered every
// question as the probe expects, the plugin's own route (questions 5 to 7) included.
const read=path=>readFileSync(new URL(`../${path}`,import.meta.url),'utf8');
const pinned=/^\s*image: (nousresearch\/hermes-agent:\S+)$/m.exec(read('scripts/engine-template.yml'))?.[1];
const record=read('docs/engine-probes/team-chat-viewer.md');
const run=record.slice(record.indexOf('# 4. The run'));

test('the Team chat probe is recorded on the Engine image the pin names, with every question answered yes',()=>{
 assert.ok(pinned,'scripts/engine-template.yml pins an Engine image');
 assert.ok(run.includes(`engine ${pinned}`),'the recorded run is of the pinned Engine image: run `sh docs/engine-probes/team-chat-viewer/run.sh` on the new pin and record it in docs/engine-probes/team-chat-viewer.md');
 const answered=[...run.matchAll(/^(YES|NO ) question (\S+):/gm)].map(([,answer,name])=>`${answer.trim()} ${name}`);
 assert.deepEqual(answered.map(one=>one.split(' ')[1]),['1-live-steps','2-stop','3-late-viewer','5-route','6-commands','7-goal-loop','4-webapp-gate']);
 assert.deepEqual(answered.filter(one=>!one.startsWith('YES')),[],'a question the Engine no longer answers as recorded');
});

test('the probe runs the plugin from the install\'s own mount, and the pin bump\'s checklist names it',()=>{
 const script=read('docs/engine-probes/team-chat-viewer/run.sh');
 // The plugin's package, as the install mounts it (#3206): written from the source by the one contract.
 assert.ok(script.includes('node "$REPO/lib/engine/plugin-package-write.mjs" write "$REPO/lib/engine/gtmworks-plugin" "$PLUGIN_PACKAGE"'),'the probe writes the plugin\'s package as the install does');
 assert.ok(script.includes('$PLUGIN_PACKAGE:/opt/hermes/plugins/gtmworks:ro'),'the plugin is mounted where scripts/engine-template.yml mounts it');
 assert.ok(read('scripts/engine-template.yml').includes('../.engines/.gtmworks-plugin:/opt/hermes/plugins/gtmworks:ro'));
 assert.match(read('docs/agents/checks.md'),/Every Engine pin bump: the Team chat probe[\s\S]*team-chat-viewer\/run\.sh/);
 assert.match(read('docs/agents/checks.md'),/tests\/team-chat-probe-pin\.test\.mjs/);
});
