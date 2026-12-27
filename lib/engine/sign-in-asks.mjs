// How a box for a sign-in or a one-time code ended (#5402, ADR 0098), read from the tool's own answer in the session as gtmworks's
// plugin wrote it (gtmworks-plugin/vault.py), so gtmworks keeps nothing of it and a chat opened later says the same. The answer
// holds the site and never what was typed. Where each concern of the Conversation lives: docs/conversation-code.md.

/** Hermes's tool, which gtmworks's plugin offers in its own place. */
export const vaultTool='browser_vault';
const wants=/** @type {const} */({save_login:'login',enter_code:'code'});
const ends=/** @type {const} */({save_declined:'declined',code_declined:'declined',prompt_unavailable:'late',nobody_here:'nobody',save_failed:'unsaved'});
/** `nobody`: the Turn had no person in it (a Routine's run), or nobody had the chat open, so nobody
 * saw a box and the site is what was missing. `unsaved`: the Engine could not keep what was given.
 * @typedef {{want:'login'|'code',site:string,end:'given'|'declined'|'late'|'nobody'|'unsaved'}} SignInAsked */

/** @param {any} args the call's arguments, parsed @param {unknown} content the tool's answer @returns {SignInAsked|null} */
export function signInEnded(args,content) {
 const want=Object.hasOwn(wants,args?.action)?wants[/** @type {'save_login'} */(args.action)]:null;
 if(!want||typeof content!=='string') return null;
 // Hermes adds its own words after an answer a Turn was given twice.
 let answer; try { answer=JSON.parse(content.split('\n\n[Tool loop warning')[0]); } catch { return null; }
 const site=answer?.site; if(typeof site!=='string'||!site) return null;
 // One saved, and not filled since a person took the Screen or the page broke, was given all the same.
 if(answer.success===true||answer.saved===true) return {want,site,end:'given'};
 return Object.hasOwn(ends,answer.error_type)?{want,site,end:ends[/** @type {'save_declined'} */(answer.error_type)]}:null;
}
