import assert from 'node:assert/strict';
import { test } from 'node:test';
import { titled } from '../addons/plan-board/public/titled.mjs';

test('words of several lines are a title, without the marks it was written with, and a description as it stands (#5164)',()=>{
 for(const [words,name,description] of [
  ['## Three captions\n\nOne **idea** each.\n\n1. Slow cup\n2. فنجان الخريف\n','Three captions','One **idea** each.\n\n1. Slow cup\n2. فنجان الخريف'],
  ['**فكرة الريل**\r\nالمشهد الأول: القهوة','فكرة الريل','المشهد الأول: القهوة'],
  // A list keeps every item: its first names the card, and the list is whole under it.
  ['- Script\n- Shoot\n- Cut','Script','- Script\n- Shoot\n- Cut'],
  ['1) **Script**\n2) Shoot','Script','1) **Script**\n2) Shoot'],
  // One line is a title as typed, its marks and all; so is a first line of marks alone.
  ['  # Launch **now** ','# Launch **now**',''],
  ['---\nPlan','---','Plan'],
  ['   \n ','',''],
 ]) assert.deepEqual(titled(words),{name,description},words);
});
