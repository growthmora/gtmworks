import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { routePermission } from '@/lib/route-permissions.mjs';
import { isUuid } from '@/lib/uuid.mjs';

const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const colours = ['indigo', 'violet', 'sky', 'teal', 'jade', 'rose', 'dusk', 'slate'];
const cleanName = (value: unknown) => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
const validName = (name: string) => name.length >= 1 && name.length <= 60;
const readOf = (value: unknown) => {
 const data = value as { labels?: unknown; marks?: unknown } | null;
 if (!data || typeof data !== 'object' || !Array.isArray(data.labels)) return null;
 return { labels: data.labels, marks: data.marks && typeof data.marks === 'object' && !Array.isArray(data.marks) ? data.marks as Record<string, string[]> : {} };
};

// A person's own coloured labels on their Conversations (#3908): kept for them alone, per Company, on the server
// (public.conversation_labels and public.conversation_label_marks), so their laptop and phone show the same. Read and
// written as the signed-in person, whose labels and marks alone the functions touch: any Member, a Viewer too, since
// labels are the person's own arrangement of the list. `person` is the one the asking page was drawn for: after another
// tab signed in as someone else, that page reads and writes nothing, as the sidebar's poll and view do. A label another
// person owns is refused like one that is gone; an Administrator's labels on another person's Conversation are theirs.
const file = 'app/api/conversation-labels/route.ts';
async function allowed(method: 'GET' | 'POST', company: unknown, person: unknown) {
 const db = await supabase(); const { data: { user } } = await db.auth.getUser();
 if (!user) return { refused: reply({ error: 'signedOut' }, 401) };
 if (!isUuid(company) || !isUuid(person)) return { refused: reply({ error: 'conversationLabelInvalid' }, 400) };
 if (person !== user.id) return { refused: reply({ error: 'readerChanged' }, 409) };
 const permission = await routePermission(db, file, method, company as string, user.id);
 if (permission === 'failed') return { refused: reply({ error: 'conversationLabelUnavailable' }, 503) };
 if (permission === 'refused') return { refused: reply({ error: 'conversationLabelRefused' }, 404) };
 return { db, company: company as string };
}

async function readLabels(db: Awaited<ReturnType<typeof supabase>>, company: string) {
 const { data, error } = await db.rpc('conversation_labels_read', { c: company });
 if (error) return { refused: reply({ error: 'conversationLabelUnavailable' }, 503) };
 const read = readOf(data);
 if (!read) return { refused: reply({ error: 'conversationLabelRefused' }, 404) };
 return { read };
}

export async function GET(request: NextRequest) {
 try {
  const checked = await allowed('GET', request.nextUrl.searchParams.get('company'), request.nextUrl.searchParams.get('person'));
  if ('refused' in checked) return checked.refused;
  const answer = await readLabels(checked.db, checked.company);
  if ('refused' in answer) return answer.refused;
  return reply(answer.read);
 } catch { return reply({ error: 'conversationLabelUnavailable' }, 503); }
}

export async function POST(request: NextRequest) {
 try {
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  if (!body || typeof body !== 'object' || Array.isArray(body)) return reply({ error: 'conversationLabelInvalid' }, 400);
  const checked = await allowed('POST', body.company, body.person);
  if ('refused' in checked) return checked.refused;
  const { db, company } = checked;
  const act = body.act;
  if (act === 'make') {
   const name = cleanName(body.name);
   if (!validName(name) || typeof body.color !== 'string' || !colours.includes(body.color)) return reply({ error: 'conversationLabelInvalid' }, 400);
   const { data, error } = await db.rpc('make_conversation_label', { c: company, name, color: body.color });
   if (error) return reply({ error: 'conversationLabelUnavailable' }, 503);
   if (!data) return reply({ error: 'conversationLabelRefused' }, 404);
  } else if (act === 'rename') {
   const name = cleanName(body.name);
   if (!isUuid(body.id) || !validName(name)) return reply({ error: 'conversationLabelInvalid' }, 400);
   const { data, error } = await db.rpc('rename_conversation_label', { c: company, label: body.id, name });
   if (error) return reply({ error: 'conversationLabelUnavailable' }, 503);
   if (!data) return reply({ error: 'conversationLabelRefused' }, 404);
  } else if (act === 'delete') {
   if (!isUuid(body.id)) return reply({ error: 'conversationLabelInvalid' }, 400);
   const { data, error } = await db.rpc('delete_conversation_label', { c: company, label: body.id });
   if (error) return reply({ error: 'conversationLabelUnavailable' }, 503);
   if (data !== true) return reply({ error: 'conversationLabelRefused' }, 404);
  } else if (act === 'mark') {
   if (!isUuid(body.id) || !isUuid(body.conversation) || typeof body.marked !== 'boolean') return reply({ error: 'conversationLabelInvalid' }, 400);
   const { data, error } = await db.rpc('set_conversation_label', { c: company, label: body.id, conversation: body.conversation, marked: body.marked });
   if (error) return reply({ error: 'conversationLabelUnavailable' }, 503);
   if (data !== true) return reply({ error: 'conversationLabelRefused' }, 404);
  } else return reply({ error: 'conversationLabelInvalid' }, 400);
  const answer = await readLabels(db, company);
  if ('refused' in answer) return answer.refused;
  return reply(answer.read);
 } catch { return reply({ error: 'conversationLabelUnavailable' }, 503); }
}
