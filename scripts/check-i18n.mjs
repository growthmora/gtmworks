import ts from 'typescript';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { areas } from '../lib/messages/areas.mjs';

// The Role is Administrator / أدمن (#902). The install owner (صاحب التثبيت) and the CLI's --owner flag are not the Role.
const oldRoleName={en:/(?<![Ii]nstall[\s-]+|--)\b[Oo]wners?\b/i,ar:/مالك(?:ًا|ون|ين|ي|ة|و|ها|ه|هم)?(?![\p{L}\u064B-\u0652])|صاحب (?:ال)?شركة/u};
export function catalogueProblems(en, ar) {
 const problems=[];
 for(const key of new Set([...Object.keys(en),...Object.keys(ar)])) {
  for(const [language,messages] of [['en',en],['ar',ar]]) if(typeof messages[key]!=='string'||!messages[key].trim()) problems.push(`${language}: missing or empty message ${key}`);
  if(typeof en[key]==='string'&&typeof ar[key]==='string') {
   const parameters=value=>[...value.matchAll(/\{\d+\}/g)].map(match=>match[0]).sort().join(',');
   if(parameters(en[key])!==parameters(ar[key])) problems.push(`${key}: interpolation parameters differ`);
  }
  if(typeof en[key]==='string'&&oldRoleName.en.test(en[key])) problems.push(`en: ${key} names the Administrator Role by its old name, Owner (#902)`);
  if(typeof ar[key]==='string'&&oldRoleName.ar.test(ar[key])) problems.push(`ar: ${key} names the Administrator Role by its old name, مالك (#902)`);
 }
 return problems;
}

// Product wordmark and the design thumbnail glyph are the only text exceptions.
const textAllowlist={'app/shell.tsx':['gtm','works'],'app/sign-in/page.tsx':['gtm','works'],'app/first-run/page.tsx':['gtm','works'],'app/first-owner/page.tsx':['gtm','works'],'app/join/page.tsx':['gtm','works'],'app/forgot-password/page.tsx':['gtm','works'],'app/password/page.tsx':['gtm','works'],'app/no-company/page.tsx':['gtm','works'],'app/oauth/consent/page.tsx':['gtm','works'],'app/c/[slug]/[[...section]]/approvals.tsx':['Aa']};
const visibleAttributes=new Set(['aria-label','aria-description','aria-valuetext','title','placeholder','alt']);
export function literalProblems(file, source) {
 const tree=ts.createSourceFile(file,source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
 const problems=[];
 const hasWords=value=>/[\p{L}\p{N}]/u.test(value);
 const report=(node,value)=>{
  if(!hasWords(value)||textAllowlist[file]?.includes(value.trim())) return;
  const {line}=tree.getLineAndCharacterOfPosition(node.getStart(tree));
  problems.push(`${file}:${line+1}: UI literal must come from the catalogue: ${value.trim()}`);
 };
 function rendered(node) {
  if(ts.isStringLiteral(node)||ts.isNoSubstitutionTemplateLiteral(node)) report(node,node.text);
  else if(ts.isTemplateExpression(node)) {report(node,[node.head.text,...node.templateSpans.map(span=>span.literal.text)].join(''));}
  else if(ts.isConditionalExpression(node)) {rendered(node.whenTrue);rendered(node.whenFalse);}
  else if(ts.isBinaryExpression(node)) {if(node.operatorToken.kind!==ts.SyntaxKind.AmpersandAmpersandToken) rendered(node.left);rendered(node.right);}
  else if(ts.isParenthesizedExpression(node)) rendered(node.expression);
  else if(ts.isArrayLiteralExpression(node)) node.elements.forEach(rendered);
 }
 function visit(node) {
  if(ts.isJsxText(node)) report(node,node.text);
  if(ts.isJsxExpression(node)&&node.expression&&!ts.isJsxAttribute(node.parent)) rendered(node.expression);
  if(ts.isJsxAttribute(node)&&visibleAttributes.has(node.name.getText(tree))&&node.initializer) {
   if(ts.isStringLiteral(node.initializer)) report(node.initializer,node.initializer.text);
   else if(ts.isJsxExpression(node.initializer)&&node.initializer.expression) rendered(node.initializer.expression);
  }
  // Arabic labels hidden in arrays, maps, errors or helpers also belong in the catalogue.
  if((ts.isStringLiteral(node)||ts.isNoSubstitutionTemplateLiteral(node)||ts.isTemplateHead(node)||ts.isTemplateMiddle(node)||ts.isTemplateTail(node))&&/[\u0621-\u064a]/.test(node.text)) report(node,node.text);
  ts.forEachChild(node,visit);
 }
 visit(tree);
 return [...new Set(problems)];
}
function files(directory) {return readdirSync(directory,{withFileTypes:true}).flatMap(entry=>entry.isDirectory()?files(`${directory}/${entry.name}`):[`${directory}/${entry.name}`]);}
// The split catalogues are found by their files, so no second list of their names can fall behind: a name is one with
// either language's file beside the other's. `kind` names what the pair is in a problem's words.
export function splitCatalogueProblems(directory='lib/messages', kind='split catalogue') {
 const names=new Set(readdirSync(directory).flatMap(file=>{ const match=file.match(/^(.+)\.(?:en|ar)\.json$/); return match?[match[1]]:[]; }));
 const problems=[];
 for(const name of [...names].sort()) {
  const messages={};
  for(const language of ['en','ar']) {
   const file=`${directory}/${name}.${language}.json`;
   if(!existsSync(file)) { problems.push(`${name}: a ${kind} needs both languages, and ${file} is missing`); continue; }
   const parsed=JSON.parse(readFileSync(file,'utf8'));
   if(!parsed||typeof parsed!=='object'||Array.isArray(parsed)) { problems.push(`${name}: ${file} holds no message catalogue`); continue; }
   messages[language]=parsed;
  }
  if(messages.en&&messages.ar) problems.push(...catalogueProblems(messages.en,messages.ar).map(problem=>`${name}: ${problem}`));
 }
 return problems;
}
// The words every route loads are one pair of files per area (#2523, lib/messages/areas.mjs), so a ticket edits its own
// area's pair and no other ticket's. `shared` is the keys `common` may hold, the words every screen says (a weekday, Save,
// Cancel): a new word is the area's of the screen that shows it, and joins `common` only by joining that list, on purpose.
export function areaProblems(directory='lib/messages/areas', listed=areas, shared=[]) {
 const problems=splitCatalogueProblems(directory,'area');
 const files=readdirSync(directory),onDisk=new Set();
 for(const file of files) { const match=file.match(/^(.+)\.(?:en|ar)\.json$/); if(match) onDisk.add(match[1]); else problems.push(`${directory}/${file}: an area's words are <area>.en.json and <area>.ar.json, both`); }
 for(const name of [...onDisk].sort()) if(!Object.hasOwn(listed,name)) problems.push(`${name}: its files have no line in lib/messages/areas.mjs, so no screen shows its words`);
 const owners={};
 for(const name of Object.keys(listed).sort()) {
  if(!onDisk.has(name)) { problems.push(`${name}: lib/messages/areas.mjs lists an area with no files in ${directory}`); continue; }
  for(const language of ['en','ar']) {
   const file=`${directory}/${name}.${language}.json`;
   if(!existsSync(file)) continue;
   if(!isDeepStrictEqual(JSON.parse(readFileSync(file,'utf8')),listed[name][language])) { problems.push(`${name}: lib/messages/areas.mjs loads another file than ${file} as its ${language} words`); continue; }
   for(const key of Object.keys(listed[name][language])) {
    const byKey=owners[language]??(owners[language]=new Map());
    byKey.set(key,[...(byKey.get(key)??[]),name]);
   }
  }
 }
 for(const [language,byKey] of Object.entries(owners)) for(const [key,names] of byKey) if(names.length>1) problems.push(`${key}: defined in more than one area (${names.join(', ')}) in ${language}; a key lives in the one area that shows it`);
 for(const language of ['en','ar']) for(const key of Object.keys(listed.common?.[language]??{})) if(!shared.includes(key)) problems.push(`common: ${key} is not a word every screen says; put it in the area of the screen that shows it, or start that area's files (lib/messages/areas.mjs). Only a word every screen says joins scripts/i18n-common-keys.json`);
 return [...new Set(problems)];
}
export function checkI18n() {
 const problems=areaProblems('lib/messages/areas',areas,JSON.parse(readFileSync('scripts/i18n-common-keys.json','utf8')));
 // Strings used only by one component live in their own pair so the browser bundle does not carry them.
 problems.push(...splitCatalogueProblems());
 for(const file of [...files('app'),...files('lib'),...files('components')].filter(file=>/\.(tsx?|mjs)$/.test(file)&&!file.endsWith('.d.mts'))) problems.push(...literalProblems(file,readFileSync(file,'utf8')));
 return problems;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
 const problems=checkI18n();
 for(const problem of problems) console.error(problem);
 console.log(`i18n check: ${problems.length} problem(s)`);
 process.exitCode=problems.length?1:0;
}
