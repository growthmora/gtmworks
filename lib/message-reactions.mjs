// Reactions on a message of a private Conversation (#1492; design-reference-conversation/NOTES.md, "Reactions"): the
// approved six, each a line mark with its name. Hermes keeps a reaction as an emoji on the message's own row of the
// Engine's session, one per author, `user` or `agent` (hermes_state_messages.py set_message_reaction,
// docs/engine-probes/message-reactions.md): each of the six is written there as an emoji, those Hermes Desktop's quick
// row offers where it has one (❤️ 👍 👎, apps/desktop/src/store/reactions.ts QUICK_REACTIONS) and its full picker's
// otherwise, so the Agent hears it as it hears a Desktop user's (the note at the start of its next Turn), and each is
// read back from it. gtmworks keeps none of it.

/** @typedef {'good'|'notRight'|'love'|'done'|'looking'|'idea'} Reaction */

/** The six, in the picker's order, with the emoji Hermes keeps for each. @type {readonly {id:Reaction,emoji:string}[]} */
export const reactions=Object.freeze([
 {id:'good',emoji:'👍'},
 {id:'notRight',emoji:'👎'},
 {id:'love',emoji:'❤️'},
 {id:'done',emoji:'✅'},
 {id:'looking',emoji:'👀'},
 {id:'idea',emoji:'💡'},
]);

/** @param {unknown} value @returns {value is Reaction} */
export const isReaction=value=>reactions.some(reaction=>reaction.id===value);

/** The emoji Hermes keeps for one of the six. @param {Reaction} reaction */
export const emojiOf=reaction=>/** @type {string} */(reactions.find(each=>each.id===reaction)?.emoji);

// An emoji read back as one of the six, its presentation selector aside (a heart is kept as ❤️ or as ❤). Any other emoji
// is none of the six, and is not drawn: the design draws the six alone. An Agent is offered those six and no other
// (#4567, lib/engine/gtmworks-plugin/reactions.py).
const bare=(/** @type {string} */ emoji)=>emoji.replace(/️/g,'');
/** @param {unknown} emoji @returns {Reaction|null} */
export const reactionOf=emoji=>typeof emoji==='string'?reactions.find(each=>bare(each.emoji)===bare(emoji.trim()))?.id??null:null;

/**
 * The person's own and the Agent's reaction on one of the Engine's message rows, from the row's
 * `display_metadata.reactions` as the Engine's session routes give it: `user` is the Conversation's person (a private
 * Conversation has one), `agent` its Agent. Null when it carries neither.
 * @param {unknown} metadata @returns {{mine:Reaction|null,agent:Reaction|null}|null}
 */
export function rowReactions(metadata) {
 const list=metadata&&typeof metadata==='object'?/** @type {{reactions?:unknown}} */(metadata).reactions:undefined;
 if(!Array.isArray(list)) return null;
 const by=(/** @type {string} */ author)=>reactionOf(list.find(each=>each&&typeof each==='object'&&each.author===author)?.emoji);
 const mine=by('user'); const agent=by('agent');
 return mine||agent?{mine,agent}:null;
}

/** The Agent's own reaction as a person's message carries it, in a private Conversation and a Team chat alike: a person does
 * not react to their own words. @param {unknown} metadata @returns {{reaction?:{mine:null,agent:Reaction}}} */
export function agentReaction(metadata) {
 const agent=rowReactions(metadata)?.agent;
 return agent?{reaction:{mine:null,agent}}:{};
}
