import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emojiOf, isReaction, reactionOf, reactions, rowReactions } from '../lib/message-reactions.mjs';

// #1492: the approved six are kept by the Engine as emoji on a message's row, and read back from it.
test('each of the six is kept as one emoji and read back as itself, a heart with or without its presentation selector',()=>{
 assert.deepEqual(reactions.map(each=>each.id),['good','notRight','love','done','looking','idea']);
 for(const {id} of reactions) assert.equal(reactionOf(emojiOf(id)),id);
 assert.equal(reactionOf('❤'),'love');
 assert.equal(reactionOf('😂'),null,'an emoji outside the six is none of them');
 assert.equal(isReaction('good'),true); assert.equal(isReaction('👍'),false); assert.equal(isReaction(null),false);
});

test('a row\'s reactions are its person\'s own and its Agent\'s, by their author; one outside the six is left out',()=>{
 assert.deepEqual(rowReactions({reactions:[{emoji:'✅',author:'user',at:1,seen:true},{emoji:'👀',author:'agent'}]}),{mine:'done',agent:'looking'});
 assert.deepEqual(rowReactions({reactions:[{emoji:'😂',author:'agent'},{emoji:'💡',author:'user'}]}),{mine:'idea',agent:null});
 assert.equal(rowReactions({reactions:[{emoji:'😂',author:'agent'}]}),null);
 assert.equal(rowReactions({submission_id:'run_1'}),null);
 assert.equal(rowReactions(undefined),null);
});
