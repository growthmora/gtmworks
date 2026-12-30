import { createHash } from 'node:crypto';
import { sessionId, whoOf } from '../agent-turn.mjs';
import { companyOf } from '../agent-reports.mjs';
import { engineOf, serviceDb } from '../company-engine.mjs';
import { logActionFailure } from '../diagnostics.mjs';
import { companyKeyOf, profileNamed } from '../engine-caller.mjs';
import { cappedBody } from '../request-body.mjs';

// The tool an Agent leaves a question for a person with (#5559, ADR 0103), asked by gtmworks's plugin (gtmworks-plugin/questions.py) with
// its Company's one key. The plugin says which message the Turn answers, the database whose it is, and the question is that person's and
// nobody else's (public.agent_question_for_agent). Here is only what a question may be: short enough to read whole on its card, and
// never one that goes ahead by itself.
const keyed = /^[\w.:-]{8,128}$/; const day = /^\d{4}-\d\d-\d\d$/; const largest = 64 * 1024;
/** The most letters of each part: a card is read at a glance, on a phone too. */
const most = { question: 300, fact: 200, answer: 80, words: 300 };
const said = (/** @type {number} */ status, /** @type {object} */ body) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
/** One line of words, or null for none or too many. @param {unknown} value @param {number} length */
const line = (value, length) => { const words = typeof value === 'string' ? value.toWellFormed().replace(/[\p{Cc}\u2028\u2029\s]+/gu, ' ').trim() : ''; return words && [...words].length <= length ? words : null; };
/** @param {unknown} value @param {number} length */
const linesOf = (value, length) => { const lines = Array.isArray(value) ? value.map(one => line(one, length)) : [null]; return lines.includes(null) ? null : /** @type {string[]} */(lines); };

/** The words of a question as the database keeps them, or why they are none. @param {Record<string,any>} ask @returns {{words:object}|{refused:string}} */
function wordsOf(ask) {
 const question = line(ask.question, most.question); if (!question) return { refused: 'questionWords' };
 const facts = linesOf(ask.facts ?? [], most.fact); if (!facts || facts.length > 3) return { refused: 'questionFacts' };
 const answers = linesOf(ask.answers, most.answer); if (!answers || answers.length < 2 || answers.length > 4 || new Set(answers).size !== answers.length) return { refused: 'questionAnswers' };
 const pick = line(ask.pick, most.answer); if (!pick || !answers.includes(pick)) return { refused: 'questionPick' };
 const reason = line(ask.reason, most.words); if (!reason) return { refused: 'questionReason' };
 // Silence is never a yes: it waits, or closes with nothing done, and there is no other word for it.
 if (ask.without_answer === 'waits') return ask.closes_on ? { refused: 'questionEnd' } : { words: { question, facts, answers, pick, reason } };
 if (ask.without_answer !== 'closes') return { refused: 'questionEnd' };
 // The end of that day where the Engine is, which the plugin says: nowhere is it more than fourteen hours from the day's own end.
 const ends = Date.parse(ask.closes_at); const own = day.test(ask.closes_on) ? Date.parse(ask.closes_on) + 86_400_000 : NaN;
 if (!(Math.abs(ends - own) <= 14 * 3_600_000)) return { refused: 'questionDay' };
 return { words: { question, facts, answers, pick, reason, closes_on: ask.closes_on, closes_at: new Date(ends).toISOString() } };
}
/** What each call needs besides whose Turn it is; an Outside assistant's questions are held to the same (../outside-assistant-questions.ts). @type {Record<string,(ask:Record<string,any>)=>{words:object}|{refused:string}>} */
export const questionCalls = {
 begun: () => ({ words: {} }),
 leave: ask => typeof ask.key === 'string' && keyed.test(ask.key) ? wordsOf(ask) : { refused: 'questionInvalid' },
 change: ask => { const changed = line(ask.changed, most.words); return changed ? withWords(wordsOf(ask), { changed }) : { refused: 'questionChanged' }; },
 withdraw: ask => { const why = line(ask.why, most.words); return why ? { words: { why } } : { refused: 'questionWhy' }; },
 answered: ask => { const answer = line(ask.answer, most.words); return answer ? { words: { answer } } : { refused: 'questionAnswer' }; },
};
/** @param {{words:object}|{refused:string}} asked @param {object} more */
const withWords = (asked, more) => 'words' in asked ? { words: { ...asked.words, ...more } } : asked;
/** What the database refuses with, as its own word and its status. @type {Record<string,number>} */
const refusals = { questionNotAnAgent: 403, questionNobody: 403, questionNotMember: 403, questionNotFound: 404, questionInTeamChat: 403, questionAnswering: 409, questionNotAnswered: 409, questionDayPassed: 400, questionInvalid: 400 };

/** One call of the plugin's: `{call,by,turn,ask}` as JSON. @param {Request} request @param {{service?:any,engine?:(company:string)=>Promise<any>}} [given] */
export async function agentQuestionAnswer(request, { service = serviceDb(), engine = company => engineOf(company) } = {}) {
 if (!companyKeyOf(request.headers)) return said(401, { error: 'noKey' });
 if (!service) return said(503, { error: 'unavailable' });
 try {
  const company = await companyOf(service, request.headers, engine); if (!company) return said(403, { error: 'questionNotAnAgent' });
  const bytes = await cappedBody(request, largest); if (!bytes) return said(413, { error: 'questionInvalid' });
  let body; try { body = JSON.parse(new TextDecoder().decode(bytes)); } catch { return said(400, { error: 'questionInvalid' }); }
  const profile = profileNamed(request.headers) ?? ''; const by = whoOf(body?.by, profile); const ask = body?.ask && typeof body.ask === 'object' ? body.ask : {}; const turn = String(body?.turn ?? '');
  const call = Object.hasOwn(questionCalls, body?.call) ? questionCalls[body.call](ask) : null; const id = Number(ask.id);
  if (!by || !call || !sessionId.test(turn)) return said(400, { error: 'questionInvalid' });
  // The person's own words alone answer what waits on them: an Outside assistant wrote in their name here (ADR 0107).
  if (body.call === 'answered' && by.assistant) return said(403, { error: 'questionByAssistant' });
  if ('refused' in call) return said(400, { error: call.refused });
  if (!['begun', 'leave'].includes(body.call) && !(Number.isSafeInteger(id) && id > 0)) return said(404, { error: 'questionNotFound' });
  const args = { ...call.words, turn, began: new Date((Number(body.by.began) || 0) * 1000).toISOString(), ...ask.id === undefined ? {} : { id }, ...ask.key === undefined ? {} : { key: keyFor(profile, by, String(ask.key)) } };
  const { data, error } = await service.rpc('agent_question_for_agent', { who: { company, profile, ...by }, call: body.call, args });
  if (error) { const status = refusals[error.message]; if (status) return said(status, { error: error.message }); logActionFailure('agent question', error); return said(503, { error: 'unavailable' }); }
  return said(200, body.call === 'begun' ? data : { question: data });
 } catch (error) { logActionFailure('agent question', error); return said(503, { error: 'unavailable' }); }
}
/** A key as it is kept: one Agent's, in one chat, so the same word given elsewhere is another key. @param {string} profile @param {Record<string,any>} by @param {string} key */
const keyFor = (profile, by, key) => createHash('sha256').update(JSON.stringify([profile, by.person ?? by.sessions?.[0] ?? null, key])).digest('hex');
