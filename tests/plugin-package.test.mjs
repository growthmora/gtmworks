import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync, appendFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pluginFiles, pluginRevision, stampedManifest, statedRevision } from '../lib/engine/plugin-package.mjs';

// #3206: the plugin's revision is computed from its files when its package is written, never kept in the source. Two
// pull requests that each change one plugin file merged with a conflict on plugin.yaml's revision line alone (#3175);
// the source states none now, and the package an install mounts is the same bytes whichever order they merged in.
const root=resolve('.');
const source=join(root,'lib/engine/gtmworks-plugin');
const packer=join(root,'lib/engine/plugin-package-write.mjs');
const git=(cwd,...args)=>{
 const ran=spawnSync('git',['-c','user.name=test','-c','user.email=test@example.com','-c','commit.gpgsign=false','-c','init.defaultBranch=main',...args],{cwd,encoding:'utf8'});
 assert.equal(ran.status,0,`git ${args.join(' ')}: ${ran.stderr}`);
 return ran.stdout.trim();
};
const pack=(from,to,cwd=root)=>{
 const ran=spawnSync(process.execPath,[packer,'write',from,to],{cwd,encoding:'utf8'});
 assert.equal(ran.status,0,ran.stderr);
 return ran.stdout.trim();
};
const bytes=async folder=>(await pluginFiles(folder)).map(file=>`${file.path}\0${file.data.toString('base64')}`).join('\n');
const scratch=t=>{ const dir=mkdtempSync(join(tmpdir(),'gtmworks-plugin-package-')); t.after(()=>rmSync(dir,{recursive:true,force:true})); return dir; };

test('two independent plugin changes merge cleanly in either order, touch no tracked revision, and package to the same bytes', async t => {
 const dir=scratch(t);
 const repo=join(dir,'repo');
 mkdirSync(join(repo,'lib/engine'),{recursive:true});
 cpSync(source,join(repo,'lib/engine/gtmworks-plugin'),{recursive:true,filter:path=>!path.includes('__pycache__')});
 git(repo,'init','-q');
 git(repo,'add','.');
 git(repo,'commit','-qm','base');
 const base=git(repo,'rev-parse','HEAD');
 // One change each, to two different plugin files, from the one base; neither touches plugin.yaml.
 for(const [branch,file] of [['one','marks.py'],['two','names.py']]) {
  git(repo,'checkout','-qb',branch,base);
  appendFileSync(join(repo,'lib/engine/gtmworks-plugin',file),`\n# a change on ${branch}\n`);
  git(repo,'commit','-qam',branch);
 }
 const revisions={};
 for(const [branch,at] of [['base',base],['one','one'],['two','two']]) {
  git(repo,'checkout','-q',at);
  revisions[branch]=pluginRevision(await pluginFiles(join(repo,'lib/engine/gtmworks-plugin')));
 }
 const packaged=[];
 for(const [first,second] of [['one','two'],['two','one']]) {
  git(repo,'checkout','-qB',`merged-${first}`,first);
  const merged=spawnSync('git',['-c','user.name=test','-c','user.email=test@example.com','merge','--no-edit',second],{cwd:repo,encoding:'utf8'});
  assert.equal(merged.status,0,`${second} merges into ${first} with no conflict: ${merged.stdout}${merged.stderr}`);
  assert.equal(git(repo,'diff','--name-only',base,'HEAD','--','lib/engine/gtmworks-plugin/plugin.yaml'),'','no tracked revision changed');
  const out=join(dir,`package-${first}`);
  const revision=pack(join(repo,'lib/engine/gtmworks-plugin'),out);
  assert.equal(revision,pluginRevision(await pluginFiles(join(repo,'lib/engine/gtmworks-plugin'))),'the package names the combined files\' revision');
  assert.equal(statedRevision(readFileSync(join(out,'plugin.yaml'),'utf8')),revision,'its plugin.yaml states it');
  packaged.push({revision,bytes:await bytes(out)});
 }
 assert.equal(packaged[0].bytes,packaged[1].bytes,'either order packages to the same bytes');
 assert.equal(packaged[0].revision,packaged[1].revision);
 for(const parent of ['base','one','two']) assert.notEqual(packaged[0].revision,revisions[parent],`the combined revision is not ${parent}'s`);
 assert.equal(git(repo,'status','--porcelain'),'','packaging writes nothing into the checkout');
});

test('writing the package twice leaves a checkout clean, keeps the folder an Engine mounts, and drops what the source no longer has', async t => {
 const dir=scratch(t);
 const repo=join(dir,'repo');
 mkdirSync(join(repo,'lib/engine'),{recursive:true});
 cpSync(source,join(repo,'lib/engine/gtmworks-plugin'),{recursive:true,filter:path=>!path.includes('__pycache__')});
 cpSync(join(root,'.gitignore'),join(repo,'.gitignore'));
 git(repo,'init','-q');
 git(repo,'add','.');
 git(repo,'commit','-qm','base');
 // Where the installer writes it (scripts/install.sh plugin_package): inside .engines/, which git ignores.
 const out='.engines/.gtmworks-plugin';
 const first=pack('lib/engine/gtmworks-plugin',out,repo);
 const folder=statSync(join(repo,out)).ino;
 const once=await bytes(join(repo,out));
 mkdirSync(join(repo,out,'gone'),{recursive:true});
 writeFileSync(join(repo,out,'gone/old.py'),'an earlier release\n');
 writeFileSync(join(repo,out,'old.py'),'an earlier release\n');
 assert.equal(pack('lib/engine/gtmworks-plugin',out,repo),first,'the same source writes the same revision');
 assert.equal(await bytes(join(repo,out)),once,'and the same bytes, nothing of an earlier package left');
 assert.equal(existsSync(join(repo,out,'gone')),false);
 assert.equal(statSync(join(repo,out)).ino,folder,'the folder itself is kept, so a running Engine\'s mount sees the new files');
 assert.equal(statSync(join(repo,out)).mode&0o777,0o755,'the Engine\'s user reads the folder');
 assert.equal(statSync(join(repo,out,'plugin.yaml')).mode&0o777,0o644,'and every file');
 assert.equal(statSync(join(repo,out,'dashboard')).mode&0o777,0o755);
 assert.equal(git(repo,'status','--porcelain'),'','the checkout stays clean');
 assert.equal(readFileSync(join(repo,'lib/engine/gtmworks-plugin/plugin.yaml'),'utf8'),readFileSync(join(source,'plugin.yaml'),'utf8'),'the source is never stamped');
 // The command line refuses to write the package over its own source.
 const over=spawnSync(process.execPath,[packer,'write','lib/engine/gtmworks-plugin','lib/engine/gtmworks-plugin'],{cwd:repo,encoding:'utf8'});
 assert.notEqual(over.status,0);
});

test('a manifest that already states a revision, as a release before #3206 kept it, has it replaced, never a second one added', () => {
 const plain='name: gtmworks\ndescription: "gtmworks: its tools."\nauthor: gtmworks\n';
 const stamped=stampedManifest(plain,'0123456789ab');
 assert.equal(stamped,'name: gtmworks\ndescription: "gtmworks: its tools. Revision 0123456789ab."\nauthor: gtmworks\n');
 assert.equal(statedRevision(stamped),'0123456789ab');
 assert.equal(statedRevision(plain),'');
 assert.equal(stampedManifest(stamped,'ba9876543210'),'name: gtmworks\ndescription: "gtmworks: its tools. Revision ba9876543210."\nauthor: gtmworks\n');
 assert.equal(stampedManifest(stamped,'0123456789ab'),stamped,'stamping again changes nothing');
 assert.throws(()=>stampedManifest('name: gtmworks\n','0123456789ab'),/no one-line quoted description/);
});
