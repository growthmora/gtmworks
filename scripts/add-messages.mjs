// Adds or replaces interface strings in both languages at once, so every key lands in English and Arabic together, in
// its area's pair of files (lib/messages/areas/<area>.en.json and <area>.ar.json, #2523).
// Usage: node scripts/add-messages.mjs <area> <file.json>  where the file holds {"key": {"en": "...", "ar": "..."}, ...}
// A key goes to the named area, new or already there. A key another area defines is refused, naming that area: its words
// are that area's tickets', so run the command with that area (or edit the file by hand, for a word of `common`). An area
// that has no files yet is started: its pair and its lines in lib/messages/areas.mjs. Everything is checked before a file
// is written.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

const [area, input] = process.argv.slice(2);
if (!/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(area ?? '') || !input) throw new Error('Usage: node scripts/add-messages.mjs <area> <file.json>');
if (area === 'common') throw new Error('common holds only the words every screen says (scripts/i18n-common-keys.json): name the area of the screen that shows the words');
const directory = 'lib/messages/areas';
const added = JSON.parse(readFileSync(input, 'utf8'));
for (const [key, values] of Object.entries(added)) if (typeof values?.en !== 'string' || typeof values?.ar !== 'string') throw new Error(`${key} needs both en and ar`);
const read = (name, language) => JSON.parse(readFileSync(`${directory}/${name}.${language}.json`, 'utf8'));
const names = readdirSync(directory).flatMap(file => file.match(/^(.+)\.en\.json$/)?.slice(1) ?? []);
const catalogues = Object.fromEntries(names.map(name => [name, { en: read(name, 'en'), ar: read(name, 'ar') }]));
for (const key of Object.keys(added)) {
  const owner = names.find(name => Object.hasOwn(catalogues[name].en, key) || Object.hasOwn(catalogues[name].ar, key));
  if (owner && owner !== area) throw new Error(`${key} is a word of the ${owner} area, not ${area}: run this with ${owner}${owner === 'common' ? ' (or edit common by hand)' : ''}, or give the word another key`);
}
let manifest;
const started = !names.includes(area);
if (started) {
  // The names of the area's two imports in lib/messages/areas.mjs: two areas must not make one.
  const binding = area.replace(/-([a-z0-9])/g, (_, letter) => letter.toUpperCase());
  manifest = readFileSync('lib/messages/areas.mjs', 'utf8');
  if (!manifest.includes('export const areas = {') || !/\n};\n$/.test(manifest)) throw new Error('lib/messages/areas.mjs no longer has the shape this script writes into: add the area by hand');
  if (manifest.includes(`import ${binding}En `)) throw new Error(`${area} would import as ${binding}, a name another area of lib/messages/areas.mjs already has: name the area otherwise`);
  manifest = manifest.replace('export const areas = {', `import ${binding}En from './areas/${area}.en.json' with { type: 'json' };\nimport ${binding}Ar from './areas/${area}.ar.json' with { type: 'json' };\nexport const areas = {`);
  manifest = manifest.replace(/\n};\n$/, `\n ${/-/.test(area) ? `'${area}'` : area}: { en: ${binding}En, ar: ${binding}Ar },\n};\n`);
}
const target = catalogues[area] ?? { en: {}, ar: {} };
for (const [key, values] of Object.entries(added)) for (const language of ['en', 'ar']) target[language][key] = values[language];
if (started) writeFileSync('lib/messages/areas.mjs', manifest);
for (const language of ['en', 'ar']) writeFileSync(`${directory}/${area}.${language}.json`, `${JSON.stringify(target[language], null, 2)}\n`);
console.log(`added ${Object.keys(added).length} key(s) to ${area}, en and ar`);
