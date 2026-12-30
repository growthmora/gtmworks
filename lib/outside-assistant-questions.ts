import 'server-only';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { dayEnd } from './activity-log.mjs';
import { questionCalls } from './agent-questions/agent.mjs';
import type { Question } from './agent-questions/words.mjs';
import { logActionFailure } from './diagnostics.mjs';
import { assistantUnread, companyNotFound, companyOf, failure, text, type PersonDb } from './outside-assistant-gate';
import { knownZone } from './time-zone.mjs';

// The questions an Outside assistant leaves for the person who signed it in (#5561, ADR 0107): left, written anew, withdrawn and read
// back, each held to what an Agent's may be (questionCalls, ADR 0103). They stand in that person's Inbox beside the Agents'. The
// database reads the person and the assistant from the token itself (public.outside_assistant_question), so one assistant's are never
// another's, and writes the Activity log row of each act. No tool answers a question: the person does, in gtmworks.

const refusals: Record<string, string> = {
 questionWords: 'question is one sentence of at most 300 characters.',
 questionFacts: 'facts are at most three, each one line of at most 200 characters: only what is needed to decide.',
 questionAnswers: 'answers are two to four, all different, each at most 80 characters.',
 questionPick: 'pick is one of the answers, in the same words.',
 questionReason: 'reason is one reason for your pick, at most 300 characters.',
 questionEnd: 'Without an answer a question waits (without_answer "waits") or closes with nothing done (without_answer "closes", with closes_on, the day). There is no other end: silence is never a yes.',
 questionDay: 'closes_on is a day written YYYY-MM-DD.',
 questionDayPassed: 'closes_on is a day that has passed. Give today or a later one.',
 questionChanged: 'changed says in one sentence what is different from the words the person may have read, at most 300 characters.',
 questionWhy: 'why says in one sentence why the question no longer needs an answer, at most 300 characters.',
 questionNotFound: 'You left no question with that id in that Company. list_questions lists yours.',
 questionNotMember: 'This person is not a Member of that Company.',
 outsideAssistantRequired: assistantUnread,
};
const notReached = 'gtmworks could not reach the questions just now. Try again: with the same key a question is never left twice.';
const over: Record<string, string> = {
 answered: 'It was answered already, so it stays as it is. Its answer is here.',
 withdrawn: 'You withdrew it already.',
 closed: 'It closed with nothing done, so nothing was decided. Leave it again only if it still needs deciding.',
};
const waits = 'It stands in the person\'s Inbox until they answer it there. You are not told when: call list_questions to read the answer. Do nothing that needs it before then.';

/** A question as its assistant reads it. */
const questionAsRead = ({ id, version, question, facts, answers, pick, reason, closes_on, asked_at, changed, state, answer, why, ended_at, revoked }: Question) =>
 ({ id, state, version, question, facts, answers, pick, reason, without_answer: closes_on ? 'closes' : 'waits', closes_on, asked_at, changed, ...(state === 'answered' ? { answer, answered_at: ended_at } : { why, ended_at }), ...(revoked ? { revoked } : {}) });

const company = z.string().min(1).describe('The Company slug from list_companies.');
const id = z.number().int().positive().describe('The question\'s id, from leave_question or list_questions.');
const words = {
 question: z.string().describe('The decision, in one sentence that is understood with no chat beside it, in the person\'s language. At most 300 characters.'),
 facts: z.array(z.string()).optional().describe('Up to three facts needed to decide, one line each, with their figures.'),
 answers: z.array(z.string()).describe('Two to four answers, each a few words, as buttons say them.'),
 pick: z.string().describe('The answer you would choose, in the same words as in answers.'),
 reason: z.string().describe('One reason for it that reads on after the pick, as in "because Meta still brings more leads".'),
 without_answer: z.string().describe('waits: it stays until it is answered. closes: it closes at the end of closes_on with nothing done. There is no other end.'),
 closes_on: z.string().optional().describe('The day it closes, YYYY-MM-DD, with without_answer closes.'),
 time_zone: z.string().optional().describe('The person\'s time zone, such as Africa/Cairo, in which closes_on ends; UTC when absent.'),
};

export function registerQuestionTools(server: McpServer, { db }: { db: PersonDb }) {
 /** One call of the database's door, or the refusal to give. */
 async function asked(slug: string, call: string, args: object) {
  const place = await companyOf(db, slug);
  if (!place) return { refusal: failure(companyNotFound) };
  const { data, error } = await db.rpc('outside_assistant_question', { c: place.id, call, args });
  if (!error) return { data };
  if (Object.hasOwn(refusals, error.message)) return { refusal: failure(refusals[error.message]) };
  logActionFailure('agent question', new Error(`Outside assistant's question refused: ${error.message || 'unknown error'}`));
  return { refusal: failure(notReached) };
 }
 /** An act on one question: its words held to what a question may be, then the database's answer. */
 async function act(slug: string, call: 'leave' | 'change' | 'withdraw', { time_zone: zone, ...ask }: Record<string, unknown>, note?: string) {
  const day = ask.closes_on;
  if (zone !== undefined && !knownZone(zone)) return failure('time_zone is a zone\'s name, such as Africa/Cairo.');
  const ends = typeof day === 'string' && !Number.isNaN(Date.parse(`${day}T00:00:00Z`)) ? { closes_at: dayEnd(day, knownZone(zone)) } : {};
  const held = questionCalls[call]({ ...ask, ...ends });
  if ('refused' in held) return failure(refusals[held.refused] ?? notReached);
  const done = await asked(slug, call, { ...held.words, ...(ask.id === undefined ? {} : { id: ask.id }), ...(ask.key === undefined ? {} : { key: ask.key }) });
  if (done.refusal) return done.refusal;
  const question = done.data as Question & { over?: true; again?: true };
  if (question.over || question.again && question.state !== 'open') return text({ question: questionAsRead(question), done: false, note: over[question.state] });
  return text({ question: questionAsRead(question), done: !question.again, ...(question.again ? { note: `A question was left under this key already, and it stands as it is here. To give it other words call change_question. ${waits}` } : note ? { note } : {}) });
 }

 server.registerTool('leave_question', {
  description: 'Leave this person a question, a decision that is theirs about one Company, in their Inbox in gtmworks, under your name. It stays there after this chat ends, and they answer with one press. Use it when your work waits on that decision; do first all that does not. Silence is never a yes: nothing you asked about is done until they answer. list_questions reads the answer.',
  inputSchema: { company, key: z.string().uuid().describe('A fresh UUID of your own for this question: sending it again with the same one never leaves a second.'), ...words },
 }, ({ company: slug, ...ask }) => act(slug, 'leave', ask, waits));

 server.registerTool('list_questions', {
  description: 'List the questions you left this person in one Company: those that still wait first, then the ones that ended, newest first, at most 200. Each says its state (open, answered, withdrawn, or closed with nothing done) and, when answered, the answer in the person\'s own words and when it was given. Another assistant\'s questions and an Agent\'s are not listed.',
  inputSchema: { company },
 }, async ({ company: slug }) => {
  const done = await asked(slug, 'list', {});
  return done.refusal ?? text({ questions: (done.data as Question[]).map(questionAsRead) });
 });

 server.registerTool('change_question', {
  description: 'Give a question you left other words while it waits: all of them again, with what changed. The person sees that it changed, and an answer to the earlier words is refused.',
  inputSchema: { company, id, changed: z.string().describe('What is different now, in one sentence the person reads.'), ...words },
 }, ({ company: slug, ...ask }) => act(slug, 'change', ask, waits));

 server.registerTool('withdraw_question', {
  description: 'Take back a question you left that needs no answer any more. The person finds it in Done with why.',
  inputSchema: { company, id, why: z.string().describe('Why it needs no answer any more, in one sentence the person reads.') },
 }, ({ company: slug, ...ask }) => act(slug, 'withdraw', ask));
}
