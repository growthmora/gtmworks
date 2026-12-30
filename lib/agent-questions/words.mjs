import { marked, unreadable } from '../cites.mjs';
import { i18n } from '../i18n.mjs';
import { workDate } from '../work-date.mjs';

// The words of a question an Agent left (#5559, ADR 0103), the same on its card, in Done and in the message that answers it. What
// happens without an answer is gtmworks's own sentence and never the Agent's: a question waits, or it closes with nothing done.

// An Agent leaves one, or the reader's own Outside assistant (#5561, ADR 0106), which has a name (`assistant`) and no chat.

/** @typedef {{id:number,version:number,agent?:{id:string,name:string},assistant?:string,disconnected?:boolean,conversation?:string,question:string,facts:string[],answers:string[],pick:string,reason:string,closes_on?:string,closes_at?:string,changed?:string,asked_at:string,state:'open'|'answered'|'withdrawn'|'closed',answer?:string,answered_in?:'inbox'|'chat',why?:string,ended_at?:string,held?:string}} Question */

/** Who asks it: the Agent, or the reader's own Outside assistant. @param {Pick<Question,'agent'|'assistant'>} question */
export const askerName = ({ agent, assistant }) => agent?.name ?? assistant ?? '';

const arabic = /\p{Script=Arabic}/u;
/** The day it closes, as a person reads one. @param {string} day */
const closingDay = day => workDate(day, { month: 'short' });
/** Its pick with the one reason, in one sentence: the comma is the language's own. @param {Pick<Question,'pick'|'reason'>} question */
export const pickSaid = ({ pick, reason }) => `${pick}${arabic.test(reason) ? '،' : ','} ${reason}`;
/** What happens if nobody answers. @param {Pick<Question,'closes_on'>} question */
export const withoutAnswer = ({ closes_on: day }) => { const { t } = i18n(); return day ? t('questionCloses', closingDay(day)) : t('questionKeeps'); };

/** An answer as the person's own message in the chat the question came from: the question whole, as they read it, then what they
 * answered. The chat draws the lines at its head as a quote (headQuote, ../page-press.mjs). No word of the Agent's in it is a
 * reference the Engine would open, in an answer that was pressed too; words the person wrote are as they wrote them. @param {Question} question @param {string} answer */
export function answerMessage(question, answer) {
 const { t } = i18n();
 const lines = [question.question, ...question.facts, `${t('questionAnswers')} ${question.answers.join(' · ')}`, `${t('questionPick')} ${pickSaid(question)}`, `${t('questionWithout')} ${withoutAnswer(question)}`];
 return `${lines.flatMap(line => marked('>', line)).join('\n')}\n\n${question.answers.includes(answer.trim()) ? unreadable(answer.trim()) : answer.trim()}`;
}

/** How a question ended, as Done and the chat say it: nothing was done for one that nobody answered. @param {Question} question @returns {string} */
export function endSaid(question) {
 const { t } = i18n();
 if (question.state === 'answered') return t(question.answered_in === 'chat' ? 'questionAnsweredChat' : 'questionAnsweredInbox', question.answer);
 if (question.state === 'withdrawn') return t('questionWithdrawn', askerName(question), question.why);
 if (question.disconnected) return t('questionDisconnected', askerName(question));
 return t('questionClosedUnanswered', closingDay(question.closes_on ?? ''));
}
/** The page of the chat a question came from: its private Conversation, or the Agent's Team chat; none for an Outside assistant's. @param {string} slug @param {Pick<Question,'conversation'|'agent'>} question */
export const questionChat = (slug, { conversation, agent }) => conversation ? `/c/${slug}/conversations/${conversation}` : agent ? `/c/${slug}/team/${agent.id}` : null;
