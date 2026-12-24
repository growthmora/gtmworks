/**
 * An act on more things than one call takes: asked a part at a time, one after another, until every part is answered or one
 * is not taken, which leaves the rest unasked. A list longer than a call's limit is never cut and never refused whole.
 * `taken` are the answers of the parts that went, in order; `refused` is the one that did not, and `unanswered` holds its part
 * and every one after it.
 * @template Answer
 * @param {string[]} ids @param {number} most what one call takes
 * @param {(part:string[])=>Promise<Answer>} ask @param {(answer:Answer)=>boolean} taken
 * @returns {Promise<{taken:Answer[],refused:Answer|null,unanswered:string[]}>}
 */
export async function inParts(ids, most, ask, taken) {
 /** @type {Answer[]} */
 const answers = [];
 for (let from = 0; from < ids.length; from += most) {
  const answer = await ask(ids.slice(from, from + most));
  if (!taken(answer)) return { taken: answers, refused: answer, unanswered: ids.slice(from) };
  answers.push(answer);
 }
 return { taken: answers, refused: null, unanswered: [] };
}
