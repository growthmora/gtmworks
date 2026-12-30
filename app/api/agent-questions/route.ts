import { NextRequest, NextResponse } from 'next/server';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { answerQuestion, refusalOf } from '@/lib/agent-questions/answer';
import { messages } from '@/lib/i18n.mjs';
import { routePermission } from '@/lib/route-permissions.mjs';
import { tokenClaims } from '@/lib/session-token.mjs';
import { supabase } from '@/lib/supabase';
import { isUuid } from '@/lib/uuid.mjs';

// The questions Agents, and the person's own Outside assistants (#5561), left for the person signed in (#5559, ADR 0103). GET reads those that wait on them, as their Inbox shows them,
// or, with `ids`, those a chat draws at the end of its replies, for whoever may read that chat. POST is their own answer, sent to the
// chat the question came from as their message, or a question put off to the next day. Whose each question is, and that a Viewer sends
// nothing, the database says; the Agent's own route is app/api/agent-question-tool, and an Outside assistant's tools are /mcp's.
const file = 'app/api/agent-questions/route.ts';
const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const refuse = (error: string, status: number) => reply({ error: Object.hasOwn(messages, error) ? error : 'questionNotSent' }, status);
const questionId = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0;

async function reader(method: 'GET' | 'POST', company: unknown) {
 const db = await supabase(); const { data: { user } } = await db.auth.getUser();
 // An Outside assistant's token is no session here, so it answers nothing that waits on its person (#5561, ADR 0106).
 if (!user || !tokenClaims((await db.auth.getSession()).data.session?.access_token)) return { refused: refuse('signedOut', 401) };
 if (!isUuid(company)) return { refused: refuse('questionInvalid', 400) };
 const allowed = await routePermission(db, file, method, company, user.id);
 if (allowed !== 'allowed') return { refused: allowed === 'failed' ? refuse('questionFailed', 503) : refuse('questionNotFound', 404) };
 return { db, company, person: user.id };
}

export async function GET(request: NextRequest) {
 try {
  const asked = await reader('GET', request.nextUrl.searchParams.get('company')); if ('refused' in asked) return asked.refused;
  const { db, company } = asked; const named = request.nextUrl.searchParams.get('ids');
  if (named === null) {
   const { data, error } = await db.rpc('agent_questions_waiting', { c: company });
   return error ? refuse('questionFailed', 503) : reply({ questions: ((data ?? []) as { card: object }[]).map(({ card }) => card) });
  }
  const ids = named.split(',').map(Number); if (!ids.length || ids.length > 100 || !ids.every(questionId)) return refuse('questionInvalid', 400);
  const { data, error } = await db.rpc('agent_questions_in_chat', { c: company, ids });
  return error ? refuse('questionFailed', 503) : reply({ questions: data ?? [] });
 } catch { return refuse('questionFailed', 503); }
}

export async function POST(request: NextRequest) {
 try {
  // A page of another site cannot answer in a person's name, as on every route that writes.
  if (crossSiteWrite(request.headers)) return refuse('questionNotFound', 403);
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  if (!body || typeof body !== 'object' || Array.isArray(body) || !questionId(body.id)) return refuse('questionInvalid', 400);
  const asked = await reader('POST', body.company); if ('refused' in asked) return asked.refused;
  const { db, person } = asked;
  // The page was drawn for one person: after another tab signed in as someone else it sends nothing in their name.
  if (body.person !== person) return refuse('readerChanged', 409);
  if (body.until !== undefined) {
   const until = typeof body.until === 'string' ? Date.parse(body.until) : NaN; if (!Number.isFinite(until)) return refuse('questionInvalid', 400);
   const { data, error } = await db.rpc('put_off_agent_question', { asked: body.id, until: new Date(until).toISOString() });
   if (error) { const { error: word, status } = refusalOf(error); return refuse(word, status); }
   return reply({ state: data ? 'later' : 'over' });
  }
  if (typeof body.answer !== 'string' || !body.answer.trim() || !Number.isSafeInteger(body.version) || !isUuid(body.key)) return refuse('questionInvalid', 400);
  const done = await answerQuestion(db, { person, id: body.id, version: body.version as number, answer: body.answer, key: body.key });
  return done.state === 'refused' ? refuse(done.error, done.status) : reply(done);
 } catch { return refuse('questionFailed', 503); }
}
