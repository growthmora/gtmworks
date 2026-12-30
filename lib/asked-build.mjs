// A build an Agent asks a person to start (#5027, ADR 0089), as gtmworks's server and page know one from every other Permission
// request of the Engine: by its words. The plugin raises it (lib/engine/gtmworks-plugin/builds.py `checked`), three lines: the
// mark and what it does, the issue, and the issue's title. A Team chat's prompt carries no rule key (docs/engine-probes/
// plugin-approval.md, B8), so the words are what both kinds of chat have. Anything that begins with the mark is answered as a build is.
// It is drawn as one only when the Engine says a plugin asked it, so words an Agent chose never hide the command they come with.
const words=/^gtmworks build: (label|words|comment|sub-issue|reopen|coding-agent)\n([A-Za-z0-9._-]{1,100}\/[A-Za-z0-9._-]{1,100})#([1-9]\d{0,17})\n([^\n]+)$/;
const mark='gtmworks build: ';
const ofPlugin=/^<[^<>\s]+> \(plugin approval rule\)$/;

/** @typedef {'label'|'words'|'comment'|'sub-issue'|'reopen'|'coding-agent'} BuildAct */
/** @typedef {{act:BuildAct,repository:string,number:number,title:string}} BuildRequest */

/** Whether a Permission request is answered as a build's, also one whose words cannot be read whole.
 * @param {{description?:unknown}} asked */
export const isBuild=({description})=>typeof description==='string'&&description.trimStart().startsWith(mark.trimEnd());

/** What a build's request says, or null for any other request. @param {{description?:unknown,command?:unknown}} asked @returns {BuildRequest|null} */
export function buildOf(asked) {
 const read=typeof asked.command==='string'&&ofPlugin.test(asked.command)?words.exec(String(asked.description)):null;
 return read?{act:/** @type {BuildAct} */(read[1]),repository:read[2],number:Number(read[3]),title:read[4]}:null;
}

/** Where a person reads the issue. @param {{repository:string,number:number}} build */
export const buildLink=({repository,number})=>`https://github.com/${repository}/issues/${number}`;

/** @typedef {'once'|'session'|'always'|'deny'} Choice */
/** The choices a person may send on a request, of those it offers and those their Role may send: a build is allowed by an
 * Administrator only, and by nobody for longer than once. @param {{description?:unknown,command?:unknown}} asked
 * @param {readonly Choice[]} may what the person's Role may send (permission_choices) @param {boolean} administrator @returns {Choice[]} */
export const choicesFor=(asked,may,administrator)=>isBuild(asked)?may.filter(choice=>choice==='deny'||choice==='once'&&administrator):[...may];
