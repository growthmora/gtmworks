// The most characters a comment, an answer or a Send back reason on a Card takes (#1745): the Card description's own
// 20,000. The boxes stop at it, and a longer text that reaches a route is `cardTooLong`, never `cardInvalid`.
export const commentLimit=20000;
