// Writes the probe's managed configuration (#1039): the install's own scripts/engine-managed.yml with the probe's
// additions deep-merged over it, as the Engine merges a managed layer (a mapping recurses, anything else replaces).
//
//   node managed.mjs <out> install [additions] [plugins] [plugins-pinned] [no-external-dirs]
//
// `plugins` adds `plugins.enabled: [gtmworks]`, `plugins-pinned` also `plugins.disabled: []`, and `no-external-dirs`
// takes `skills.external_dirs` out of the additions again. Not part of the product.
import {readFileSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname,join} from 'node:path';
import {createRequire} from 'node:module';
const here=dirname(fileURLToPath(import.meta.url));
const repo=join(here,'..','..','..');
const {load,dump}=createRequire(join(repo,'package.json'))('js-yaml');
const merge=(base,over)=>{
 const out={...base};
 for(const [key,value] of Object.entries(over)) out[key]=value&&typeof value==='object'&&!Array.isArray(value)&&out[key]&&typeof out[key]==='object'&&!Array.isArray(out[key])?merge(out[key],value):value;
 return out;
};
export function managed(parts) {
 let config=load(readFileSync(join(repo,'scripts','engine-managed.yml'),'utf8'));
 // #1056: an install's managed file now names gtmworks's plugin, mounted with the install. The probe's first start is
 // the Engine with no `plugins` key (question 3), so the install's key is taken out; `plugins` and `plugins-pinned` add
 // the probe's own back, as the probe changes the file between starts.
 delete config.plugins;
 if(parts.includes('additions')) config=merge(config,load(readFileSync(join(here,'managed-additions.yaml'),'utf8')));
 if(parts.includes('no-external-dirs')) delete config.skills.external_dirs;
 if(parts.includes('plugins')) config=merge(config,{plugins:{enabled:['gtmworks']}});
 if(parts.includes('plugins-pinned')) config=merge(config,{plugins:{enabled:['gtmworks'],disabled:[]}});
 return `# Written by docs/engine-probes/profile-setup/managed.mjs (${parts.join(', ')})\n${dump(config,{lineWidth:200})}`;
}
// Rewritten in place, so the file bind-mounted into the Engine keeps its inode and the next start reads the new text.
export const writeManaged=(file,parts)=>writeFileSync(file,managed(parts));
if(process.argv[1]===fileURLToPath(import.meta.url)) writeManaged(process.argv[2],process.argv.slice(3));
