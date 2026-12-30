// A person's message as something named it before a read of the session drew it (#4477): the open Turn, a send, a press. The
// Engine may have written the session's rows again since, so its own `uid` says which message it is, whatever row it is on; its
// row says so only where either side knows no uid. Never its words: a person may send the same words twice. A request the Engine
// wrote again behind a compaction's summary is a new row with a new uid that names the ones it stands for (`standsFor`, #5220,
// lib/compaction-carrier.mjs), and is the message any of them names.

/** @typedef {{row?:number|null,uid?:string|null,standsFor?:readonly string[]}} NamedMessage */

/** Every uid a message is known by. @param {NamedMessage} message @returns {string[]} */
export const uidsOf=({uid,standsFor=[]})=>uid?[uid,...standsFor]:[];

/** Whether a drawn message is the one named. @param {{row?:number,uid?:string,standsFor?:readonly string[]}} message @param {NamedMessage|null|undefined} named */
export const sameMessage=(message,named)=>!!named&&(message.uid&&named.uid?uidsOf(message).some(uid=>uidsOf(named).includes(uid)):message.row!==undefined&&message.row===named.row);

/** The row a read of the session holds the named message on now; the row it was named by while no read holds it.
 * @param {readonly {author?:string,row?:number,uid?:string,standsFor?:readonly string[]}[]} messages @param {NamedMessage|null|undefined} named @returns {number|null} */
export const rowInRead=(messages,named)=>messages.find(message=>message.author==='person'&&sameMessage(message,named))?.row??named?.row??null;
