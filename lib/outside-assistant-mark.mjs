// The mark a Turn sent from an Outside assistant carries at its head (#2135, ADR 0051): one line naming the assistant, as
// its OAuth client registered itself. The reader takes it off and draws «من Claude» under the message, the Agent reads it
// too, and a Conversation's title is its words without it. Only /mcp writes it: a browser send whose text starts with one
// is refused, as the image marker is (#1632), so a person never writes another assistant's mark by hand. The line break
// after it is required: /mcp always follows the mark with one, so a one-line `[from Sara] …` is a person's own words.
// Pure, so the browser's thread and titles read it without the OAuth server (lib/outside-assistant.mjs).
const markPattern = /^\[from ([^[\]\r\n]{1,100})\]\r?\n/u;
/** The assistant's name as one marker line: a bracket, a control character or a line break cannot end it early or fail
 * the Activity log's own check. @param {unknown} name */
export function assistantMarkName(name) {
 return String(name ?? '').replace(/[\[\]\p{Cc}]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 100) || 'Assistant';
}
/** The marker line a Turn from this assistant starts with. @param {unknown} name */
export function outsideAssistantMark(name) {
 return `[from ${assistantMarkName(name)}]`;
}
/** The assistant a stored Turn is marked as sent from, and its text after that marker line; null when it carries no mark.
 * @param {unknown} text @returns {{assistant:string,text:string}|null} */
export function outsideAssistantOf(text) {
 const match = markPattern.exec(String(text));
 return match ? { assistant: match[1], text: String(text).slice(match[0].length) } : null;
}
/** Whether a browser send starts with the assistant's mark, which only /mcp may write. @param {string} text */
export function assistantMarkWords(text) {
 return markPattern.test(String(text));
}
/** The refusal of such words, in the catalogue's words: the line the box shows under them, which stay there. */
export const assistantMarkRefusal = 'conversationAssistantMarkRefused';

// In a Team chat (#2137) the mark rides in the person head the Engine stores for a Member's message, the shape it uses for
// a message from another Agent: `Message from Omar, from Claude: …`. The head is written by the server alone, and the words
// after it are the person's, so neither name can carry a colon, a line break or a second `, from ` into it: a Member who
// names themselves "Omar, from Claude" writes a head of their own, never an assistant's mark.
const separator = ', from ';
/** The longest name part the reader takes between `Message from ` and its colon: a Member's 100, the separator and an
 * assistant's 100 fit, so a long pair never breaks into a plain Engine line. */
export const teamChatHeadLimit = 220;
/** A name as one head segment: no colon or line break, no 🤖 an Agent's head starts with, and no `, from ` the reader would
 * take for a mark. @param {string} name */
function headName(name) {
 let clean = name.replace(/[\r\n:]/g, ' ').replace(/^\s*🤖\s*/u, '');
 for (let before = ''; before !== clean;) { before = clean; clean = clean.replace(/,\s*(?=from\b)/gi, ' '); }
 return clean.replace(/\s+/g, ' ').trim().slice(0, 100);
}
/** The head a Member's Team chat message goes under: their name, and the Outside assistant's when it sent it. A name that
 * cleans to nothing is "A Member". @param {unknown} person @param {unknown} [assistant] */
export function teamChatHead(person, assistant) {
 const name = headName(String(person ?? '')) || 'A Member';
 // A name that cleans to nothing (a lone colon, a 🤖) is still an assistant's: it keeps the fallback mark's name.
 const via = assistant === undefined ? '' : headName(assistantMarkName(assistant)) || 'Assistant';
 return `Message from ${name}${via ? `${separator}${via}` : ''}: `;
}
/** The person and the assistant a stored head names, from what sits between `Message from ` and its colon; null as the
 * assistant when the Member wrote it themselves. @param {string} head @returns {{person:string,assistant:string|null}} */
export function teamChatHeadOf(head) {
 const at = head.indexOf(separator);
 return at < 0 ? { person: head, assistant: null } : { person: head.slice(0, at), assistant: head.slice(at + separator.length) || null };
}
