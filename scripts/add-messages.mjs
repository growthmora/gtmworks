// Adds or replaces interface strings in their area's file (lib/messages/areas/<area>.en.json, #2523). The interface is
// English only (ADR 0070).
// Usage: node scripts/add-messages.mjs <area> <file.json>  where the file holds {"key": "English words", ...}
// A key goes to the named area, new or already there. A key another area defines is refused, naming that area: its words
// are that area's tickets', so run the command with that area (or edit the file by hand, for a word of `common`). An area
// that has no file yet is started: its file and its line in lib/messages/areas.mjs. Everything is checked before a file
// is written.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

const [area, input] = process.argv.slice(2);
if (!/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(area ?? '') || !input) throw new Error('Usage: node scripts/add-messages.mjs <area> <file.json>');
if (area === 'common') throw new Error('common holds only the words every screen says (scripts/i18n-common-keys.json): name the area of the screen that shows the words');
const directory = 'lib/messages/areas';
const added = JSON.parse(readFileSync(input, 'utf8'));
for (const [key, value] of Object.entries(added)) if (typeof value !== 'string' || !value.trim()) throw new Error(`${key} needs its English words, as a string`);
const names = readdirSync(directory).flatMap(file => file.match(/^(.+)\.en\.json$/)?.slice(1) ?? []);
const catalogues = Object.fromEntries(names.map(name => [name, JSON.parse(readFileSync(`${directory}/${name}.en.json`, 'utf8'))]));
for (const key of Object.keys(added)) {
  const owner = names.find(name => Object.hasOwn(catalogues[name], key));
  if (owner && owner !== area) throw new Error(`${key} is a word of the ${owner} area, not ${area}: run this with ${owner}${owner === 'common' ? ' (or edit common by hand)' : ''}, or give the word another key`);
}
let manifest;
const started = !names.includes(area);
if (started) {
  // The name of the area's import in lib/messages/areas.mjs: two areas must not make one.
  const binding = area.replace(/-([a-z0-9])/g, (_, letter) => letter.toUpperCase());
  manifest = readFileSync('lib/messages/areas.mjs', 'utf8');
  if (!manifest.includes('export const areas = {') || !/\n};\n$/.test(manifest)) throw new Error('lib/messages/areas.mjs no longer has the shape this script writes into: add the area by hand');
  if (new RegExp(`^import ${binding} `, 'm').test(manifest)) throw new Error(`${area} would import as ${binding}, a name another area of lib/messages/areas.mjs already has: name the area otherwise`);
  manifest = manifest.replace('export const areas = {', `import ${binding} from './areas/${area}.en.json' with { type: 'json' };\nexport const areas = {`);
  manifest = manifest.replace(/\n};\n$/, `\n ${/-/.test(area) ? `'${area}'` : area}: ${binding},\n};\n`);
}
const target = { ...(catalogues[area] ?? {}), ...added };
if (started) writeFileSync('lib/messages/areas.mjs', manifest);
writeFileSync(`${directory}/${area}.en.json`, `${JSON.stringify(target, null, 2)}\n`);
console.log(`added ${Object.keys(added).length} key(s) to ${area}`);
