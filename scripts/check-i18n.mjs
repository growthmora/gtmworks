import ts from 'typescript';
import { readdirSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { areas } from '../lib/messages/areas.mjs';

// The Role is Administrator (#902). The install owner and the CLI's --owner flag are not the Role.
const oldRoleName=/(?<![Ii]nstall[\s-]+|--)\b[Oo]wners?\b/i;
// A decision's number is the developers' own: a person reads the fact, and the number stays in a code comment (#4555).
// The What's new entries are held to it too (tests/updates.test.mjs, #4586).
export const decisionNumber=/\bADRs?(?![A-Za-z])/;
// The interface is English only (ADR 0070): a catalogue is one English file.
export function catalogueProblems(en) {
 const problems=[];
 for(const key of Object.keys(en)) {
  if(typeof en[key]!=='string'||!en[key].trim()) problems.push(`en: missing or empty message ${key}`);
  else if(oldRoleName.test(en[key])) problems.push(`en: ${key} names the Administrator Role by its old name, Owner (#902)`);
  else if(decisionNumber.test(en[key])) problems.push(`en: ${key} names an ADR, which means nothing to the person reading: say the fact, and keep the number in a code comment (#4555)`);
 }
 return problems;
}

// Product wordmark, the design thumbnail glyph, and the headings a whiteboard's details are read by and written with in the
// board's own language (#5239: a person's content, no interface text) are the only text exceptions.
const textAllowlist={'app/shell.tsx':['gtm','works'],'app/sign-in/page.tsx':['gtm','works'],'app/auth/accept/page.tsx':['gtm','works'],'app/first-run/page.tsx':['gtm','works'],'app/first-run/not-found.tsx':['gtm','works'],'app/first-owner/page.tsx':['gtm','works'],'app/join/page.tsx':['gtm','works'],'app/forgot-password/page.tsx':['gtm','works'],'app/password/page.tsx':['gtm','works'],'app/no-company/page.tsx':['gtm','works'],'app/oauth/consent/page.tsx':['gtm','works'],'app/c/[slug]/[[...section]]/approvals.tsx':['Aa'],
 'lib/whiteboards/levels.mjs':['ليه','الأرقام','مش هنعمل إيه','هنعمل إيه','الدليل','البدايل','المقياس','إمتى نغيّر رأينا','المطلوب','يخلص لما']};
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
// its English file. `kind` names what the catalogue is in a problem's words. A file in another language is refused: the
// interface is English only (ADR 0070).
export function splitCatalogueProblems(directory='lib/messages', kind='split catalogue') {
 const problems=[];
 for(const file of readdirSync(directory).sort()) {
  const match=file.match(/^(.+)\.(\w+)\.json$/);
  if(!match) continue;
  const [,name,language]=match, path=`${directory}/${file}`;
  if(language!=='en') { problems.push(`${name}: ${path} is not English, and the interface is English only (ADR 0070)`); continue; }
  const parsed=JSON.parse(readFileSync(path,'utf8'));
  if(!parsed||typeof parsed!=='object'||Array.isArray(parsed)) { problems.push(`${name}: ${path} holds no message catalogue`); continue; }
  problems.push(...catalogueProblems(parsed).map(problem=>`${name}: ${problem}`));
 }
 return problems;
}
// The words every route loads are one file per area (#2523, lib/messages/areas.mjs), so a ticket edits its own area's
// file and no other ticket's. `shared` is the keys `common` may hold, the words every screen says (a weekday, Save,
// Cancel): a new word is the area's of the screen that shows it, and joins `common` only by joining that list, on purpose.
export function areaProblems(directory='lib/messages/areas', listed=areas, shared=[]) {
 const problems=splitCatalogueProblems(directory,'area');
 const onDisk=new Set();
 for(const file of readdirSync(directory)) { const match=file.match(/^(.+)\.en\.json$/); if(match) onDisk.add(match[1]); else if(!/^.+\.\w+\.json$/.test(file)) problems.push(`${directory}/${file}: an area's words are <area>.en.json`); }
 for(const name of [...onDisk].sort()) if(!Object.hasOwn(listed,name)) problems.push(`${name}: its file has no line in lib/messages/areas.mjs, so no screen shows its words`);
 const owners=new Map();
 for(const name of Object.keys(listed).sort()) {
  if(!onDisk.has(name)) { problems.push(`${name}: lib/messages/areas.mjs lists an area with no file in ${directory}`); continue; }
  const file=`${directory}/${name}.en.json`;
  if(!isDeepStrictEqual(JSON.parse(readFileSync(file,'utf8')),listed[name])) { problems.push(`${name}: lib/messages/areas.mjs loads another file than ${file} as its words`); continue; }
  for(const key of Object.keys(listed[name])) owners.set(key,[...(owners.get(key)??[]),name]);
 }
 for(const [key,names] of owners) if(names.length>1) problems.push(`${key}: defined in more than one area (${names.join(', ')}); a key lives in the one area that shows it`);
 for(const key of Object.keys(listed.common??{})) if(!shared.includes(key)) problems.push(`common: ${key} is not a word every screen says; put it in the area of the screen that shows it, or start that area's file (lib/messages/areas.mjs). Only a word every screen says joins scripts/i18n-common-keys.json`);
 return [...new Set(problems)];
}
export function checkI18n() {
 const problems=areaProblems('lib/messages/areas',areas,JSON.parse(readFileSync('scripts/i18n-common-keys.json','utf8')));
 // Strings used only by one component live in their own pair so the browser bundle does not carry them.
 problems.push(...splitCatalogueProblems());
 for(const file of [...files('app'),...files('lib'),...files('components'),...files('device')].filter(file=>/\.(tsx?|mjs)$/.test(file)&&!file.endsWith('.d.mts'))) problems.push(...literalProblems(file,readFileSync(file,'utf8')));
 return problems;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
 const problems=checkI18n();
 for(const problem of problems) console.error(problem);
 console.log(`i18n check: ${problems.length} problem(s)`);
 process.exitCode=problems.length?1:0;
}
