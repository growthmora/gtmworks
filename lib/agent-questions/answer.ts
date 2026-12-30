import 'server-only';
import { after } from 'next/server';
import { bringBack } from '../conversation-session-marks';
import { sendToEngine } from '../conversation-send';
import { serviceDb } from '../company-engine.mjs';
import { logActionFailure } from '../diagnostics.mjs';
import { messageTooLong } from '../message-length.mjs';
import type { supabase } from '../supabase';
import { sendTeamChat } from '../team-chat';
import { keepWriterAfter } from '../team-chat-writer-row';
import { answerMessage, type Question } from './words.mjs';

type Database = Awaited<ReturnType<typeof supabase>>;
type Taken = { state: 'send', key: string, company: string, question: Question } | { state: 'changed' | 'over' | 'held' | 'kept', question: Question } | { state: 'busy' };
/** `sent`: the message is in the chat, or in its queue behind the Turn that runs. `unknown`: it may be there; `held`: another answer may be, so this one was not sent.
 * `kept` (#5561): an Outside assistant's question, which has no chat: the answer stands with it, for the assistant to read. */
export type Answered = { state: 'sent' | 'busy' | 'unknown' } | { state: 'changed' | 'over' | 'held' | 'kept', question: Question } | { state: 'refused', error: string, status: number };
/** What the database refuses an answer with. */
const refusals: Record<string, number> = { questionNotFound: 404, questionReadOnly: 403, questionNotAnAssistants: 403, questionInvalid: 400, questionClosesFirst: 400 };
export const refusalOf = (error: { message?: string }): { state: 'refused', error: string, status: number } => { const word = error.message ?? ''; return word in refusals ? { state: 'refused', error: word, status: refusals[word] } : { state: 'refused', error: 'questionFailed', status: 503 }; };

/** A person's answer from their Inbox (#5559, ADR 0103): one message in the chat the question came from, as their own, with the question
 * whole, which starts a Turn there or waits in that chat's queue. The database lets one answer through, and only for the words that
 * were read; it is told what became of it, and the question waits again when the chat did not take it. */
export async function answerQuestion(db: Database, { person, id, version, answer, key }: { person: string, id: number, version: number, answer: string, key: string }): Promise<Answered> {
 const service = serviceDb(); if (!service) return { state: 'refused', error: 'questionFailed', status: 503 };
 // An Outside assistant's keeps the answer as it is, so its length is asked before the database is.
 if (messageTooLong(answer)) return { state: 'refused', error: 'conversationTooLong', status: 400 };
 const { data, error } = await db.rpc('answer_agent_question', { asked: id, read: version, said: answer, send: key });
 if (error) return refusalOf(error);
 const taken = data as Taken; if (taken.state !== 'send') return taken;
 const { company, question, key: sendKey } = taken; const { agent } = question; if (!agent) return { state: 'refused', error: 'questionFailed', status: 503 }; const message = answerMessage(question, answer); const conversation = question.conversation;
 const settle = async (went: boolean) => { const { error } = await service.rpc('agent_question_sent', { asked: id, send: sendKey, went }); if (error) logActionFailure('agent question', new Error(`Answer not settled: ${error.message}`)); };
 const refuse = async (error: string, status: number): Promise<Answered> => { await settle(false); return { state: 'refused', error, status }; };
 if (messageTooLong(message)) return refuse('conversationTooLong', 400);
 // One whose sending broke off half way may be in the chat: nothing is said to be unsent, and the database holds it for a few minutes.
 try {
  if (conversation) {
   const sent = await sendToEngine(db, service, { company, person, conversation, message, sendKey });
   if (sent.state !== 'started') return refuse(sent.state === 'refused' ? sent.error ?? 'questionNotSent' : 'questionNotSent', sent.state === 'refused' ? sent.status ?? 502 : 502);
   // An archived chat comes back, as for any message a person writes in it (#881).
   after(() => bringBack(db, company, conversation, person));
  } else {
   const sent = await sendTeamChat(db, { company, agent: agent.id, person, message, sendKey });
   if (sent.state === 'unresolved') return { state: 'unknown' };
   if (sent.state !== 'started') return refuse(sent.state === 'refused' ? sent.error : 'questionNotSent', 502);
   await keepWriterAfter(db, sent.engine, { company, agent: agent.id, run: sent.run });
  }
 } catch (error) { logActionFailure('agent question', error); return { state: 'unknown' }; }
 await settle(true);
 return { state: 'sent' };
}
