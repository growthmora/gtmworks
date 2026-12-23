import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reportMail, reportMailOut } from '../addons/plan-board/report-mail.mjs';
import { Refusal, mailSettings } from '../addons/plan-board/smtp.mjs';

// A board's reports sent by email (#3704, addons/plan-board/report-mail.mjs): told as a rule's report card tells them, on
// the clock of the zone the person chose, with links to the cards and the board; sent to each address, and due again only
// once it went or was refused for good.
const board = { id: 'b0000000-0000-4000-8000-000000000001', name: 'Content plan' };
const card = 'c0000000-0000-4000-8000-000000000001';
const lists = [{ id: 'l1', name: 'Doing' }];
const due = (more = {}) => ({ company: 'c', slug: 'rs-learning', board, person: 'p', personName: 'Sara', what: 'overdue', zone: 'Africa/Cairo', chosenAt: '2026-12-19 10:00:00.123456+00',
  to: ['delivered@resend.dev'], lists, cards: [{ id: card, number: 4, name: 'Brief', list: 'l1', due: '2026-12-01T10:00:00.000Z', complete: false, members: ['p'] }], ...more });

test('a report email tells the report on its zone\'s clock, with a link to each card and to the board (#3704)', () => {
  const at = new Date('2026-12-19T23:30:00.000Z');
  const { subject, text } = reportMail(due(), 'https://gtm.example.com', at);
  // 23:30 UTC is already the 20th in Cairo.
  assert.equal(subject, 'Content plan: Overdue cards, Dec 20, 2026');
  assert.match(text, new RegExp(`\\[Brief\\]\\(https://gtm\\.example\\.com/c/rs-learning/plan/c/${card}\\) in Doing, due Dec 1, 2026, 12:00`));
  assert.match(text, new RegExp(`A report of Content plan, sent as you chose in its Automation, Reports\\.\nhttps://gtm\\.example\\.com/c/rs-learning/plan/b/${board.id}$`));
  // No address known: the card by its number, and no links.
  const bare = reportMail(due(), '', at).text;
  assert.match(bare, /- #4 Brief in Doing/);
  assert.doesNotMatch(bare, /https?:/);
  // "My cards" are the cards its person was added to.
  assert.match(reportMail(due({ what: 'mine' }), '', at).text, /The cards Sara was added to, not complete:\n\n- #4 Brief/);
});

test('each report goes to each of its addresses, and is due again only once sent or refused for good (#3704)', async () => {
  const settings = mailSettings({ PLAN_BOARD_EMAIL_SMTP: 'smtp://127.0.0.1:1', PLAN_BOARD_EMAIL_FROM: 'plan@example.com' });
  assert.ok(settings);
  /** @type {string[]} */
  const sent = [];
  /** @type {string[]} */
  const emailed = [];
  const store = {
    reportsDue: async () => [due({ to: ['delivered@resend.dev', 'delivered+gone@resend.dev'] }), due({ person: 'q', to: ['delivered+later@resend.dev'] })],
    reportEmailed: async (company, boardId, person, what, chosenAt) => { emailed.push(`${company}/${boardId}/${person}/${what}/${chosenAt}`); },
  };
  const send = async (_, mail) => {
    if (mail.to.includes('gone')) throw new Refusal(550, 'recipient', 'no such mailbox');
    if (mail.to.includes('later')) throw new Refusal(421, 'service', 'try later');
    sent.push(mail.to);
  };
  assert.equal(await reportMailOut({ store, settings, origin: '', send }), 1);
  assert.deepEqual(sent, ['delivered@resend.dev']);
  // The first: one sent, one refused for good, so it is done; the second could not be sent now, so it stays due.
  // It is marked sent as the choice it was read: a choice changed meanwhile is not marked (#3845).
  assert.deepEqual(emailed, [`c/${board.id}/p/overdue/2026-12-19 10:00:00.123456+00`]);
});

test('a report that could not go to one of its addresses goes to the others once, and is due with the next after an hour (#4193)', async () => {
  const settings = mailSettings({ PLAN_BOARD_EMAIL_SMTP: 'smtp://127.0.0.1:1', PLAN_BOARD_EMAIL_FROM: 'plan@example.com' });
  const minute = 60_000;
  let clock = 0, reachable = false, done = 0;
  /** @type {string[]} */
  const sent = [];
  const to = ['delivered+one@resend.dev', 'delivered+later@resend.dev', 'delivered+two@resend.dev'];
  let reports = [due({ to })];
  const store = { reportsDue: async () => reports, reportEmailed: async () => { done++; } };
  const send = async (_, mail) => { if (mail.to.includes('later') && !reachable) throw new Error('connect ECONNREFUSED'); sent.push(mail.to); };
  const pass = () => reportMailOut({ store, settings, origin: '', send, now: () => clock });
  // Three passes while one address cannot be reached: the others have it once.
  for (let n = 0; n < 3; n++) { await pass(); clock += minute; }
  assert.deepEqual(sent, [to[0], to[2]]);
  assert.equal(done, 0, 'still due, for the one that has not had it');
  // Reached again, it alone is sent it, and the report is done.
  reachable = true;
  await pass();
  assert.deepEqual(sent, [to[0], to[2], to[1]]);
  assert.equal(done, 1);
  // The next report, a day on, goes to everyone; an address out of reach for an hour is let go, so the others are never held.
  sent.length = 0; reachable = false;
  reports = [due({ to, chosenAt: '2026-12-20 10:00:00+00' })];
  await pass();
  clock += 59 * minute;
  await pass();
  assert.equal(done, 1);
  clock += minute;
  await pass();
  assert.deepEqual(sent, [to[0], to[2]]);
  assert.equal(done, 2);
  // Nobody reached at all: it stays due however long, as nobody has it.
  sent.length = 0;
  reports = [due({ to: [to[1]], person: 'q' })];
  await pass();
  clock += 120 * minute;
  await pass();
  assert.equal(done, 2);
});
