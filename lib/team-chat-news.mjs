// Which of an Agent's team chats hold something new for the reader (#1028, spec #1017): the chat's last message is newer
// than the moment they last opened it, or they never opened it. `chats` is each Agent's Bot Chat as the Engine's session
// list last held it (its last activity and how many messages it holds); a chat the list does not hold, with no time, or
// holding no message is never marked. `opened` is when the reader last opened each, from gtmworks's own row. The answer
// is each marked Agent with the time of its chat's last message, which the browser keeps to leave a chat open unmarked.
/** @param {{chats:Map<string,{at:string|null,messages:number|null}>,opened:Map<string,string>}} read @returns {Record<string,string>} */
export function teamChatNews({chats,opened}) {
 /** @type {Record<string,string>} */
 const news={};
 for(const [agent,chat] of chats) {
  if(!chat.at||chat.messages===0) continue;
  const last=Date.parse(chat.at); if(!Number.isFinite(last)) continue;
  const seen=opened.get(agent); const at=seen?Date.parse(seen):Number.NaN;
  if(!Number.isFinite(at)||last>at) news[agent]=chat.at;
 }
 return news;
}
