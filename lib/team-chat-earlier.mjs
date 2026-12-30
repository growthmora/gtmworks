// How much one load of a Team chat's earlier messages brings (#5142): the server reaches back until its page holds this many
// (lib/team-chat.ts teamChatPage), and the page goes on asking until it drew them (app/c/[slug]/team/[agent]/team-chat.tsx).
import { isSaid, says } from './team-chat-marks.mjs';

/** The fewest messages one load draws, unless the chat starts first. */
export const earlierLeast=3;
/** How many of these messages are a person's or an Agent's words. A stopped Turn's Steps alone, a card and the Engine's lines are none.
 * @param {readonly {id:number,author:string,kind?:string,body:string,files?:readonly unknown[],missed?:readonly unknown[]}[]} messages */
export const wordsIn=messages=>messages.filter(message=>isSaid(message)&&says(message)).length;
