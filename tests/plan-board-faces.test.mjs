import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boardPage } from '../addons/plan-board/pages.mjs';
import { pageInNode } from './plan-board-page.mjs';

// The letters a face without a photo shows. Two Arabic ones join when they stand side by side, and read as a word («لح»):
// they are kept apart by a mark that shows as nothing, and a Latin name's are as they were.
const at = { language: 'en', theme: 'device', prefix: '/c/rs/plan/addon', role: 'member', person: 'p1', company: 'c1', companyName: 'RS', photos: false, makesCompanies: false };
const page = await pageInNode(boardPage(at, { id: 'b1', name: 'Plan', role: 'member', member: true, visibility: 'company', closed: false }, null, { colourBlind: false, shortcuts: true }));
const { initials } = await page.module('faces');

test('two Arabic initials are kept from joining into a word, and other names keep theirs', () => {
  assert.equal(initials('ليلى حداد'), 'ل\u200cح');
  assert.equal(initials(' إسراء  الشاذلي محمد '), 'إ\u200cا');
  for (const [name, shown] of [['Maya Chen', 'MC'], ['سارة', 'س'], ['Omar عبدالله', 'Oع'], ['', '?']]) assert.equal(initials(name), shown);
});
