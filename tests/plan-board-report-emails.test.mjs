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
