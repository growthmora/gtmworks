import 'server-only';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { isUuid } from './uuid.mjs';
import { noteColumns, noteOf, notePeople } from './screen-notes.mjs';
import { companyNotFound, companyOf, failure, service, text, type PersonDb } from './outside-assistant-gate';

// The Screen note tools of an Outside assistant (#4104, ADR 0077): an Administrator's assistant lists the Company's sent
// notes, looks at a note's picture and writes back what became of it. The person's own database client acts with their
// Role: only their Company's notes are listed, and only an Administrator reaches any of the three.
type Who = { db: PersonDb; person: string };

const noteFailure = (message: string): ReturnType<typeof failure> => {
 const reason = /(?:^|\s)(screenNote[A-Za-z]+)/.exec(message)?.[1];
 const said: Record<string, string> = {
  screenNoteNotFound: 'That Screen note was not found.',
  screenNoteNotAllowed: 'This person is not an Administrator of that Company, so their Outside assistant cannot read or change its Screen notes.',
  screenNoteBadState: 'That Screen note is not in a state this change may follow. A note goes sent → building → ready → live, or sent → needs answer, idea or closed; a ready note may be sent back by its person.',
  screenNoteQuestionRequired: 'A note that needs an answer needs a question (up to 2,000 characters).',
  screenNoteReasonRequired: 'A closed note needs the reason it was closed (up to 2,000 characters).',
  screenNoteInvalid: 'That Screen note change is not valid.',
 };
 return failure(said[reason ?? ''] ?? 'The Screen note could not be changed. Try again.');
};

export function registerNoteTools(server: McpServer, { db }: Who) {
 /** The Company a slug names, when this person is its Administrator; or the refusal to give. */
 async function administrator(slug: string, doing: string) {
  const place = await companyOf(db, slug);
  if (!place) return { refusal: failure(companyNotFound) };
  const { data, error } = await db.rpc('is_company_owner', { c: place.id });
  if (error) return { refusal: failure('This person\'s Role could not be read. Try again.') };
  if (data !== true) return { refusal: failure(`This person is not an Administrator of that Company, so their Outside assistant cannot ${doing}.`) };
  return { place };
 }

 server.registerTool('list_screen_notes', {
  description: 'List the Screen notes an Administrator\'s Company has sent to an Outside assistant, newest first, at most the newest 500: each note\'s id, words, what was picked, the page, viewport, version, the page errors, its state, link, question, answer and reason, whether it has a picture, and the times its states changed. Notes waiting for approval and notes of another Company are never listed. Only an Administrator reaches this tool.',
  inputSchema: { company: z.string().min(1).describe('The Company slug from list_companies.') },
 }, async ({ company }) => {
  const gate = await administrator(company, 'list its Screen notes');
  if (gate.refusal) return gate.refusal;
  const { error: idleError } = await db.rpc('screen_notes_send_idle', { c: gate.place.id });
  if (idleError) return failure('The Screen notes could not be read. Try again.');
  const { data, error } = await db.from('screen_notes').select(noteColumns).eq('company_id', gate.place.id)
   .in('state', ['sent','building','ready','live','needs_answer','idea','closed']).order('made_at', { ascending: false }).order('id', { ascending: false }).limit(500);
  if (error) return failure('The Screen notes could not be read. Try again.');
  const rows = data ?? [];
  const people = await notePeople(db, rows);
  return text({ notes: rows.map(row => { const one = noteOf(row, people); return { ...one, picture: one.hasPicture, hasPicture: one.hasPicture }; }) });
 });

 server.registerTool('get_screen_note_picture', {
  description: 'Fetch the picture of one Screen note of an Administrator\'s Company, as image content the assistant can look at. Only an Administrator reaches this tool; another Company\'s note and a note with no picture are refused.',
  inputSchema: { note: z.string().min(1).describe('The Screen note id list_screen_notes answered.') },
 }, async ({ note }) => {
  if (!isUuid(note)) return failure('That Screen note was not found.');
  const { data: row, error } = await db.from('screen_notes').select('id,company_id,picture').eq('id', note).maybeSingle();
  if (error) return failure('The Screen note could not be read. Try again.');
  if (!row) return failure('That Screen note was not found.');
  const { data: owner, error: ownerError } = await db.rpc('is_company_owner', { c: row.company_id });
  if (ownerError) return failure('This person\'s Role could not be read. Try again.');
  if (owner !== true) return failure('This person is not an Administrator of that Company, so their Outside assistant cannot read its Screen notes.');
  if (typeof row.picture !== 'string' || !row.picture) return failure('That Screen note has no picture.');
  // Storage takes no assistant's token (scripts/install-nginx.conf): the server reads the picture of the note just read as them.
  const { data: file, error: fileError } = await service().storage.from('screen-notes').download(row.picture);
  if (fileError || !file) return failure('That Screen note\'s picture could not be read.');
  const bytes = Buffer.from(await file.arrayBuffer());
  const ext = row.picture.split('.').pop();
  const mimeType = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
  return { content: [
   { type: 'image' as const, data: bytes.toString('base64'), mimeType },
   { type: 'text' as const, text: JSON.stringify({ note: row.id, picture: true, mimeType }) },
  ] };
 });

 server.registerTool('set_screen_note_state', {
  description: 'Write back what became of a sent Screen note of an Administrator\'s Company: state (building, ready, live, needs_answer, idea or closed), with link for building, ready, live, idea or closed, question for needs_answer, reason for closed. Only an Administrator reaches this tool.',
  inputSchema: {
   note: z.string().min(1).describe('The Screen note id list_screen_notes answered.'),
   state: z.string().min(1).describe('The note\'s next state: building, ready, live, needs_answer, idea or closed.'),
   link: z.string().optional().describe('The link to what was made: a pull request, issue or build.'),
   question: z.string().optional().describe('The question for the note\'s person, when the state is needs_answer.'),
   reason: z.string().optional().describe('Why the note is closed, when the state is closed.'),
  },
 }, async ({ note, state, link, question, reason }) => {
  if (!isUuid(note)) return failure('That Screen note was not found.');
  const { error } = await db.rpc('set_screen_note_state', { n: note, new_state: state, state_link_given: link ?? null, question_given: question ?? null, reason_given: reason ?? null });
  if (error) return noteFailure(error.message ?? '');
  return text({ note, state });
 });
}
