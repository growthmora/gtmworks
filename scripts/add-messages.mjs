// Adds or replaces interface strings in both languages at once, so every key lands in English and Arabic together, in
// its area's pair of files (lib/messages/areas/<area>.en.json and <area>.ar.json, #2523).
// Usage: node scripts/add-messages.mjs <area> <file.json>  where the file holds {"key": {"en": "...", "ar": "..."}, ...}
// A key an area already defines is replaced where it is, whatever the area named; a new key goes to the named area. An
// area that has no files yet is started: its pair and its lines in lib/messages/areas.mjs.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';

const [area, input] = process.argv.slice(2);
if (!/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(area ?? '') || !input) throw new Error('Usage: node scripts/add-messages.mjs <area> <file.json>');
if (area === 'common') throw new Error('common holds only the words every screen says (scripts/i18n-common-keys.json): name the area of the screen that shows the words');
const directory = 'lib/messages/areas';
const added = JSON.parse(readFileSync(input, 'utf8'));
for (const [key, values] of Object.entries(added)) if (typeof values?.en !== 'string' || typeof values?.ar !== 'string') throw new Error(`${key} needs both en and ar`);
if (!existsSync(`${directory}/${area}.en.json`)) {
  const camel = area.replace(/-([a-z0-9])/g, (_, letter) => letter.toUpperCase());
  let manifest = readFileSync('lib/messages/areas.mjs', 'utf8');
  if (!manifest.includes('export const areas = {') || !/\n};\n$/.test(manifest)) throw new Error('lib/messages/areas.mjs no longer has the shape this script writes into: add the area by hand');
  manifest = manifest.replace('export const areas = {', `import ${camel}En from './areas/${area}.en.json' with { type: 'json' };\nimport ${camel}Ar from './areas/${area}.ar.json' with { type: 'json' };\nexport const areas = {`);
  manifest = manifest.replace(/\n};\n$/, `\n ${/-/.test(area) ? `'${area}'` : area}: { en: ${camel}En, ar: ${camel}Ar },\n};\n`);
  writeFileSync('lib/messages/areas.mjs', manifest);
  for (const language of ['en', 'ar']) writeFileSync(`${directory}/${area}.${language}.json`, '{}\n');
}
const names = readdirSync(directory).flatMap(file => file.match(/^(.+)\.en\.json$/)?.slice(1) ?? []);
for (const language of ['en', 'ar']) {
  const catalogues = Object.fromEntries(names.map(name => [name, JSON.parse(readFileSync(`${directory}/${name}.${language}.json`, 'utf8'))]));
  const touched = new Set();
  for (const [key, values] of Object.entries(added)) {
    const owner = names.find(name => Object.hasOwn(catalogues[name], key)) ?? area;
    catalogues[owner][key] = values[language];
    touched.add(owner);
  }
  for (const name of touched) writeFileSync(`${directory}/${name}.${language}.json`, `${JSON.stringify(catalogues[name], null, 2)}\n`);
}
console.log(`added ${Object.keys(added).length} key(s) to en and ar`);
