import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { commandInvocationText, routineAskedText, skillInvocationText, writesMessage } from '../lib/skill-invocation.mjs';
import { blueprintMessage, learnMessage, planMessage, skillMessage } from './fake-hermes-socket/words.mjs';

// A Skill run from "/" (#1490) is stored by the Engine as the Skill's whole expanded message (the probe's line 5.9); its
// socket's history and Hermes Desktop show the invocation the person typed instead (5.10, apps/shared/src/skill-scaffold.ts).
// gtmworks reads the session through REST, so it projects the row the same way.
const head=(name)=>`[IMPORTANT: The user has invoked the "${name}" skill, indicating they want you to follow its instructions. The full skill content is loaded below.]`;

test('a single Skill with its instruction is the invocation typed, and one with none is its name',()=>{
 assert.equal(skillInvocationText(`${head('launch-report')}\n\n---\nname: launch-report\n---\nWrite it.\n\nThe user has provided the following instruction alongside the skill invocation: for\n March`),'/launch-report for March');
 assert.equal(skillInvocationText(`${head('launch-report')}\n\nWrite it.`),'/launch-report');
 // The Engine's runtime note after the instruction is not part of it.
 assert.equal(skillInvocationText(`${head('x')}\n\nBody quoting The user has provided the following instruction alongside the skill invocation: not this\n\nThe user has provided the following instruction alongside the skill invocation: this one\n\n[Runtime note: the skill dir is /opt]`),'/x this one');
});

test('a bundle of Skills names its typed keys and its instruction',()=>{
 const bundle='[IMPORTANT: The user has invoked the "/clean /work" skill bundle, loading 2 skills.]\nUser instruction: fix the leak\n\n[Loaded as part of the bundle: clean]';
 assert.equal(skillInvocationText(bundle),'/clean /work fix the leak');
});

test('a single Skill is read from its header alone: words of its own that look like a bundle or an instruction are not',()=>{
 // The instruction says "skill bundle,": still one Skill.
 assert.equal(skillInvocationText(`${head('x')}\n\nWrite it.\n\nThe user has provided the following instruction alongside the skill invocation: use the skill bundle, then stop`),'/x use the skill bundle, then stop');
 // The instruction's words are the last ones that start a paragraph; the same words inside a line of the Skill are not.
 assert.equal(skillInvocationText(`${head('x')}\n\nSay "The user has provided the following instruction alongside the skill invocation: no" to them.`),'/x');
});

test('words that are not a Skill\'s message are none',()=>{
 for(const text of ['hello','[IMPORTANT: something else]','[IMPORTANT: The user has invoked the "" skill',
  '[IMPORTANT: The user has invoked the "x" mean nothing',
  '[IMPORTANT: The user has invoked the "x" skill, but the header never closes\n\nbody']) assert.equal(skillInvocationText(text),null);
});

test('the probe\'s recorded row starts with the header this reads',()=>{
 const probe=readFileSync('docs/engine-probes/conversation-socket.md','utf8');
 assert.match(probe,/^5\.9 .*starts \[IMPORTANT: The user has invoked the "probe-socket-skill" sk/m);
 assert.match(probe,/^5\.10 .*text \/probe-socket-skill on this request/m);
});

// #4476: a command that writes the Agent a message of instructions is drawn as what its writer typed, as a Skill is.
test('a command that writes a message is what the person typed, with its lines kept',()=>{
 assert.equal(commandInvocationText(planMessage('the launch week:\n\n- posts\n- budget')),'/plan the launch week:\n\n- posts\n- budget');
 assert.equal(commandInvocationText(planMessage('')),'/plan');
 assert.equal(commandInvocationText(learnMessage('how we write a caption')),'/learn how we write a caption');
 assert.equal(commandInvocationText(learnMessage('')),'/learn');
 assert.equal(commandInvocationText("Set up the 'Morning brief' automation for me (automation blueprint 'morning-brief'). A brief.\n\nAsk me for each"),'/blueprint morning-brief');
 assert.equal(commandInvocationText(skillMessage('launch-report','Write it.','for March')),'/launch-report for March');
 for(const text of ['/plan the week','hello','Set up the automation for me','[/plan] do it']) assert.equal(commandInvocationText(text),null,text);
});

// #5585: the Engine writes messages that waited together as one row, a blank line between them (the probe's 24.9).
test('a row of several messages is each as its person typed it, with nothing of the Engine\'s prompts',()=>{
 const joined=(...messages)=>commandInvocationText(messages.join('\n\n'));
 assert.equal(joined(planMessage('the spring sale'),planMessage('the summer sale')),'/plan the spring sale\n\n/plan the summer sale');
 assert.equal(joined(planMessage(''),planMessage('the week:\n\n- posts'),learnMessage('our tone'),learnMessage('')),'/plan\n\n/plan the week:\n\n- posts\n\n/learn our tone\n\n/learn');
 assert.equal(joined(blueprintMessage('morning-brief'),skillMessage('launch-report','Write it.','for March'),planMessage('the week')),'/blueprint morning-brief\n\n/launch-report for March\n\n/plan the week');
 // Words of the person's own stay as they are, before a command's message, after it and between two.
 assert.equal(joined(planMessage('the spring sale'),'Keep it short.\n\nAnd warm.'),'/plan the spring sale\n\nKeep it short.\n\nAnd warm.');
 assert.equal(joined('First this.',learnMessage('our tone'),'Then that.',blueprintMessage('morning-brief'),'Thanks.'),'First this.\n\n/learn our tone\n\nThen that.\n\n/blueprint morning-brief\n\nThanks.');
 assert.equal(joined('hello','and another'),null);
 // Words that only look like the Engine's: an automation's opening, and the end of a prompt.
 assert.equal(joined("Set up the 'Ads' board for me.",planMessage('the week')),"Set up the 'Ads' board for me.\n\n/plan the week");
 assert.equal(joined(planMessage('the week'),'Keep it.','Do not start executing in this turn. Thanks.','Bye.'),'/plan the week\n\nKeep it.\n\nDo not start executing in this turn. Thanks.\n\nBye.');
 // A task that quotes a whole prompt is one command's still.
 assert.equal(commandInvocationText(planMessage(`a reader of:\n\n${planMessage('x')}`)),`/plan a reader of:\n\n${planMessage('x').trim()}`);
});

// #5585: read in the pinned Engine's hermes_cli/goal_command.py (_EXACT_HANDLERS, _CONTROL_FIRST_WORDS) and blueprint_cmd.py.
test('/goal with words and /blueprint with a name write a message; a goal\'s control words and a filled automation write none',()=>{
 for(const arg of ['ship it','draft ship it','-- pause the ads','done with the launch','stop the churn']) assert.equal(writesMessage('/goal',arg),true,arg);
 for(const arg of ['','status','show','pause','Resume','continue 5','unpause now','clear','stop','done','wait 12 the build','unwait','gate clear','subgoals','add a title','remove 1']) assert.equal(writesMessage('/goal',arg),false,arg);
 for(const arg of ['morning-brief','morning-brief @file:notes.md']) assert.equal(writesMessage('/blueprint',arg),true,arg);
 for(const arg of ['','morning-brief time=08:00']) assert.equal(writesMessage('/blueprint',arg),false,arg);
});

// A Routine's run's first message, as the pinned Engine stored it (the install job asks the Engine to build such messages
// again, scripts/check-engine-cron-prompt.py): a plain Routine, one with a Skill, one whose Skill is gone, and one with a
// script that also reads another Routine's last output.
const runs=JSON.parse(readFileSync('tests/fixtures/routine-run-asked.json','utf8'));

test('a Routine\'s run shows what was asked, without the Engine\'s own instruction, time and Skill text, and keeps what the run was given',()=>{
 assert.equal(routineAskedText(runs.plain),'REPLY The plain report is ready.');
 assert.equal(routineAskedText(runs.skill),'REPLY The shaped report is ready.');
 assert.equal(routineAskedText(runs.gone),'REPLY Ready without it.');
 const given=routineAskedText(runs.script);
 assert.match(given,/^## Output from job '\w+'\n[\s\S]+\n## Script Output\n[\s\S]+spend=806 leads=22[\s\S]+\n\nREPLY The numbers are in\.$/);
 assert.ok(runs.script.endsWith(given),'nothing after the time line is touched');
});

test('a Routine\'s run with Skills and no words of its own names each Skill, as a chat draws it',()=>{
 // As stored, and as the run page reads a message: trimmed.
 for(const read of [text=>text,text=>text.trim()]) {
  assert.equal(routineAskedText(read(runs.skillAlone)),'/report-shape');
  assert.equal(routineAskedText(read(runs.twoSkillsAlone)),'/report-shape /channel-check');
 }
 // A header worded another way is no name read with certainty.
 const other=runs.skillAlone.replace('The full skill content is loaded below.','Its content is below.');
 assert.equal(routineAskedText(other),other);
});

test('any other text of a run is shown whole',()=>{
 const hint=runs.plain.slice(0,runs.plain.indexOf('[CURRENT RUN TIME'));
 const seam=`\n\nThe user has provided the following instruction alongside the skill invocation: ${hint}`;
 for(const text of ['Write the report',`Explain this: ${runs.plain}`,
  // A later Engine that words its instruction or its time line another way.
  runs.plain.replace('scheduled cron job','scheduled job'),runs.skill.replace('Just produce','Produce'),runs.plain.replace('[CURRENT RUN TIME:','[RUN TIME:'),
  // The seam twice, in the Skill's text or in the words: which one is the Engine's cannot be told.
  runs.skill.replace('Put the totals first',`${seam}Put the totals first`),`${runs.skill}${seam}again`,
  // Nothing after the time line: never an empty box.
  runs.plain.slice(0,runs.plain.indexOf('REPLY')).trim()]) assert.equal(routineAskedText(text),text);
});

