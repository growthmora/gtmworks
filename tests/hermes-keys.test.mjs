import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { load } from 'js-yaml';
import { generateInstallEnv } from '../lib/install-env.mjs';
import { installJob } from './install-job.mjs';

// An Engine must never receive gtmworks's own secrets (#2): not through its environment, an env file or a mounted file.
// Only the Engine's own key (ENGINE_KEY, kept in the Engine's own .env) is passed to it.
const secretNames=Object.keys(generateInstallEnv());
function engineSecretLeaks(template) {
 const engine=template.services.engine; const leaks=[];
 if(engine.env_file!==undefined) leaks.push('env_file');
 for(const [key,value] of Object.entries(engine.environment||{})) {
  if(secretNames.includes(key)) leaks.push(key);
  for(const [,name] of String(value).matchAll(/\$\{?([A-Z0-9_]+)/g)) if(secretNames.includes(name)) leaks.push(name);
 }
 // The Engine mounts its data volume, its Company's work folder read-only (#395: what every Agent of the Company can
 // already read, and no secret of gtmworks's) and the files gtmworks ships for it (the managed terminal pin and the
 // helper that resolves the install-network address); anything else could carry a secret in.
 const allowed=['data:/opt/data','work:/opt/data/work:ro','./engine-managed.yml:/etc/hermes/config.yaml:ro','./engine-managed.env:/etc/hermes/.env:ro','./engine-listener-address.py:/etc/hermes/listener-address.py:ro','./engine-listener-address.sh:/etc/cont-init.d/05-engine-listener-address:ro','./engine-after-stop.sh:/etc/cont-init.d/016-engine-after-stop:ro','./engine-codex-accounts.sh:/etc/cont-init.d/07-engine-codex-accounts:ro','./engine-pool-order.sh:/etc/cont-init.d/08-engine-pool-order:ro','./engine-profile-configs.sh:/etc/cont-init.d/10-engine-profile-configs:ro','./engine-dashboard-theme.yaml:/opt/data/dashboard-themes/gtmworks.yaml:ro','./engine-dashboard-theme.sh:/etc/cont-init.d/09-engine-dashboard-theme:ro','./engine-ssh.sh:/usr/local/bin/ssh:ro','../.engines/.gtmworks-plugin:/opt/hermes/plugins/gtmworks:ro'];
 for(const volume of engine.volumes||[]) if(!allowed.includes(String(volume))) leaks.push(`volume ${volume}`);
 return leaks;
}

test('the Engine template passes none of gtmworks\'s secrets to an Engine, and the check sees one injected', () => {
 const template=load(readFileSync('scripts/engine-template.yml','utf8'));
 assert.deepEqual(engineSecretLeaks(template),[]);
 for(const name of ['SUPABASE_SERVICE_ROLE_KEY','WEBHOOK_ENCRYPTION_KEY','SUPABASE_JWT_SECRET','POSTGRES_PASSWORD','SETUP_CODE']) {
  const injected=structuredClone(template);
  injected.services.engine.environment.EXTRA=`\${${name}}`;
  assert.deepEqual(engineSecretLeaks(injected),[name]);
 }
 const mounted=structuredClone(template); mounted.services.engine.volumes.push('./.env.install:/opt/data/.env:ro');
 assert.equal(engineSecretLeaks(mounted).length,1);
 const filed=structuredClone(template); filed.services.engine.env_file='.env.install';
 assert.deepEqual(engineSecretLeaks(filed),['env_file']);
});

test('the runtime scan finds a secret in the environment or a readable file, and prints no value', t => {
 const root=mkdtempSync(join(tmpdir(),'hermes-secrets-')); t.after(()=>rmSync(root,{recursive:true,force:true}));
 mkdirSync(join(root,'profiles/co-1/memories'),{recursive:true});
 writeFileSync(join(root,'profiles/co-1/memories/MEMORY.md'),'nothing secret here');
 const secrets='SUPABASE_SERVICE_ROLE_KEY=service-secret-value\nWEBHOOK_ENCRYPTION_KEY=webhook-secret-value\n';
 const scan=env=>spawnSync('python3',['scripts/check-hermes-keys.py',root],{input:secrets,encoding:'utf8',env:{PATH:process.env.PATH,...env}});
 const clean=scan({});
 assert.equal(clean.status,0,clean.stdout+clean.stderr);
 const named=scan({WEBHOOK_ENCRYPTION_KEY:'x'});
 assert.equal(named.status,1); assert.match(named.stdout,/names WEBHOOK_ENCRYPTION_KEY/);
 const held=scan({OTHER:'prefix service-secret-value'});
 assert.equal(held.status,1); assert.match(held.stdout,/holds the value of SUPABASE_SERVICE_ROLE_KEY/);
 writeFileSync(join(root,'profiles/co-1/.env'),'KEY=webhook-secret-value');
 const filed=scan({});
 assert.equal(filed.status,1); assert.match(filed.stdout,/co-1\/\.env holds the value of WEBHOOK_ENCRYPTION_KEY/);
 for(const result of [named,held,filed]) assert.doesNotMatch(result.stdout,/secret-value/);
 assert.equal(spawnSync('python3',['scripts/check-hermes-keys.py',root],{input:'',encoding:'utf8'}).status,2,'an empty list never passes');
});

test('the install job runs the scan inside the first Engine with the real secrets, never printing them', () => {
 const install=installJob().steps.map(step=>step.run||'').join('\n');
 const scans=install.split('\n').filter(text=>text.includes('$(cat scripts/check-hermes-keys.py)'));
 assert.equal(scans.length,3,'an Engine, its sandbox and exit, and the Engine after the capacity profiles');
 assert.match(scans[0],/\{ install_secrets \| docker exec -i -u hermes "\$name"/);
 assert.match(install,/\{ \{ install_secrets && printf 'ENGINE_KEY=[^\n]+\n +\| docker exec -i -u pn "\$scanned"/);
 assert.match(scans[2],/\{ install_secrets \| docker exec -i -u hermes "\$engine_id"/);
 // Every Engine's own folder is scanned, the first and each Company's.
 assert.match(install,/for folder in \.engines\/\*\/; do/);
 assert.match(install,/\[\[ \$engines_scanned -ge 2 \]\]/);
});

// The list the scans are given (#4472), run as the install proof runs it, in an install's folder.
const installSecrets=folder=>spawnSync('bash',['-c','. "$1"; install_secrets','_',resolve('scripts/ci-install-lib.sh')],{cwd:folder,encoding:'utf8'});

test('the scan\'s list holds each of the install\'s secrets, and the private part of Auth\'s signing key on its own', t => {
 const root=mkdtempSync(join(tmpdir(),'hermes-list-')); t.after(()=>rmSync(root,{recursive:true,force:true}));
 const env=generateInstallEnv(); const {d}=JSON.parse(env.SUPABASE_JWT_SIGNING_KEYS)[0];
 writeFileSync(join(root,'.env.install'),Object.entries(env).map(([name,value])=>`${name}=${value}\n`).join(''));
 const listed=installSecrets(root);
 assert.equal(listed.status,0,listed.stderr);
 const names=['POSTGRES_PASSWORD','PGSODIUM_ROOT_KEY','SUPABASE_JWT_SECRET','SUPABASE_JWT_SIGNING_KEYS','SUPABASE_JWT_VERIFY_KEYS','SUPABASE_SERVICE_ROLE_KEY','WEBHOOK_ENCRYPTION_KEY','SETUP_CODE'];
 assert.deepEqual(listed.stdout.trim().split('\n').sort(),[...names.map(name=>`${name}=${env[name]}`),`SUPABASE_JWT_SIGNING_KEY_PRIVATE=${d}`].sort());
 // A readable file, then the environment, that holds the private part and nothing else of the key.
 const files=join(root,'files'); mkdirSync(files);
 const scan=(extra={})=>spawnSync('python3',['scripts/check-hermes-keys.py',files],{input:listed.stdout,encoding:'utf8',env:{PATH:process.env.PATH,...extra}});
 const clean=scan(); assert.equal(clean.status,0,clean.stdout+clean.stderr);
 const held=scan({OTHER:d});
 assert.equal(held.status,1); assert.match(held.stdout,/the environment holds the value of SUPABASE_JWT_SIGNING_KEY_PRIVATE/);
 writeFileSync(join(files,'key.txt'),d);
 const filed=scan();
 assert.equal(filed.status,1); assert.match(filed.stdout,/key\.txt holds the value of SUPABASE_JWT_SIGNING_KEY_PRIVATE/);
 for(const result of [held,filed]) assert.ok(!(result.stdout+result.stderr).includes(d),'the value is never printed');
});

test('the scan\'s list is refused when the private part of Auth\'s signing key cannot be read, and prints no value', t => {
 const root=mkdtempSync(join(tmpdir(),'hermes-no-key-')); t.after(()=>rmSync(root,{recursive:true,force:true}));
 const env=generateInstallEnv();
 for(const keys of [undefined,env.SUPABASE_JWT_VERIFY_KEYS]) {
  writeFileSync(join(root,'.env.install'),`POSTGRES_PASSWORD=${env.POSTGRES_PASSWORD}\n${keys?`SUPABASE_JWT_SIGNING_KEYS=${keys}\n`:''}`);
  const refused=installSecrets(root);
  assert.equal(refused.status,1); assert.equal(refused.stdout,'');
  assert.equal(refused.stderr,'.env.install holds no private part of SUPABASE_JWT_SIGNING_KEYS to scan for\n');
 }
});

test('the runtime scan reads large files in chunks, also finding a value split across two chunks', t => {
 const root=mkdtempSync(join(tmpdir(),'hermes-large-')); t.after(()=>rmSync(root,{recursive:true,force:true}));
 const secrets='SUPABASE_JWT_SECRET=jwt-secret-value-0123456789\n';
 const scan=env=>spawnSync('python3',['scripts/check-hermes-keys.py',root],{input:secrets,encoding:'utf8',env:{PATH:process.env.PATH,...env}});
 // A file larger than the 64 MiB the first version skipped, with the value at its very end.
 const large=Buffer.alloc(65*1024*1024,0x61); Buffer.from('jwt-secret-value-0123456789').copy(large,large.length-27);
 writeFileSync(join(root,'large.bin'),large);
 const found=scan({});
 assert.equal(found.status,1,found.stdout); assert.match(found.stdout,/large\.bin holds the value of SUPABASE_JWT_SECRET/);
 rmSync(join(root,'large.bin'));
 // With 16-byte chunks the value straddles a boundary.
 writeFileSync(join(root,'split.txt'),`${'x'.repeat(10)}jwt-secret-value-0123456789${'y'.repeat(10)}`);
 const split=scan({HERMES_KEYS_CHUNK:'16'});
 assert.equal(split.status,1,split.stdout); assert.match(split.stdout,/split\.txt holds the value of SUPABASE_JWT_SECRET/);
 rmSync(join(root,'split.txt'));
 assert.equal(scan({HERMES_KEYS_CHUNK:'16'}).status,0);
});
