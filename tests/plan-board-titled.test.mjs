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

test('the name of words pasted holds no mark, and a link in it stays in the description (#5311)',()=>{
 const linked='# [The \\[Q4\\] brief](https://example.com/a) for **Monday**\n\nRead it.';
 assert.deepEqual(titled(linked,true),{name:'The [Q4] brief for Monday',description:linked});
 assert.deepEqual(titled('The **new** `plan`\nRead it.',true),{name:'The new plan',description:'Read it.'});
 assert.deepEqual(titled('The **new** plan\nRead it.'),{name:'The **new** plan',description:'Read it.'});
});

test('a paragraph pasted is titled by its first sentence and whole in the description; one typed is a title as it is (#5197)',()=>{
 const advice='Pause the weaker carousel and move EGP 1,500 a day into the brew-guide video, which still leads at EGP 31.5. Then wait five days before changing the budget again.';
 const lead='Pause the weaker carousel and move EGP 1,500 a day into the brew-guide video, which still leads at EGP 31.5';
 assert.deepEqual(titled(advice,true),{name:lead,description:advice});
 assert.deepEqual(titled(advice),{name:advice,description:''});
 // The first paragraph of several, or a list's first item: every word stays under the title.
 assert.deepEqual(titled(`${advice}\r\n\n- One\n- Two`,true),{name:lead,description:`${advice}\n\n- One\n- Two`});
 assert.deepEqual(titled(`${advice}\nMore`),{name:advice,description:'More'});
 assert.deepEqual(titled(`1. ${advice}\n2. Next`,true),{name:lead,description:`1. ${advice}\n2. Next`});
 const bold=`**Launch on Tuesday!** ${advice}`;
 assert.deepEqual(titled(bold,true),{name:'Launch on Tuesday!',description:bold});
 const arabic='أوقفوا الإعلان الأضعف وانقلوا ميزانيته اليومية إلى فيديو التحضير الذي ما زال الأفضل. ثم انتظروا خمسة أيام قبل تغيير الميزانية مرة أخرى حتى تستقر الأرقام.';
 assert.deepEqual(titled(arabic,true),{name:'أوقفوا الإعلان الأضعف وانقلوا ميزانيته اليومية إلى فيديو التحضير الذي ما زال الأفضل',description:arabic});
 // One sentence however long, points that end none, and a short line of two sentences are titles as before.
 for(const words of [`${'word '.repeat(60)}end.`,`Compare the formats we already run, e.g. reels and carousels at a cost of 1.5 and 2.5 a click, vs. what the brief asks for in the coming month`,'Pause it. Then wait.'])
  assert.deepEqual(titled(words,true),{name:words,description:''},words);
});
