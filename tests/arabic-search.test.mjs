import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compareNames as inPlanBoard } from '../addons/plan-board/public/folded.mjs';
import { compareNames, holdsWords, searchFold, startsWords, typedWordSpan } from '../lib/arabic-search.mjs';

// One reading of a search for the Apps search (#201) and Find a setting (#613).
test('a search reads text without case, Arabic marks or tatweel, and every hamza seat as its letter', () => {
  assert.equal(searchFold('  Marketing   BOARD '), 'marketing board');
  assert.equal(searchFold('التعلّم'), 'التعلم');
  assert.equal(searchFold('مُـــهمّة'), 'مهمه');
  assert.equal(searchFold('أإآٱ'), 'اااا');
  assert.equal(searchFold('مسؤول شئون'), 'مسوول شيون');
  assert.equal(searchFold('مستوى'), 'مستوي');
  assert.equal(searchFold(''), '');
});

// The database's twin (public.search_fold, #673) folds the same pairs the same way: supabase/tests/all_conversations.sql
// checks it on every pair listed there, and this reads that list, so the two foldings cannot drift apart.
test('the interface folds every pair the database\'s search is tested on the same way', () => {
  const sql = readFileSync('supabase/tests/all_conversations.sql', 'utf8');
  const list = sql.slice(sql.indexOf('-- search-fold pairs'), sql.indexOf(';', sql.indexOf('-- search-fold pairs')));
  const pairs = [...list.matchAll(/\('((?:[^']|'')*)','((?:[^']|'')*)'\)/g)].map(([, input, folded]) => [input.replaceAll("''", "'"), folded.replaceAll("''", "'")]);
  assert.ok(pairs.length >= 8, 'the pairs are read');
  // The interface may read more letters as one than the database does (the digits of either keyboard), never fewer.
  for (const [input, folded] of pairs) assert.equal(searchFold(input), searchFold(folded), input);
});

// What a person types on a phone against what somebody else wrote: each pair was not found before.
test('an Arabic word is found with or without its article, what is joined to it, and the other keyboard\'s letters', () => {
  for (const [text, typed] of [
    ['خطة حملة رمضان', 'الحملة'], ['خطة الحملة', 'حملة'], ['تقرير بالحملة الجديدة', 'حملة'], ['ميزانية للحملة', 'الحملة'], ['العميل والموعد', 'موعد'], ['خطة لرمضان', 'رمضان'],
    ['حملة 2026', '٢٠٢٦'], ['حملة ٢٠٢٦', '2026'], ['شيء جديد', 'شي'], ['علي حسن', 'علی'], ['أحمد عبد الله', 'احمد عبد'], ['عرض\u200f الشتاء', 'عرض الشتاء'], ['Meta Ads رمضان', 'رمضان meta'],
    ['أحمد عبدالله', 'احمد عبد الله'], ['أحمد عبد الله', 'عبدالله'], ['منى عبد الرحمن', 'الرحمن'],
  ]) {
    assert.ok(startsWords(text, typed), `«${typed}» starts a word of «${text}»`);
    assert.ok(holdsWords(text, typed), `«${typed}» is in «${text}»`);
  }
});

test('a search for the start of a word is not answered by letters inside another', () => {
  for (const [text, typed] of [['reads', 'ads'], ['ورد الجوري', 'رد'], ['استعلامات', 'علام'], ['حملة رمضان', 'حملة العيد']]) assert.equal(startsWords(text, typed), false, `«${typed}» in «${text}»`);
});

test('the words found are the ones marked, without what is joined to them', () => {
  assert.deepEqual(typedWordSpan(searchFold('خطة بالحملة'), searchFold('الحملة')), [5, 11]);
  assert.deepEqual(typedWordSpan(searchFold('خطة بالحملة'), searchFold('حملة')), [7, 11]);
  assert.deepEqual(typedWordSpan(searchFold('خطة حملة'), searchFold('الحملة')), [4, 8]);
  assert.deepEqual(typedWordSpan('reads', 'ads'), null);
});

test('several words are found anywhere, in any order, and part of one word too', () => {
  assert.ok(holdsWords('مراجعة حملة العيد مع أحمد', 'احمد عيد حملة'));
  assert.ok(holdsWords('استعلامات', 'علام'));
  assert.equal(holdsWords('حملة رمضان', 'رمضان عيد'), false);
  assert.equal(holdsWords('Plan 10 t_0a1', 'plan 0'), false);
});

test('names are ordered as they are read: two people called Ahmad stand together however each was typed', () => {
  const names = ['ياسمين', 'احمد سعيد', 'بدر', 'أحمد عبدالله', 'Maya', 'إسراء', 'omar', 'اسلام', 'آية', 'فريق 10', 'فريق ٢'];
  const order = ['Maya', 'omar', 'احمد سعيد', 'أحمد عبدالله', 'إسراء', 'اسلام', 'آية', 'بدر', 'فريق ٢', 'فريق 10', 'ياسمين'];
  assert.deepEqual([...names].sort(compareNames), order);
  assert.deepEqual([...names].sort(inPlanBoard), order, 'the Plan board orders them the same');
  assert.ok(compareNames('احمد', 'أحمد') !== 0, 'two spellings keep one order');
  assert.equal(compareNames(null, undefined), 0);
});
