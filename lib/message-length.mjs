// The most characters of words one message carries (#1585): gtmworks's own request hygiene, not the Engine's (its chat
// socket and its Run API take any length). The box and the routes ask this one rule, so the line a person reads under
// the box and the refusal a route answers (`conversationTooLong`, never `conversationFailed`) are the same. A steer and
// a typed answer carry no more either.
export const messageChars = 20000;

/** Whether words are past the limit. @param {string} text @returns {boolean} */
export const messageTooLong = text => text.length > messageChars;

// The room a message's words take in a JSON body at most: JSON escapes a character as `\uXXXX` at worst (a control
// character or a lone surrogate), six characters each, so a body sized by this never refuses words within the limit.
export const messageJsonChars = messageChars * 6;
