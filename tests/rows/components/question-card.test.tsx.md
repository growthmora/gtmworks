file: `components/question-card.test.tsx`
promise: An Agent's open question shows the question, the hint and one button per choice lettered A B C D in English and the first four Arabic letters in Arabic, with 2 and with 4 choices, reached in order by keyboard; the main Agent's is the reference's chip card instead (#143): the question, one chip per choice and "or type the answer below", a chip answering once with the outcome line and its check, and any other Agent's still lettered; a pick sends its card, the choice's index and the card's one key once, reads Answered at once and settles only where it was answered; a refused pick gives the choices back and sends the same key again; an answered card keeps only the answer, with its letter when it is a choice (typed words equal to one included) and the check, and typed words that are no choice with no letter; a closed question says so in one line; an open-ended or multi-select question is answered in words; in the chat the question the open Run waits on, read from the Conversation's live read (#878)
promise, draws the chips for the main Agent and the letters for another, and an answer the Engine no longer waited for is the person's turn with a note that it was not delivered, in English and Arabic.
promise: A several-pick question the reader may not answer shows its choices under the team's wait line with nothing to press; a Channel's card left with Channels (#923).
promise: An Arabic question that starts with an English word is laid out right to left, open, answered or closed, lettered or the main Agent's chips, its English runs isolated, and an English choice on it is laid out left to right (#1042).
promise: (#138, #143)
promise: Each part of a question of several parts has a Skip a finger can hit.
runtime: 1 s
also guarded by: conversation-steer.spec.ts (a pick or typed words reaching the waiting Run)
also guarded by; engine-conversation.spec.ts (the rows the card is drawn from)
decision: new
