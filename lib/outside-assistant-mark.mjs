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
