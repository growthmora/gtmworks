import { expect, test } from 'vitest';
import { noteWords, type Note } from '@/app/plan-notes';
import { answerWords, noteQuote, noteSaid, noteSentences } from '@/addons/plan-board/public/page/note-words.js';

// The Inbox and the bell say a Plan board's notification in words read from some of the Add-on's catalogues alone
// (app/plan-notes.ts noteWords); the Add-on itself has them all. Every kind is one of noteSentences, which
// tests/plan-board-notifications.test.mjs holds to the store's own list of kinds.
const all: Record<string, string> = Object.assign({}, ...Object.values(import.meta.glob<Record<string, string>>('/addons/plan-board/messages/*.en.json', { eager: true, import: 'default' })));
const t = (name: string, ...values: string[]) => {
 if (!Object.hasOwn(all, name)) throw new Error(`${name} is in no catalogue of the Plan board`);
 return all[name].replace(/\{(\d)\}/g, (_, at: string) => values[Number(at)] ?? '');
};
const abouts: Record<string, Record<string, unknown>[]> = {
 contentAnswered: Object.keys(answerWords).map(answer => ({ answer })),
 addedToBoard: ['admin', 'member', 'observer'].map(role => ({ role })),
 boardRole: ['admin', 'member', 'observer'].map(role => ({ role })),
 boardVisibility: ['private', 'company', 'public'].map(visibility => ({ visibility })),
};
const actors: Note['actor'][] = [{ name: 'Sara' }, { name: null }, { name: null, agent: true, for: null }, null];

test('the Inbox says every kind of a Plan board\'s notification in words, a reviewer\'s answer among them, never as a name of the catalogue (#5810)', async () => {
 const words = await noteWords();
 const kinds = [...Object.keys(noteSentences), 'a kind of a later version'];
 for (const kind of kinds) for (const about of abouts[kind] ?? [{}]) for (const actor of actors) for (const name of ['Brief', null]) {
  const note: Note = { id: 1, kind, at: '2026-12-31T09:00:00.000Z', read: false, board: { id: 'b', name: 'Launch' }, card: { id: 'c', name }, actor, about };
  expect(words.said(note), `${kind} ${JSON.stringify(about)}`).toBe(noteQuote(noteSaid(note as Parameters<typeof noteSaid>[0], t).text));
 }
 expect(words.said({ id: 1, kind: 'contentAnswered', at: '', read: false, board: { id: 'b', name: 'Launch' }, card: { id: 'c', name: 'Brief' }, actor: { name: 'Sara' }, about: { answer: 'changes' } }))
  .toBe('Sara reviewed the content of Brief: Changes requested');
});
