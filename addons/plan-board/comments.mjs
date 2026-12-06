// A Plan card's comments (#1376, spec #1365 story 50): what the store and the page agree on. A comment is Markdown, at most
// 16384 characters; a person it mentions is written in it as a description writes one, [@Name](mention:<their id>), which
// the page shows with their name as the board has it now; and the emoji people react with are a fixed set of Unicode ones (the database checks the same set,
// migrations/0009_comments_watching.sql). An Agent picked for the writer is mentioned the same way, [@Name](agent:<its id>) (#1384).
import './public/markdown.js';

/** The longest comment, in characters. */
export const longestComment=16384;
/** The emoji a person may react to a comment with, in the order the picker offers them. */
export const reactions=Object.freeze(['👍','👏','❤️','😂','🎉','😮','👀','✅']);
/** A mention as a comment's text holds it, as public/markdown.js reads one. */
const mentionPattern=/\[@[^\]\n]+\]\(mention:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\)/gi;
/** The people a comment's text mentions, each once, in the order first mentioned. @param {string} body */
export const mentionsIn=body=>[...new Set([...body.matchAll(mentionPattern)].map(match=>match[1].toLowerCase()))];
/** Each Agent a piece of the read comment mentions, in order. @param {unknown} piece @param {string[]} into */
const agentsOf=(piece,into)=>{
 if(Array.isArray(piece)) for(const one of piece) agentsOf(one,into);
 else if(piece&&typeof piece==='object') {
  if(/** @type {any} */(piece).kind==='agent') into.push(/** @type {any} */(piece).agent);
  else for(const value of Object.values(piece)) agentsOf(value,into);
 }
 return into;
};
/**
 * The Agents a comment's text mentions (#1384), [@Name](agent:<the Agent's id>), each once, in the order first mentioned:
 * read as public/markdown.js reads the comment for the page, so one written in code, or escaped, mentions nobody.
 * @param {string} body
 */
export const agentMentionsIn=body=>[...new Set(agentsOf(/** @type {any} */(globalThis).planBoardMarkdown.read(body),[]))];
