import { test } from 'node:test';
import assert from 'node:assert/strict';
import { actionsOfKind, automaticLineKey, daysBack, describeEntry, groupByDay, logCursor, logEmptyNote, logKindLabels, logKinds, matchesFilters, parseBefore, parseKind, parseLogPeriod, parseWho } from '../lib/activity-log.mjs';
import { dayOf } from '../lib/date-format.mjs';
import { i18n } from '../lib/i18n.mjs';
import { activityLogHref } from '../lib/settings-sections.mjs';

// One log for the Company (#11): what each kind of row says, the page's filters and its days.
const omar = '20000000-0000-0000-0000-000000000001', writer = '30000000-0000-0000-0000-000000000001', lead = 'a0000000-0000-0000-0000-000000000001';

test('Card, Member and Agent rows say who changed what', () => {
 const moved = describeEntry({ subject: 'card', action: 'card_changed', details: { field: 'stage_id', old_name: 'Ideas', new_name: 'Writing' } });
 assert.deepEqual([moved.act, moved.from, moved.to], [['logActMoved'], { text: 'Ideas' }, { text: 'Writing' }]);
 // A message an Outside assistant sent in a Conversation (#2135) names the Agent it went to, not a change to it.
 const sent = describeEntry({ subject: 'agent', action: 'conversation_message', agent_id: lead, details: { agent_name: 'Lead' } },
  { agentName: id => id === lead ? 'Lead' : undefined });
 assert.deepEqual([sent.act, sent.obj, i18n('en').t('logActConversationMessage', 'Lead')], [['logActConversationMessage', { text: 'Lead' }], undefined, 'sent a message to Lead'], 'the assistant itself is the row\'s via (#2139)');
 // An act an Outside assistant made on a Card of the Kanban board (#2138) says what was done and names its Agent; the
 // assistant itself is the row's via.
 const passed = describeEntry({ subject: 'company', action: 'kanban_card_passed', agent_id: lead, details: { card: 't_1', agent_name: 'Lead' } });
 assert.deepEqual([passed.act, passed.to, i18n('en').t('logActKanbanPassed')], [['logActKanbanPassed'], { text: 'Lead' }, 'passed a Task in review']);
 const own = { moved: 'logActKanbanMoved', changed: 'logActKanbanChanged', commented: 'logActKanbanCommented', stopped: 'logActKanbanStopped', continued: 'logActKanbanContinued', passed: 'logActKanbanPassed', sent_back: 'logActKanbanSentBack' };
 for (const [act, key] of Object.entries(own)) {
  const row = describeEntry({ subject: 'company', action: `kanban_card_${act}`, details: { card: 't_1', agent_name: 'Lead' }, agent_id: lead });
  assert.equal(row.act[0], key, `${act} reads as its own words`);
  assert.deepEqual(row.to, { text: 'Lead' }, `${act} names its Agent`);
  const en = i18n('en').t(key);
  assert.ok(en && en !== key, `${act} has words`);
  assert.equal(describeEntry({ subject: 'company', action: `kanban_card_${act}`, details: { card: 't_1' } }).to, undefined, `${act} with no Agent names none`);
 }
 assert.equal(new Set(Object.values(own).map(key => i18n('en').t(key))).size, 7, 'no two acts share their words');
 // The same for a message it wrote in that Agent's Team chat (#2137).
 const chatted = describeEntry({ subject: 'agent', action: 'team_chat_message', agent_id: lead, details: { agent_name: 'Lead' } },
  { agentName: id => id === lead ? 'Lead' : undefined });
 assert.deepEqual([chatted.act, chatted.obj, i18n('en').t('logActTeamChatMessage', 'Lead')], [['logActTeamChatMessage', { text: 'Lead' }], undefined, 'sent a message in Lead’s Team chat']);
 // The acts an Outside assistant makes on a running Turn (#2136) name the Agent too, and carry no words.
 const turnActs = { conversation_steer: ['logActConversationSteer', 'steered the work of Lead'], conversation_stop: ['logActConversationStop', 'stopped the work of Lead'],
  conversation_answer: ['logActConversationAnswer', 'answered a question from Lead'], conversation_permission: ['logActConversationPermission', 'answered a Permission request from Lead'] };
 for (const [action, [key, en]] of Object.entries(turnActs)) {
  const row = describeEntry({ subject: 'agent', action, agent_id: lead, details: { agent_name: 'Lead' } }, { agentName: id => id === lead ? 'Lead' : undefined });
  assert.deepEqual([row.act, row.note, i18n('en').t(key, 'Lead')], [[key, { text: 'Lead' }], undefined, en], action);
 }
 // What it did with a question for the person who signed it in (#5561) says so, with no word of the question.
 for (const [act, key, en] of [['left', 'logActQuestionLeft', 'left a question in their own Inbox'], ['changed', 'logActQuestionChanged', 'changed a question in their own Inbox'], ['withdrawn', 'logActQuestionWithdrawn', 'withdrew a question from their own Inbox']]) {
  const row = describeEntry({ subject: 'company', action: `assistant_question_${act}`, details: { question: 4 } });
  assert.deepEqual([row.act, row.obj, row.note, i18n('en').t(key)], [[key], undefined, undefined, en], act);
 }
 const note = describeEntry({ subject: 'card', action: 'note', body: 'A note' });
 assert.deepEqual([note.act, note.note], [['logActNote'], 'A note']);
 // An idea added in the Ideas column (#188) says so.
 const idea = describeEntry({ subject: 'card', action: 'idea_added', details: {} });
 assert.deepEqual([idea.act, idea.to, i18n('en').t('logActIdeaAdded')], [['logActIdeaAdded'], { key: 'boardColIdeas' }, 'added an idea'], 'with the column it landed in');
 // "Undo" on a move (#168) is a row of its own, naming the two board columns the Card left and returned to.
 const back = describeEntry({ subject: 'card', action: 'card_moved_back', details: { old_column: 'planned', new_column: 'progress' } });
 assert.deepEqual([back.act, back.from, back.to], [['logActMovedBack'], { key: 'boardColPlanned' }, { key: 'boardColProgress' }]);
 assert.deepEqual(i18n().t('logActMovedBack'), 'moved the task back');
 // Archiving and restoring a Card (#670) name the column it left for the archive, and the column it came back to.
 const cardArchived = describeEntry({ subject: 'card', action: 'card_archived', details: { column: 'progress' } });
 assert.deepEqual([cardArchived.act, cardArchived.from, cardArchived.to], [['logActArchived'], { key: 'boardColProgress' }, { key: 'logArchive' }]);
 const cardRestored = describeEntry({ subject: 'card', action: 'card_restored', details: { column: 'done' } });
 assert.deepEqual([cardRestored.act, cardRestored.from, cardRestored.to], [['logActRestored'], { key: 'logArchive' }, { key: 'boardColDone' }]);
 assert.deepEqual(['logActArchived', 'logActRestored', 'logArchive'].map(key => i18n().t(key)), ['archived the task', 'restored the task', 'Archived']);
 // An old row that names the old board's Live column keeps its name, though the Engine's board has
 // no Live column (ADR 0033, #846).
 const fromLive = describeEntry({ subject: 'card', action: 'card_archived', details: { column: 'live' } });
 assert.deepEqual(fromLive.from, { key: 'boardColLive' });
 assert.deepEqual(i18n().t('boardColLive'), 'Live');
 // Archiving and restoring a team channel (#675) name the channel, to the archive and back.
 const channelArchived = describeEntry({ subject: 'company', action: 'channel_archived', details: { channel_id: 'x', channel: 'Spring launch' } });
 assert.deepEqual([channelArchived.act, channelArchived.obj, channelArchived.from, channelArchived.to], [['logActChannelArchived'], '#Spring launch', undefined, { key: 'logArchive' }]);
 const channelRestored = describeEntry({ subject: 'company', action: 'channel_restored', details: { channel_id: 'x', channel: 'Spring launch' } });
 assert.deepEqual([channelRestored.act, channelRestored.obj, channelRestored.from, channelRestored.to], [['logActChannelRestored'], '#Spring launch', { key: 'logArchive' }, undefined]);
 assert.deepEqual(['logActChannelArchived', 'logActChannelRestored'].map(key => i18n().t(key)), ['archived the channel', 'restored the channel']);
 // Archiving and restoring a Conversation (#674) are its person's own rows, where its other events go (log_chat_event):
 // the Conversation's title, to the archive and back, whichever subject the row has.
 for (const subject of ['agent', 'card']) {
  const chatArchived = describeEntry({ subject, action: 'conversation_archived', details: { title: 'Plan the launch' } });
  assert.deepEqual([chatArchived.act, chatArchived.obj, chatArchived.from, chatArchived.to], [['logActConversationArchived'], 'Plan the launch', undefined, { key: 'logArchive' }]);
  const chatRestored = describeEntry({ subject, action: 'conversation_restored', details: { title: 'Plan the launch' } });
  assert.deepEqual([chatRestored.act, chatRestored.obj, chatRestored.from, chatRestored.to], [['logActConversationRestored'], 'Plan the launch', { key: 'logArchive' }, undefined]);
 }
 // A Conversation deleted (#1261): who and its title, nothing else of it.
 const chatDeleted = describeEntry({ subject: 'agent', action: 'conversation_deleted', details: { title: 'Plan the launch' } });
 assert.deepEqual([chatDeleted.act, chatDeleted.obj, chatDeleted.from, chatDeleted.to], [['logActConversationDeleted'], 'Plan the launch', undefined, undefined]);
 assert.deepEqual(i18n().t('logActConversationDeleted'), 'deleted the conversation');
 assert.deepEqual(['logActConversationArchived', 'logActConversationRestored'].map(key => i18n().t(key)), ['archived the conversation', 'restored the conversation']);
 const handed = describeEntry({ subject: 'card', action: 'card_changed', details: { field: 'next_actor', old: omar, new: writer } }, { name: id => ({ [omar]: 'Omar', [writer]: 'Cora' })[id] });
 assert.deepEqual([handed.act, handed.from, handed.to], [['logActHandedOver'], { text: 'Omar' }, { text: 'Cora' }]);
 const caption = describeEntry({ subject: 'card', action: 'card_changed', details: { field: 'caption', old: 'a', new: 'b' } });
 assert.deepEqual([caption.act, caption.from, caption.to], [['logActChanged', { key: 'caption' }], undefined, undefined], 'a caption is named, not quoted');
 // An old Card's goal change (#1034): the field's name stays because the log names it, though the Projects page that
 // showed it is gone.
 const goal = describeEntry({ subject: 'card', action: 'card_changed', details: { field: 'goal', old: 'Sell the course', new: 'Sell the spring course' } });
 assert.deepEqual([goal.act, goal.from, goal.to], [['logActChanged', { key: 'goal' }], { text: 'Sell the course' }, { text: 'Sell the spring course' }]);
 assert.deepEqual(i18n().t('goal'), 'Goal');
 const role = describeEntry({ subject: 'member', action: 'member_changed', details: { person_name: 'Sara', old_role: 'viewer', new_role: 'manager' } });
 assert.deepEqual([role.act, role.obj, role.from, role.to], [['logActMemberRole'], 'Sara', { key: 'viewer' }, { key: 'manager' }]);
 const added = describeEntry({ subject: 'agent', action: 'agent_added', agent_id: lead, details: {} }, { agentName: id => id === lead ? 'Lead' : undefined });
 assert.deepEqual([added.act, added.obj], [['logActAgentAdded'], 'Lead']);
 const requested = describeEntry({ subject: 'agent', action: 'agent_requested', details: { agent_name: 'Meta Ads', job: 'Runs the Meta ads.' } });
 assert.deepEqual([requested.act, requested.obj, requested.to], [['logActAgentRequested'], 'Meta Ads', { text: 'Runs the Meta ads.' }]);
 const rule = 'From now on, send nothing to the client before I see it';
 const saved = describeEntry({ subject: 'agent', action: 'agent_rule_saved', agent_id: lead, details: { agent_name: 'Ads', rule } });
 assert.deepEqual([saved.act, saved.obj, saved.to], [['logActRuleSaved', { text: 'Ads' }], rule, { key: 'logRuleInEffect' }], 'the rule is the object, said in the chat and in effect now');
 const removed = describeEntry({ subject: 'agent', action: 'agent_rule_removed', agent_id: lead, details: { rule: 'x'.repeat(200) } }, { agentName: id => id === lead ? 'Ads' : undefined });
 assert.deepEqual([removed.act, removed.obj.length, removed.to], [['logActRuleRemoved', { text: 'Ads' }], 80, undefined]);
 const restored = describeEntry({ subject: 'agent', action: 'agent_rule_restored', agent_id: lead, details: { agent_name: 'Ads', rule } });
 assert.deepEqual([restored.act, restored.obj, restored.to], [['logActRuleRestored', { text: 'Ads' }], rule, { key: 'logRuleInEffect' }], 'a rule brought back is in effect again');
 assert.equal(i18n('en').t('logActRuleRestored', 'Ads'), 'brought back a rule for Ads');
 // A skill written into an Agent's profile, or switched for it: the skill is the object, the Agent named in the act.
 const skills = ['skill_written', 'skill_enabled', 'skill_disabled'].map(action => describeEntry({ subject: 'agent', action, agent_id: lead, details: { agent_name: 'Ads', skill: 'weekly-recap' } }));
 assert.deepEqual(skills.map(entry => [entry.act, entry.obj]), [[['logActSkillWritten', { text: 'Ads' }], 'weekly-recap'], [['logActSkillEnabled', { text: 'Ads' }], 'weekly-recap'], [['logActSkillDisabled', { text: 'Ads' }], 'weekly-recap']]);
 assert.equal(i18n('en').t('logActSkillDisabled', 'Ads'), 'switched off a skill for Ads');
 // A field saved from an Agent's page (#161): the Agent is named in the act and the field is what changed. About keeps
 // no text, so it reads Edited; a field this version has no words for reads as a change to the Agent.
 const setting = describeEntry({ subject: 'agent', action: 'agent_setting_changed', agent_id: lead, details: { agent_name: 'Ads', field: 'about' } });
 assert.deepEqual([setting.act, setting.obj, setting.from, setting.to], [['logActSettingChanged', { key: 'logFieldAbout' }, { text: 'Ads' }], undefined, undefined, { key: 'logEdited' }]);
 { const { t } = i18n(); const [key, ...args] = setting.act; assert.deepEqual([t(key, ...args.map(value => 'key' in value ? t(value.key) : value.text)), t('logEdited')], ['changed the description in the settings of Ads', 'Edited']); }
 const unknownField = describeEntry({ subject: 'agent', action: 'agent_setting_changed', agent_id: lead, details: { agent_name: 'Ads', field: 'thinking' } }, { agentName: () => 'Ads' });
 assert.deepEqual([unknownField.act, unknownField.to], [['logActAgentChanged'], undefined], 'a field with no words is never guessed');
 // The standing instructions read as Edited too (#176): their text is never in the row.
 const instructions = describeEntry({ subject: 'agent', action: 'agent_setting_changed', agent_id: lead, details: { agent_name: 'Ads', field: 'instructions' } });
 assert.deepEqual([instructions.act, instructions.obj, instructions.from, instructions.to], [['logActSettingChanged', { key: 'logFieldInstructions' }, { text: 'Ads' }], undefined, undefined, { key: 'logEdited' }]);
 { const { t } = i18n(); const [key, ...args] = instructions.act; assert.deepEqual(t(key, ...args.map(value => 'key' in value ? t(value.key) : value.text)), 'changed the instructions in the settings of Ads'); }
 // The Voice section saved on the Agent's page (#162): one row named by the section, with no value in it.
 const voice = describeEntry({ subject: 'agent', action: 'agent_setting_changed', agent_id: lead, details: { agent_name: 'Ads', field: 'voice' } });
 assert.deepEqual([voice.act, voice.obj, voice.from, voice.to], [['logActSettingChanged', { key: 'logFieldVoice' }, { text: 'Ads' }], undefined, undefined, undefined]);
 // Good morning (#182): the time before and after, or Off.
 const morning = describeEntry({ subject: 'agent', action: 'agent_setting_changed', agent_id: lead, details: { agent_name: 'Lead', field: 'morning', old: 'off', new: '9:00' } });
 assert.deepEqual([morning.act, morning.from, morning.to], [['logActSettingChanged', { key: 'logFieldMorning' }, { text: 'Lead' }], { key: 'logOff' }, { key: 'logMorningAt1', values: ['9', '00'] }]);
 const morningOff = describeEntry({ subject: 'agent', action: 'agent_setting_changed', agent_id: lead, details: { agent_name: 'Lead', field: 'morning', old: '9:30', new: 'off' } });
 assert.deepEqual([morningOff.from, morningOff.to], [{ key: 'logMorningAt1', values: ['9', '30'] }, { key: 'logOff' }]);
 const morningOther = describeEntry({ subject: 'agent', action: 'agent_setting_changed', agent_id: lead, details: { agent_name: 'Lead', field: 'morning', old: '17:30', new: 'other' } });
 assert.deepEqual([morningOther.from, morningOther.to], [{ key: 'logMorningAt3', values: ['5', '30'] }, { key: 'logMorningOther' }]);
 // What a Routine did with a risky step was one Agent's choice until #5582: a line written then keeps its words.
 const routine = describeEntry({ subject: 'agent', action: 'agent_setting_changed', agent_id: lead, details: { agent_name: 'Ads', setting: 'approvals.cron_mode', old: 'deny', new: 'approve' } });
 assert.deepEqual([routine.act, routine.from, routine.to], [['logActSettingChanged', { key: 'settingApprovalRoutine' }, { text: 'Ads' }], { text: 'deny' }, { text: 'approve' }]);
 assert.equal(i18n('en').t('settingApprovalRoutine'), 'What a Routine does with a risky step and nobody there');
 // Archiving idle Conversations (#1470): Off, or the days it archives after.
 const archive = describeEntry({ subject: 'agent', action: 'agent_setting_changed', agent_id: lead, details: { agent_name: 'Lead', field: 'archive', old: 'off', new: '7' } });
 assert.deepEqual([archive.act, archive.from, archive.to], [['logActSettingChanged', { key: 'logFieldArchive' }, { text: 'Lead' }], { key: 'logOff' }, { key: 'logArchiveAfter', values: ['7'] }]);
 const archiveOff = describeEntry({ subject: 'agent', action: 'agent_setting_changed', agent_id: lead, details: { agent_name: 'Lead', field: 'archive', old: '30', new: 'off' } });
 assert.deepEqual([archiveOff.from, archiveOff.to], [{ key: 'logArchiveAfter', values: ['30'] }, { key: 'logOff' }]);
 const archiveHalf = describeEntry({ subject: 'agent', action: 'agent_setting_changed', agent_id: lead, details: { agent_name: 'Lead', field: 'archive', old: 'off', new: '0.5' } });
 assert.deepEqual([archiveHalf.from, archiveHalf.to], [{ key: 'logOff' }, { key: 'logArchiveAfterHours', values: ['12'] }]);
 // A rename (#1569): the old name and the new one, as written.
 const renamed = describeEntry({ subject: 'agent', action: 'agent_setting_changed', agent_id: lead, actor_name: 'Karim', details: { agent_name: 'Docs Desk', field: 'name', old: 'FAQ Tuesday', new: 'Docs Desk' } });
 assert.deepEqual([renamed.act, renamed.from, renamed.to], [['logActSettingChanged', { key: 'logFieldName' }, { text: 'Docs Desk' }], { text: 'FAQ Tuesday' }, { text: 'Docs Desk' }]);
 { const { t } = i18n(); const [key, ...args] = renamed.act; assert.deepEqual(t(key, ...args.map(value => 'key' in value ? t(value.key) : value.text)), 'changed the name in the settings of Docs Desk'); }
 { const { t } = i18n(); const [key, ...args] = voice.act; assert.deepEqual(t(key, ...args.map(value => 'key' in value ? t(value.key) : value.text)), 'changed the voice in the settings of Ads'); }
 // A setting on an Agent's Engine profile (#125): its label, then the value before and after; a yes or no is a word.
 const engineSetting = describeEntry({ subject: 'agent', action: 'agent_setting_changed', agent_id: lead, details: { agent_name: 'Ads', setting: 'memory.memory_char_limit', old: 2200, new: 3000 } });
 assert.deepEqual([engineSetting.act, engineSetting.from, engineSetting.to], [['logActSettingChanged', { key: 'settingMemorySize' }, { text: 'Ads' }], { text: '2200' }, { text: '3000' }]);
 assert.equal(i18n('en').t('logActSettingChanged', 'Memory size', 'Ads'), 'changed Memory size in the settings of Ads');
 const toggled = describeEntry({ subject: 'agent', action: 'agent_setting_changed', agent_id: lead, details: { agent_name: 'Ads', setting: 'memory.memory_enabled', old: true, new: false } });
 assert.deepEqual([toggled.from, toggled.to], [{ key: 'logOn' }, { key: 'logOff' }]);
 const unknown = describeEntry({ subject: 'agent', action: 'agent_setting_changed', agent_id: lead, details: { agent_name: 'Ads', setting: 'gone.away', old: 'a', new: 'b' } });
 // A setting only the Engine's description names (#1212, the Advanced settings tab) is named as Hermes names it.
 assert.deepEqual([unknown.act, unknown.from, unknown.to], [['logActSettingChanged', { text: 'gone.away' }, { text: 'Ads' }], { text: 'a' }, { text: 'b' }]);
 // A value the row left out because it matches what public.secret_like refuses reads as withheld, never as no value;
 // each side says whether it was the one withheld, so an unset value before a withheld one still reads None (#2020).
 const withheldOld = describeEntry({ subject: 'agent', action: 'agent_setting_changed', agent_id: lead, details: { agent_name: 'Ads', setting: 'memory.memory_char_limit', withheld_old: true, new: 3000 } });
 assert.deepEqual([withheldOld.from, withheldOld.to], [{ key: 'logWithheld' }, { text: '3000' }]);
 const withheldNew = describeEntry({ subject: 'agent', action: 'agent_setting_changed', agent_id: lead, details: { agent_name: 'Ads', setting: 'memory.memory_char_limit', withheld_new: true } });
 assert.deepEqual([withheldNew.from, withheldNew.to], [{ key: 'logNone' }, { key: 'logWithheld' }]);
 assert.deepEqual(i18n().t('logWithheld'), 'Withheld');
 // The main Agent changed an Agent's learning mode for an Administrator (#1134): two approvals, one act, in the words
 // the Learning screen uses, a mixed mode included.
 const learning = describeEntry({ subject: 'agent', action: 'agent_setting_changed', agent_id: lead, details: { agent_name: 'Ads', setting: 'learning_mode', old: 'auto', new: 'ask' } });
 assert.deepEqual([learning.act, learning.from, learning.to], [['logActSettingChanged', { key: 'settingsLearning' }, { text: 'Ads' }], { key: 'settingsLearnOnItsOwn' }, { key: 'settingsLearnAsks' }]);
 assert.deepEqual(describeEntry({ subject: 'agent', action: 'agent_setting_changed', agent_id: lead, details: { agent_name: 'Ads', setting: 'learning_mode', old: 'mixed', new: 'auto' } }).from, { key: 'settingsLearnMixedName' });
 assert.deepEqual(i18n().t('logActSettingChanged', i18n().t('settingsLearning'), 'Ads'), 'changed Learning in the settings of Ads');
 // Every Agent learns by itself since #1483, and a line written before it still draws in its own words: a learning mode,
 // and either write approval changed alone, each with words of its own.
 const approval = describeEntry({ subject: 'agent', action: 'agent_setting_changed', agent_id: lead, details: { agent_name: 'Ads', setting: 'memory.write_approval', old: false, new: true } });
 assert.deepEqual([approval.act, approval.from, approval.to], [['logActSettingChanged', { key: 'settingMemoryApproval' }, { text: 'Ads' }], { key: 'logOff' }, { key: 'logOn' }]);
 assert.deepEqual(describeEntry({ subject: 'agent', action: 'agent_setting_changed', agent_id: lead, details: { agent_name: 'Ads', setting: 'skills.write_approval', old: true, new: false } }).act[1], { key: 'settingSkillsApproval' });
 for (const key of ['settingsLearning', 'settingsLearnOnItsOwn', 'settingsLearnAsks', 'settingsLearnMixedName', 'settingMemoryApproval', 'settingSkillsApproval'])
  assert.notEqual(i18n().t(key), key, key);
 // An Agent's memory cleared by the Owner (#350): the Agent is named, and no note text is ever in the row.
 const cleared = describeEntry({ subject: 'agent', action: 'memory_reset', agent_id: lead, details: { agent_name: 'Ads' } });
 assert.deepEqual([cleared.act, cleared.obj], [['logActMemoryReset', { text: 'Ads' }], undefined]);
 assert.equal(i18n('en').t('logActMemoryReset', 'Ads'), 'reset the memory of Ads');
 // A person woke an Agent's Screen (#712): the person is the actor and the Agent is named.
 const woken = describeEntry({ subject: 'agent', action: 'agent_screen_woken', agent_id: lead, details: { agent_name: 'Ads' } });
 assert.deepEqual([woken.act, woken.obj, woken.to], [['logActScreenWoken', { text: 'Ads' }], undefined, undefined]);
 assert.equal(i18n('en').t('logActScreenWoken', 'Ads'), 'woke the screen of Ads');
 // A file deleted from an Agent's generated images or videos (#1260): the Agent is named, the path in the folder is the
 // object, and a folder this version has no words for reads as a change to the Agent.
 const [image, video] = ['images', 'videos'].map(root => describeEntry({ subject: 'agent', action: 'agent_library_deleted', agent_id: lead, details: { agent_name: 'Ads', root, path: 'drafts/promo.png' } }));
 assert.deepEqual([image.act, image.obj, video.act], [['logActLibraryDeletedImages', { text: 'Ads' }], 'drafts/promo.png', ['logActLibraryDeletedVideos', { text: 'Ads' }]]);
 assert.equal(i18n('en').t('logActLibraryDeletedImages', 'Ads'), 'deleted from the images Ads generated');
 assert.notEqual(describeEntry({ subject: 'agent', action: 'agent_library_deleted', agent_id: lead, details: { agent_name: 'Ads', root: 'cache', path: 'x' } }).act[0], 'logActLibraryDeletedImages');
 // #1263: a file uploaded, a folder made and a file deleted in its work folder, each with the path as the object.
 const work = ['agent_library_uploaded', 'agent_library_folder_made', 'agent_library_deleted'].map(action => describeEntry({ subject: 'agent', action, agent_id: lead, details: { agent_name: 'Ads', root: 'work', path: 'brief/notes.pdf' } }));
 assert.deepEqual(work.map(row => [row.act, row.obj]),
  ['logActLibraryUploaded', 'logActLibraryFolderMade', 'logActLibraryDeletedWork'].map(key => [[key, { text: 'Ads' }], 'brief/notes.pdf']));
 assert.equal(i18n('en').t('logActLibraryUploaded', 'Ads'), 'uploaded to the Library of Ads');
 // An upload is only ever to the work folder: one named elsewhere has no words here.
 assert.notEqual(describeEntry({ subject: 'agent', action: 'agent_library_uploaded', agent_id: lead, details: { agent_name: 'Ads', root: 'images', path: 'x' } }).act[0], 'logActLibraryUploaded');
 // Control of its Screen taken and given back (#713).
 const [taken, given] = ['agent_screen_taken', 'agent_screen_given_back'].map(action => describeEntry({ subject: 'agent', action, agent_id: lead, details: { agent_name: 'Ads' } }));
 assert.deepEqual([taken.act, given.act], [['logActScreenTaken', { text: 'Ads' }], ['logActScreenGivenBack', { text: 'Ads' }]]);
 assert.equal(i18n('en').t('logActScreenTaken', 'Ads'), 'took control of the screen of Ads');
 assert.equal(i18n('en').t('logActScreenGivenBack', 'Ads'), 'gave control of the screen back to Ads');
 // One note of an Agent's memory edited, or forgotten by the Owner (#191): the Agent is named, the note never is.
 const [edited, forgotten] = ['memory_edit', 'memory_forget'].map(action => describeEntry({ subject: 'agent', action, agent_id: lead, details: { agent_name: 'Ads' } }));
 assert.deepEqual([edited.act, edited.obj], [['logActMemoryEdit', { text: 'Ads' }], undefined]);
 assert.deepEqual([forgotten.act, forgotten.obj], [['logActMemoryForget', { text: 'Ads' }], undefined]);
 assert.equal(i18n('en').t('logActMemoryEdit', 'Ads'), 'edited a note in the memory of Ads');
 assert.equal(i18n('en').t('logActMemoryForget', 'Ads'), 'forgot a note in the memory of Ads');
 // A Contributor's rule suggested for the team, then approved or refused, naming who taught it (#25).
 const [suggested, approved, rejected] = ['agent_rule_suggested', 'agent_rule_approved', 'agent_rule_rejected'].map(action => describeEntry({ subject: 'agent', action, agent_id: lead, details: { agent_name: 'Ads', rule, ...(action === 'agent_rule_suggested' ? {} : { taught_by: 'Youssef' }) } }));
 assert.deepEqual([suggested.act, suggested.obj, suggested.to], [['logActRuleSuggested', { text: 'Ads' }, { text: '' }], rule, { key: 'logRuleWaiting' }]);
 assert.deepEqual([approved.act, approved.obj, approved.to], [['logActRuleApproved', { text: 'Ads' }, { text: 'Youssef' }], rule, { key: 'logRuleTeamWide' }]);
 assert.deepEqual([rejected.act, rejected.obj, rejected.to], [['logActRuleRejected', { text: 'Ads' }, { text: 'Youssef' }], rule, { key: 'logRuleOwnWork' }]);
 assert.equal(i18n('en').t('logActRuleApproved', 'Ads', 'Youssef'), 'approved what Youssef taught Ads');
 // An invitation names the email and "{Role} · Invite sent" (#185).
 const invited = describeEntry({ subject: 'member', action: 'member_invited', details: { email: 'nour@pqlearn.example', role: 'contributor', private: 'managers' } });
 assert.deepEqual([invited.act, invited.obj, invited.to], [['logActMemberInvited'], 'nour@pqlearn.example', { key: 'logInvitedContributor' }]);
 assert.deepEqual([i18n().t('logActMemberInvited'), i18n().t('logInvitedContributor')], ['invited a member', 'Contributor · Invite sent']);
 // An Invite link made, the Person who joined with it, and one its Administrator cancelled: each names the link by its
 // label and its Role (#950, #951).
 const linkMade = describeEntry({ subject: 'member', action: 'invite_link_made', details: { label: 'Nour Salah', role: 'contributor', private: 'managers' } });
 const linkUsed = describeEntry({ subject: 'member', action: 'invite_link_used', person_id: lead, details: { label: 'Nour Salah', role: 'viewer', person_name: 'Nour' } });
 const linkCancelled = describeEntry({ subject: 'member', action: 'invite_link_cancelled', details: { label: 'Nour Salah', role: 'contributor', private: 'managers' } });
 assert.deepEqual([linkMade.act, linkMade.obj, linkMade.to], [['logActInviteLinkMade'], 'Nour Salah', { key: 'contributor' }]);
 assert.deepEqual([linkUsed.act, linkUsed.obj, linkUsed.to], [['logActInviteLinkUsed'], 'Nour Salah', { key: 'viewer' }]);
 assert.deepEqual([linkCancelled.act, linkCancelled.obj, linkCancelled.to], [['logActInviteLinkCancelled'], 'Nour Salah', { key: 'contributor' }]);
 assert.deepEqual([i18n().t('logActInviteLinkMade'), i18n().t('logActInviteLinkUsed'), i18n().t('logActInviteLinkCancelled')], ['made an invite link for', 'joined with the invite link for', 'cancelled an invite link for']);
 // The Agents a link gives besides the main one (#1432) follow its Role, by name, for a reader who sees them: an Agent
 // hidden from the reader, or gone, is not named, and a link that gives none, or a line from before, names the Role alone.
 const seo = 'a1432000-0000-0000-0000-000000000002', ads = 'a1432000-0000-0000-0000-000000000003', hidden = 'a1432000-0000-0000-0000-000000000004';
 const agentName = id => ({ [seo]: 'SEO', [ads]: 'Ads' })[id];
 const withAgents = describeEntry({ subject: 'member', action: 'invite_link_made', details: { label: 'Nour Salah', role: 'contributor', private: 'managers', agents: [ads, hidden, seo] } }, { agentName });
 assert.deepEqual([withAgents.obj, withAgents.to], ['Nour Salah', { key: 'logInviteRoleAgents', values: [{ key: 'contributor' }, 'Ads, SEO'] }]);
 const joinedWithAgents = describeEntry({ subject: 'member', action: 'invite_link_used', person_id: lead, details: { label: 'Nour Salah', role: 'viewer', person_name: 'Nour', agents: [seo] } }, { agentName });
 assert.deepEqual(joinedWithAgents.to, { key: 'logInviteRoleAgents', values: [{ key: 'viewer' }, 'SEO'] });
 for (const agents of [[], [hidden], 'not a list', [7]]) assert.deepEqual(describeEntry({ subject: 'member', action: 'invite_link_made', details: { label: 'Nour', role: 'viewer', agents } }, { agentName }).to, { key: 'viewer' }, 'no Agent the reader sees: the Role alone');
 { const { t } = i18n(); assert.deepEqual(t('logInviteRoleAgents', t('contributor'), 'Ads, SEO'), 'Contributor · sees Ads, SEO'); }
 // A Guest link (#1371): made for an email, used by the Guest who joined with it, a Guest removed; no Role is named.
 const guestMade = describeEntry({ subject: 'member', action: 'guest_link_made', details: { label: 'sara@client.example', private: 'managers' } });
 const guestUsed = describeEntry({ subject: 'member', action: 'guest_link_used', person_id: lead, details: { label: 'sara@client.example', person_name: 'Sara', private: 'managers' } });
 const guestRemoved = describeEntry({ subject: 'member', action: 'guest_removed', person_id: lead, details: { person_name: 'Sara' } });
 assert.deepEqual([guestMade.act, guestMade.obj, guestMade.to], [['logActGuestLinkMade'], 'sara@client.example', undefined]);
 assert.deepEqual([guestUsed.act, guestUsed.obj, guestUsed.to], [['logActGuestLinkUsed'], 'sara@client.example', undefined]);
 assert.deepEqual([guestRemoved.act, guestRemoved.obj], [['logActGuestRemoved'], 'Sara']);
 assert.deepEqual(['logActGuestLinkMade', 'logActGuestLinkUsed', 'logActGuestRemoved'].map(key => i18n().t(key)), ['invited as a Guest', 'joined as a Guest with the link for', 'removed the Guest']);
 // A password link (#954): its maker names the Member it is for; the Member who used it is the actor and names no one else.
 const passwordMade = describeEntry({ subject: 'member', action: 'password_link_made', person_id: lead, details: { person_name: 'Nour', private: 'managers' } });
 const passwordUsed = describeEntry({ subject: 'member', action: 'password_link_used', person_id: lead, details: { person_name: 'Nour', private: 'managers' } });
 assert.deepEqual([passwordMade.act, passwordMade.obj], [['logActPasswordLinkMade'], 'Nour']);
 assert.deepEqual([passwordUsed.act, passwordUsed.obj], [['logActPasswordLinkUsed'], undefined]);
 const passwordCancelled = describeEntry({ subject: 'member', action: 'password_link_cancelled', person_id: lead, details: { person_name: 'Nour', private: 'managers' } });
 assert.deepEqual([passwordCancelled.act, passwordCancelled.obj], [['logActPasswordLinkCancelled'], 'Nour']);
 assert.deepEqual(i18n().t('logActPasswordLinkCancelled'), 'ended an earlier password link for');
 assert.deepEqual([i18n().t('logActPasswordLinkMade'), i18n().t('logActPasswordLinkUsed')], ['made a password link for', 'set a new password with a password link']);
 // A Member's Outside assistant an Administrator ended (#2140) names both; one who left by themselves removed nobody.
 const assistantEnded = describeEntry({ subject: 'member', action: 'assistant_ended', person_id: lead, details: { person_name: 'Nour', assistant: 'Claude', private: 'owners', teller: lead } });
 assert.deepEqual([assistantEnded.act, assistantEnded.obj, assistantEnded.to], [['logActAssistantEnded'], 'Nour', { text: 'Claude' }]);
 const left = describeEntry({ subject: 'member', action: 'member_removed', actor_id: lead, person_id: lead, details: { person_name: 'Nour' } });
 const removedByAnother = describeEntry({ subject: 'member', action: 'member_removed', actor_id: seo, person_id: lead, details: { person_name: 'Nour' } });
 assert.deepEqual([left.act, left.obj, removedByAnother.act, removedByAnother.obj], [['logActMemberLeft'], undefined, ['logActMemberRemoved'], 'Nour']);
 assert.deepEqual(['logActAssistantEnded', 'logActMemberLeft'].map(name => i18n().t(name)), ['ended an outside assistant of', 'left the company']);
 const long = describeEntry({ subject: 'card', action: 'card_changed', details: { field: 'title', old: 'x'.repeat(200), new: 'y' } });
 assert.equal(long.from.text.length, 80);
 // Every act and value key has words.
 const rows = [moved, back, note, idea, handed, caption, role, added, requested, saved, removed, suggested, approved, rejected, describeEntry({ subject: 'card', action: 'unknown' }), describeEntry({ subject: 'member', action: 'agent_granted', details: {} }), invited, linkMade, linkUsed, linkCancelled, withAgents, joinedWithAgents, passwordMade, passwordUsed, passwordCancelled, ...['manager', 'viewer'].map(role => describeEntry({ subject: 'member', action: 'member_invited', details: { email: 'a@b.co', role } }))];
 const { t } = i18n();
 for (const line of rows) {
  t(line.act[0], ...line.act.slice(1).map(value => 'key' in value ? t(value.key) : value.text));
  for (const value of [line.from, line.to]) if (value && 'key' in value) t(value.key);
 }
});

test('an Agent delivered the draft, named by its title; a card kind with no words reads as a change (#136)', () => {
 const shown = describeEntry({ subject: 'agent', action: 'agent_card_shown', agent_id: lead, details: { card: { kind: 'draft', title: 'Campaign plan' }, private: true } });
 assert.deepEqual([shown.act, shown.obj, shown.from, shown.to], [['logActDraftShown'], 'Campaign plan', undefined, undefined]);
 assert.deepEqual(i18n().t('logActDraftShown'), 'delivered the draft');
 const later = describeEntry({ subject: 'agent', action: 'agent_card_shown', agent_id: lead, details: { card: { kind: 'question', title: 'Which angle?' } } }, { agentName: () => 'Ads' });
 assert.deepEqual([later.act, later.obj], [['logActAgentChanged'], 'Ads']);
});

test('an Agent reviewed, named by the review\'s title, with how many texts are fine and how many need an edit; a row with no counts still reads (#137)', () => {
 const reviewed = describeEntry({ subject: 'agent', action: 'agent_card_shown', agent_id: lead, details: { card: { kind: 'review', title: 'Review of the December ad texts', fine: 2, edits: 1 }, private: true } });
 assert.deepEqual([reviewed.act, reviewed.obj, reviewed.from, reviewed.to], [['logActReviewShown'], 'Review of the December ad texts', undefined, { key: 'logReviewCounts', values: ['2', '1'] }]);
 { const { t } = i18n(); assert.deepEqual([t('logActReviewShown'), t('logReviewCounts', '2', '1')], ['reviewed', 'Fine: 2 · To edit: 1']); }
 for (const card of [{ kind: 'review', title: 'Hooks review' }, { kind: 'review', title: 'Hooks review', fine: '2', edits: 1 }, { kind: 'review', title: 'Hooks review', fine: -1, edits: 1 }]) {
  const line = describeEntry({ subject: 'agent', action: 'agent_card_shown', agent_id: lead, details: { card } });
  assert.deepEqual([line.act, line.obj, line.to], [['logActReviewShown'], 'Hooks review', undefined], JSON.stringify(card));
 }
});

// #138: the person who answered is the row's actor; the row keeps the question and the answer, privately.
test('a person answered an Agent\'s question: the Agent is named, the question is the object and the answer what it went to', () => {
 const answered = describeEntry({ subject: 'agent', action: 'agent_question_answered', agent_id: lead, details: { question: { text: 'Choose the ad angle', answer: 'From graduate to working accountant' }, private: true } }, { agentName: () => 'Ads' });
 assert.deepEqual([answered.act, answered.obj, answered.from, answered.to], [['logActQuestionAnswered', { text: 'Ads' }], 'Choose the ad angle', undefined, { text: 'From graduate to working accountant' }]);
 assert.deepEqual(i18n().t('logActQuestionAnswered', 'Ads'), 'answered Ads’s question');
 const bare = describeEntry({ subject: 'agent', action: 'agent_question_answered', agent_id: lead, details: { question: { text: 7 } } }, { agentName: () => 'Ads' });
 assert.deepEqual([bare.act, bare.obj, bare.to], [['logActQuestionAnswered', { text: 'Ads' }], undefined, undefined]);
});

// #139: a handed step has one log row, its person's "Done it", with the step's title, from "Handed to you" to "Done it"
// (design-reference: handDone's log line).
test('a person did a step an Agent handed them, named by the step\'s title', () => {
 const done = describeEntry({ subject: 'agent', action: 'agent_hand_done', agent_id: lead, details: { hand: { title: 'Publish the article' }, private: true } }, { agentName: () => 'SEO' });
 assert.deepEqual([done.act, done.obj, done.from, done.to], [['logActHandDone'], 'Publish the article', { key: 'logHandOpen' }, { key: 'logHandDone' }]);
 { const { t } = i18n(); assert.deepEqual([t('logActHandDone'), t('logHandOpen'), t('logHandDone')], ['did it', 'Handed to you', 'Done it']); }
 const bare = describeEntry({ subject: 'agent', action: 'agent_hand_done', agent_id: lead, details: { hand: { title: 7 } } });
 assert.deepEqual([bare.act, bare.obj], [['logActHandDone'], undefined]);
});

// #163: the person who decided is the row's actor; what the Agent's Run asked is the object, from "Waiting for OK" to the
// outcome (design-reference: decide's log line).
test('a person decided what an Agent asked to do: allowed or refused, what was asked, from Waiting for OK to the outcome', () => {
 const lines = ['once', 'always', 'deny'].map(choice => describeEntry({ subject: 'agent', action: 'agent_permission_decided', agent_id: lead, details: { permission: { text: 'delete the old exports', choice }, private: true } }, { agentName: () => 'Ads' }));
 assert.deepEqual(lines.map(line => [line.act, line.obj, line.from, line.to]), [
  [['logActPermissionAllowed', { text: 'Ads' }], 'delete the old exports', { key: 'logPermissionWaiting' }, { key: 'permissionAllowedOnce' }],
  [['logActPermissionAllowed', { text: 'Ads' }], 'delete the old exports', { key: 'logPermissionWaiting' }, { key: 'permissionAlwaysAllowed' }],
  [['logActPermissionRefused', { text: 'Ads' }], 'delete the old exports', { key: 'logPermissionWaiting' }, { key: 'permissionNotAllowed' }]]);
 { const { t } = i18n(); assert.deepEqual([t('logActPermissionAllowed', 'Ads'), t('logActPermissionRefused', 'Ads'), t('logPermissionWaiting'), t('permissionAllowedOnce'), t('permissionAlwaysAllowed'), t('permissionNotAllowed')], ['approved Ads’s request', 'refused Ads’s request', 'Waiting for OK', 'Allowed once', 'Always allowed', 'Not allowed']); }
 const bare = describeEntry({ subject: 'agent', action: 'agent_permission_decided', agent_id: lead, details: { permission: { text: 7, choice: 'deny' } } }, { agentName: () => 'Ads' });
 assert.deepEqual([bare.act, bare.obj], [['logActPermissionRefused', { text: 'Ads' }], undefined]);
 const unknown = describeEntry({ subject: 'agent', action: 'agent_permission_decided', agent_id: lead, details: { permission: { text: 'delete', choice: 'session' } } }, { agentName: () => 'Ads' });
 assert.deepEqual([unknown.act, unknown.obj, unknown.to], [['logActAgentChanged'], 'Ads', undefined], 'a choice with no words is never read as allowed');
});

// #166: a standing permission revoked reads as the reference's line: who revoked, the permission, Standing to Will ask again.
// #5427: a standing permission for a whiteboard names no board, and what a Run did by it is counted.
test('a whiteboard let to an Agent\'s Routines, and what a Run did there, are told with no word of the board', () => {
 const { t } = i18n(); const standing = { id: 'p', kind: 'whiteboard', writes: true, given_by: 'Omar' };
 const said = (action, details) => { const line = describeEntry({ subject: 'agent', action, agent_id: lead, details: { agent_name: 'Ads', standing, ...details } }, { agentName: () => 'Ads' }); return [t(line.act[0], ...line.act.slice(1).map(one => one.text)), line.obj, t(line.to.key, ...line.to.values ?? [])]; };
 assert.deepEqual(said('agent_permission_given', { routines: 1 }), ['let Ads use a whiteboard in its Routines', undefined, 'Read and write']);
 assert.deepEqual(said('agent_permission_again', { standing: { ...standing, writes: false } }), ['allowed a changed Routine of Ads to use a whiteboard again', undefined, 'Read']);
 assert.deepEqual(said('agent_permission_taken_back', {}), ['took back a whiteboard from the Routines of Ads', undefined, 'Read and write']);
 assert.deepEqual(said('agent_permission_used', { routine: 'Weekly look', did: { added: 2, edited: 1, moved: 0, joined: 1 } }), ['used a whiteboard Omar allowed, in the Routine', 'Weekly look', '2 added, 1 edited, 0 moved, 1 joined']);
 assert.deepEqual(said('agent_permission_used', { routine: 'Weekly look', did: { added: 0, edited: 0, moved: 0, joined: 0 } })[2], 'Read only, nothing changed');
 assert.equal(describeEntry({ subject: 'agent', action: 'agent_permission_used', agent_id: lead, details: { agent_name: 'Ads', standing, routine: 'Weekly look' } }, { agentName: () => 'Ads' }).to, undefined, 'a line with no counts says none');
 assert.equal(actionsOfKind('agents').includes('agent_permission_used'), true);
});

test('a revoked standing permission names the permission, from Standing to Will ask again', () => {
 const line = describeEntry({ subject: 'agent', action: 'agent_permission_revoked', agent_id: lead, details: { agent_name: 'Ads', permission: { text: 'Meta Ads · create_campaign' } } }, { agentName: () => 'Ads' });
 assert.deepEqual([line.act, line.obj, line.from, line.to], [['logActPermissionRevoked', { text: 'Ads' }], 'Meta Ads · create_campaign', { key: 'logPermissionStanding' }, { key: 'logPermissionAsksAgain' }]);
 { const { t } = i18n(); assert.deepEqual([t('logActPermissionRevoked', 'Ads'), t('logPermissionStanding'), t('logPermissionAsksAgain')], ['revoked a permission of Ads', 'Standing', 'Will ask again']); }
 const bare = describeEntry({ subject: 'agent', action: 'agent_permission_revoked', agent_id: lead, details: { permission: { text: 7 } } }, { agentName: () => 'Ads' });
 assert.deepEqual([bare.act, bare.obj], [['logActPermissionRevoked', { text: 'Ads' }], undefined]);
});

// #146: a chat with a Card writes these rows on the Card, with no teller; each reads as its row on the Agent does.
test('a draft, a review, an answer and a Done it written on the chat\'s Card read as they do on its Agent', () => {
 const names = { agentName: () => 'Ads' };
 for (const [action, details] of [['agent_card_shown', { card: { kind: 'draft', title: 'Campaign plan' } }], ['agent_card_shown', { card: { kind: 'review', title: 'Review', fine: 2, edits: 1 } }],
  ['agent_question_answered', { question: { text: 'Choose the ad angle', answer: 'From graduate to working accountant' } }], ['agent_hand_done', { hand: { title: 'Publish the article' } }]]) {
  const onCard = describeEntry({ subject: 'card', action, agent_id: lead, details }, names);
  assert.notDeepEqual(onCard.act, ['logActCardOther'], action);
  assert.deepEqual(onCard, describeEntry({ subject: 'agent', action, agent_id: lead, details: { ...details, private: true } }, names), action);
 }
 assert.deepEqual(describeEntry({ subject: 'card', action: 'agent_card_shown', agent_id: lead, details: { card: { kind: 'question', title: 'Which angle?' } } }).act, ['logActCardOther']);
});

// #147: a job Lead handed another Agent is on the Card: the Agent it went to, and the job it went to.
test('a job Lead handed to another Agent names the Agent and the job', () => {
 const line = describeEntry({ subject: 'card', action: 'agent_handed_to', agent_id: lead, details: { agent_name: 'Lead', to_name: 'Ads', goal: 'Plan the March intake' } });
 assert.deepEqual([line.act, line.obj, line.from, line.to], [['logActHandedTo', { text: 'Ads' }], undefined, undefined, { text: 'Plan the March intake' }]);
 assert.deepEqual(i18n().t('logActHandedTo', 'Ads'), 'handed to Ads');
 // A row that only names the Agent it went to reads from that Agent's name; one naming neither is a change with no words.
 const named = describeEntry({ subject: 'card', action: 'agent_handed_to', agent_id: lead, details: {} }, { agentName: id => id === lead ? 'Ads' : undefined });
 assert.deepEqual([named.act, named.to], [['logActHandedTo', { text: 'Ads' }], undefined]);
 assert.deepEqual(describeEntry({ subject: 'card', action: 'agent_handed_to', details: { to_name: 7 } }).act, ['logActCardOther']);
});

// #150: a job handed over inside a channel is written on the Agent, so its row names the Agent it went to and the job.
test('a job handed over inside a channel names the Agent and the job', () => {
 const line = describeEntry({ subject: 'agent', action: 'agent_handed_to', agent_id: lead, details: { agent_name: 'Lead', to_name: 'Ads', goal: 'Plan the March intake' } });
 assert.deepEqual([line.act, line.obj, line.from, line.to], [['logActHandedTo', { text: 'Ads' }], undefined, undefined, { text: 'Plan the March intake' }]);
 const named = describeEntry({ subject: 'agent', action: 'agent_handed_to', agent_id: lead, details: {} }, { agentName: id => id === lead ? 'Ads' : undefined });
 assert.deepEqual([named.act, named.to], [['logActHandedTo', { text: 'Ads' }], undefined]);
 assert.deepEqual(describeEntry({ subject: 'agent', action: 'agent_handed_to', details: { to_name: 7 } }).act, ['logActAgentChanged']);
});

test('an Agent called in a note replies in the log, with its reply as the note under the line (#22)', () => {
 const reply = describeEntry({ subject: 'card', action: 'note_reply', agent_id: lead, body: 'Here is the draft.', details: { reply_to: 12 } });
 assert.deepEqual([reply.act, reply.note, reply.from, reply.to], [['logActNoteReply'], 'Here is the draft.', undefined, undefined]);
 assert.equal(i18n('en').t(reply.act[0]), 'replied in the log');
});

test('a request for an Agent says who asked whom, and the Owner\'s yes or no with its reason', () => {
 const sent = describeEntry({ subject: 'agent', action: 'agent_request_sent', agent_id: lead, details: { agent_name: 'Lead', asked_for: 'WhatsApp Leads', job: 'Follows up the leads.' } });
 assert.deepEqual([sent.act, sent.obj, sent.from, sent.to], [['logActAgentRequestSent', { text: 'Lead' }], 'WhatsApp Leads', undefined, { key: 'logAgentRequestWaiting' }]);
 const made = describeEntry({ subject: 'agent', action: 'agent_request_made', agent_id: writer, details: { agent_name: 'WhatsApp Leads', asked_by: 'Youssef' } });
 assert.deepEqual([made.act, made.obj, made.from, made.to], [['logActAgentRequestMade', { text: 'Youssef' }], 'WhatsApp Leads', { key: 'logAgentRequest' }, { key: 'logAgentShowsFor', values: ['Youssef'] }]);
 const declined = describeEntry({ subject: 'agent', action: 'agent_request_declined', agent_id: lead, details: { agent_name: 'Lead', asked_for: 'WhatsApp Leads', asked_by: 'Youssef', reason: 'Ads follows WhatsApp leads now.' } });
 assert.deepEqual([declined.act, declined.obj, declined.from, declined.to], [['logActAgentRequestDeclined', { text: 'Youssef' }], 'WhatsApp Leads', { key: 'logAgentRequest' }, { text: 'Ads follows WhatsApp leads now.' }]);
 { const { t } = i18n(); assert.deepEqual([t('logActAgentRequestSent', 'Lead'), t('logActAgentRequestMade', 'Youssef'), t('logAgentShowsFor', 'Youssef'), t('logActAgentRequestDeclined', 'Youssef'), t('logAgentRequest'), t('logAgentRequestWaiting')], ['asked Lead for an agent', 'made an agent Youssef asked for', 'Shows for Youssef', 'declined an agent request from Youssef', 'Request', 'Waiting for an Administrator’s answer']); }
});

// #167: an Owner's or a Manager's answer to a Member's request for a hidden Agent names that Member and the Agent.
test('an Agent opened for a Member, or kept hidden from them, names both', () => {
 const opened = describeEntry({ subject: 'agent', action: 'agent_opened_for', agent_id: writer, details: { agent_name: 'Reach', asked_by: 'Youssef' } });
 assert.deepEqual([opened.act, opened.obj, opened.from, opened.to], [['logActAgentOpenedFor', { text: 'Youssef' }], 'Reach', { key: 'logAgentAccessRequest' }, { key: 'logAgentShowsFor', values: ['Youssef'] }]);
 const kept = describeEntry({ subject: 'agent', action: 'agent_kept_hidden', agent_id: writer, details: { agent_name: 'Reach', asked_by: 'Youssef', private: 'managers' } });
 assert.deepEqual([kept.act, kept.obj, kept.to], [['logActAgentKeptHidden', { text: 'Youssef' }], 'Reach', { key: 'logAgentStaysHidden' }]);
 { const { t } = i18n(); assert.deepEqual([t('logActAgentOpenedFor', 'Youssef'), t('logActAgentKeptHidden', 'Youssef'), t('logAgentAccessRequest'), t('logAgentStaysHidden')], ['opened an agent for Youssef', 'kept an agent closed for Youssef', 'Request to open', 'Stays hidden']); }
});

// #1354: an Administrator or a Manager showing an Agent to a Member, or hiding it, in Settings › Members names the
// Member and the Agent.
test('an Agent shown to a Member, or hidden from them, names both', () => {
 const shown = describeEntry({ subject: 'member', action: 'agent_shown', person_id: omar, agent_id: writer, details: { person_name: 'Žofie', agent_name: 'Marketing Weekly Reporter' } });
 assert.deepEqual([shown.act, shown.obj, shown.from, shown.to], [['logActAgentShownTo', { text: 'Žofie' }], 'Marketing Weekly Reporter', undefined, undefined]);
 const hidden = describeEntry({ subject: 'member', action: 'agent_hidden', person_id: omar, agent_id: writer, details: { person_name: 'Žofie', agent_name: 'board-watch' } });
 assert.deepEqual([hidden.act, hidden.obj], [['logActAgentHiddenFrom', { text: 'Žofie' }], 'board-watch']);
 { const { t } = i18n(); assert.deepEqual([t('logActAgentShownTo', 'Mona'), t('logActAgentHiddenFrom', 'Mona')], ['showed an agent to Mona', 'hid an agent from Mona']); }
});

// #19: a proposed change names the setting and the Agent, with the value after it; the Owner's answer follows.
test('a proposed change to an Agent\'s settings, its approval and its decline name the setting and the Agent', () => {
 const proposed = describeEntry({ subject: 'agent', action: 'agent_change_proposed', agent_id: writer, details: { agent_name: 'Analyst', setting: 'model', new: 'google/gemini-2.5-pro', reason: 'Faster on big numbers.' } });
 assert.deepEqual([proposed.act, proposed.from, proposed.to], [['logActChangeProposed', { key: 'settingModel' }, { text: 'Analyst' }], { text: 'google/gemini-2.5-pro' }, { key: 'logChangeWaiting' }]);
 const approved = describeEntry({ subject: 'agent', action: 'agent_change_approved', agent_id: writer, details: { agent_name: 'Analyst', setting: 'delegation', new: true } });
 assert.deepEqual([approved.act, approved.from, approved.to], [['logActChangeApproved', { key: 'logChangeSubagents' }, { text: 'Analyst' }], { key: 'logChangeProposal' }, { key: 'logOn' }]);
 const soul = describeEntry({ subject: 'agent', action: 'agent_change_approved', agent_id: writer, details: { agent_name: 'Analyst', setting: 'instructions' } });
 assert.deepEqual([soul.act[1], soul.to], [{ key: 'logFieldInstructions' }, { key: 'logChangeApplied' }], 'the instructions themselves never reach the log');
 const declined = describeEntry({ subject: 'agent', action: 'agent_change_declined', agent_id: writer, details: { agent_name: 'Analyst', setting: 'timezone', new: 'Africa/Cairo' } });
 assert.deepEqual([declined.act, declined.to], [['logActChangeDeclined', { key: 'settingTimezone' }, { text: 'Analyst' }], { key: 'logChangeNothing' }]);
 const reasoned = describeEntry({ subject: 'agent', action: 'agent_change_declined', agent_id: writer, details: { agent_name: 'Analyst', setting: 'model', reason: 'Keep it this month.' } });
 assert.deepEqual(reasoned.to, { text: 'Keep it this month.' });
 { const { t } = i18n(); assert.deepEqual([t('logActChangeProposed', 'main model', 'Analyst'), t('logActChangeApproved', 'sub-agents', 'Analyst'), t('logActChangeDeclined', 'the instructions', 'Analyst'), t('logChangeWaiting')], ['proposed a change to main model in the settings of Analyst', 'approved a change to sub-agents in the settings of Analyst', 'declined a change to the instructions in the settings of Analyst', 'Waiting for an Administrator’s OK']); }
});

test('the filters: everyone, one person, one Agent as the doer, everything about one Agent, gtmworks itself, one Card', () => {
 const rows = [
  { id: 1, actor_kind: 'person', actor_id: omar, card_id: 5, agent_id: null },
  { id: 2, actor_kind: 'agent', actor_id: writer, card_id: 5, agent_id: null },
  { id: 3, actor_kind: 'person', actor_id: omar, card_id: null, agent_id: lead },
  { id: 4, actor_kind: 'system', actor_id: null, card_id: 6, agent_id: null },
 ];
 const ids = (who, card = null) => rows.filter(row => matchesFilters(row, parseWho(who), card)).map(row => row.id);
 assert.deepEqual(ids(undefined), [1, 2, 3, 4]);
 assert.deepEqual(ids(`p:${omar}`), [1, 3]);
 assert.deepEqual(ids(`a:${writer}`), [2]);
 // "Who" names the doer for an Agent as for a person (#3284); the rows about an Agent are a choice of their own (t:).
 assert.deepEqual(ids(`a:${lead}`), [], 'an Agent is the doer, never the rows about it');
 assert.deepEqual(ids(`t:${lead}`), [3], 'the rows about an Agent');
 assert.deepEqual(ids(`t:${writer}`), [2], 'an Agent\'s own acts are about it too');
 assert.deepEqual(ids('s'), [4]);
 assert.deepEqual(ids(undefined, 5), [1, 2]);
 assert.deepEqual(ids(`p:${omar}`, 5), [1]);
 assert.deepEqual(parseWho("p:1' or 1=1"), { kind: 'all' }, 'anything but an id is everyone');
});

test('rows are grouped by the reader’s own day, newest first', () => {
 const rows = [
  { id: 1, created_at: '2026-11-12T21:30:00Z' },
  { id: 2, created_at: '2026-11-12T23:10:00Z' },
  { id: 3, created_at: '2026-11-13T08:00:00Z' },
 ];
 assert.deepEqual(groupByDay(rows, 'UTC').map(group => [group.day, group.items.map(row => row.id)]), [['2026-11-13', [3]], ['2026-11-12', [2, 1]]]);
 // In Cairo (UTC+2) the row at 23:10 UTC already belongs to the 13th; the one at 21:30 UTC (23:30 there) does not.
 assert.deepEqual(groupByDay(rows, 'Africa/Cairo').map(group => [group.day, group.items.map(row => row.id)]), [['2026-11-13', [3, 2]], ['2026-11-12', [1]]]);
 assert.equal(dayOf('2026-11-12T23:10:00Z', 'Africa/Cairo'), '2026-11-13');
 assert.equal(daysBack('2026-11-12', '2026-11-13'), 1);
 assert.equal(daysBack('2026-11-13', '2026-11-13'), 0);
});

test('an older page starts at a cursor of time and id, and anything else is the first page', () => {
 const row = { created_at: '2026-01-01T00:00:00.123456+00:00', id: 302 };
 assert.equal(logCursor(row), '2026-01-01T00:00:00.123456+00:00~302');
 assert.deepEqual(parseBefore(logCursor(row)), { at: '2026-01-01T00:00:00.123456+00:00', id: '302' });
 // A '+' read back from an address as a space is still the same cursor.
 assert.deepEqual(parseBefore('2026-01-01T00:00:00Z~7'), { at: '2026-01-01T00:00:00Z', id: '7' });
 assert.deepEqual(parseBefore('2026-01-01T00:00:00.5 00:00~7'), { at: '2026-01-01T00:00:00.5+00:00', id: '7' });
 for (const bad of [undefined, '', '302', '2026-01-01~1', '2026-13-45T99:99:99Z~1', '2026-01-01T00:00:00Z~0', '2026-01-01T00:00:00Z~1,id.gt.0', '2026-01-01T00:00:00Z"~1']) assert.equal(parseBefore(bad), null, String(bad));
});

test('a Company rename names the old name and the new one', () => {
 const renamed = describeEntry({ subject: 'company', action: 'company_renamed', details: { old_name: 'PQ Learning', new_name: 'PQ Learning Academy' } });
 assert.deepEqual(renamed.act, ['logActCompanyRenamed']);
 assert.deepEqual([renamed.from, renamed.to], [{ text: 'PQ Learning' }, { text: 'PQ Learning Academy' }]);
 assert.equal(i18n('en').t('logActCompanyRenamed'), 'renamed the company');
});

test('an app connected or disconnected names the app and its state before and after', () => {
 const connected = describeEntry({ subject: 'company', action: 'app_connected', details: { app: 'klaviyo' } });
 assert.deepEqual(connected, { act: ['logActAppConnected'], obj: 'Klaviyo', from: { key: 'logAppOff' }, to: { key: 'logAppOn' }, note: undefined, link: { kind: 'app', key: 'klaviyo' } });
 const disconnected = describeEntry({ subject: 'company', action: 'app_disconnected', details: { app: 'notion' } });
 assert.deepEqual([disconnected.act, disconnected.obj, disconnected.from, disconnected.to], [['logActAppDisconnected'], 'Notion', { key: 'logAppOn' }, { key: 'logAppOff' }]);
 const retired = describeEntry({ subject: 'company', action: 'app_connected', details: { app: 'retired-app' } });
 assert.deepEqual([retired.obj, retired.link], ['retired-app', undefined], 'an App the catalogue no longer holds keeps its words and no link (#3370)');
 assert.deepEqual(['logActAppConnected', 'logActAppDisconnected', 'logAppOn', 'logAppOff'].map(key => i18n('en').t(key)), ['connected', 'disconnected', 'Connected', 'Not connected']);
});

test('an app connected or disconnected for one Agent names the Agent as it was called then', () => {
 assert.deepEqual(describeEntry({ subject: 'company', action: 'app_connected', details: { app: 'klaviyo', agent_name: 'Writer' } }),
  { act: ['logActAppConnectedFor', { text: 'Writer' }], obj: 'Klaviyo', from: { key: 'logAppOff' }, to: { key: 'logAppOn' }, note: undefined, link: { kind: 'app', key: 'klaviyo' } });
 const disconnected = describeEntry({ subject: 'company', action: 'app_disconnected', details: { app: 'notion', agent_name: 'Writer' } });
 assert.deepEqual([disconnected.act, disconnected.obj, disconnected.from, disconnected.to], [['logActAppDisconnectedFor', { text: 'Writer' }], 'Notion', { key: 'logAppOn' }, { key: 'logAppOff' }]);
 assert.deepEqual(describeEntry({ subject: 'company', action: 'app_connected', details: { app: 'klaviyo', agent_name: '' } }).act, ['logActAppConnected']);
 assert.deepEqual([i18n().t('logActAppConnectedFor', 'Writer'), i18n().t('logActAppDisconnectedFor', 'Writer')], ['let Writer use', 'stopped Writer using']);
});

// #1135: an App the main Agent gave an Agent for an Administrator reads as given, and a browser sign-in as waiting for it.
test('an app the main Agent gave an Agent reads as given, working or waiting for a sign-in', () => {
 const working = describeEntry({ subject: 'company', action: 'app_connected', details: { app: 'klaviyo', agent_name: 'Analyst', given: true, act: 'a'.repeat(32) } });
 assert.deepEqual([working.act, working.obj, working.from, working.to], [['logActAppGivenFor', { text: 'Analyst' }], 'Klaviyo', { key: 'logAppOff' }, { key: 'logAppOn' }]);
 const waiting = describeEntry({ subject: 'company', action: 'app_connected', details: { app: 'klaviyo', agent_name: 'Analyst', given: true, waiting: true } });
 assert.deepEqual(waiting.to, { key: 'logAppWaitsSignIn' });
 assert.deepEqual([i18n().t('logActAppGivenFor', 'Analyst'), i18n().t('logAppWaitsSignIn')], ['gave Analyst', 'Waits for a sign-in']);
});

// #5330: each act on a webhook the main Agent did for an Administrator, and the copy of a new one's secret.
test('an act on a webhook names the Agent, the webhook and what was done; a word this version does not know is left out', () => {
 const row = (did, detail) => describeEntry({ subject: 'agent', action: `agent_webhook_${did}`, details: { agent_name: 'Desk', webhook: 'payments', ...(detail ? { detail } : {}), act: 'a'.repeat(32) } });
 const made = row('made', 'full');
 assert.deepEqual([made.act, made.obj, made.to], [['logActWebhookMade', { text: 'Desk' }], 'payments', { key: 'logWebhook.full' }]);
 assert.deepEqual(row('changed', 'prompt,filters').to, { key: 'logRoutineOptionPair', values: [{ key: 'logWebhook.prompt' }, { key: 'logWebhook.filters' }] });
 assert.deepEqual(row('tested', 'something_new').to, undefined);
 const { t } = i18n();
 for (const did of ['made', 'changed', 'switched_off', 'switched_on', 'tested', 'deleted', 'secret_copied']) assert.match(t(row(did).act[0], 'Desk'), /Desk .*webhook$/, did);
 for (const part of ['full', 'read', 'prompt', 'events', 'filters', 'skills', 'routine', 'to_team_chat', 'started', 'routine_took', 'filtered', 'refused']) assert.ok(!t(row('tested', part).to.key).startsWith('logWebhook'), part);
});

// #2593: an App the main Agent gave a new Agent as it made it names the main Agent and the Agent made; the person who asked
// is the row's actor. A give asked for by name, and every row written before, reads as it did.
test('an App given as the main Agent made an Agent says the main Agent made it and gave it', () => {
 const made = describeEntry({ subject: 'company', action: 'app_connected', details: { app: 'klaviyo', agent_name: 'Analyst', given: true, made: true, main_name: 'Sam', act: 'a'.repeat(32) } });
 assert.deepEqual([made.act, made.obj, made.from, made.to], [['logActAppGivenOnMake', { text: 'Analyst' }, { text: 'Sam' }], 'Klaviyo', { key: 'logAppOff' }, { key: 'logAppOn' }]);
 assert.deepEqual(describeEntry({ subject: 'company', action: 'app_connected', details: { app: 'klaviyo', agent_name: 'Analyst', given: true, made: true } }).act,
  ['logActAppGivenOnMake', { text: 'Analyst' }, { key: 'logTheMainAgent' }]);
 assert.deepEqual(describeEntry({ subject: 'company', action: 'app_connected', details: { app: 'klaviyo', agent_name: 'Analyst', given: true } }).act, ['logActAppGivenFor', { text: 'Analyst' }]);
 assert.deepEqual([i18n().t('logActAppGivenOnMake', 'Analyst', 'Sam'), i18n().t('logTheMainAgent')], ['had Sam make Analyst, and Sam gave it', 'the main Agent']);
});

// #2609: a row written since says what the Agent's profile held before and after, read from the profile, never fixed by
// the action: a first turn-on, a switch back on, a switch-off and a removal each read as what happened.
test('an App line reads what the profile held before and after, and an old row reads as before', () => {
 const line = (action, details) => { const r = describeEntry({ subject: 'company', action, details: { app: 'odoo', agent_name: 'Lead', ...details } }); return [r.from, r.to]; };
 assert.deepEqual(line('app_connected', { was: 'absent' }), [{ key: 'logAppOff' }, { key: 'logOn' }]);
 assert.deepEqual(line('app_connected', { was: 'off' }), [{ key: 'logOff' }, { key: 'logOn' }]);
 assert.deepEqual(line('app_disconnected', { was: 'on', now: 'off' }), [{ key: 'logOn' }, { key: 'logOff' }]);
 assert.deepEqual(line('app_disconnected', { was: 'on', now: 'absent' }), [{ key: 'logOn' }, { key: 'logAppOff' }]);
 assert.deepEqual(line('app_disconnected', { was: 'off', now: 'absent' }), [{ key: 'logOff' }, { key: 'logAppOff' }]);
 assert.deepEqual(line('app_connected', { was: 'absent', keys: ['ODOO_API_KEY'] }), [{ key: 'logAppOff' }, { key: 'logOnWithKeys', values: ['ODOO_API_KEY'] }]);
 assert.deepEqual(line('app_disconnected', { was: 'on', now: 'off', keys: ['ODOO_API_KEY'] }), [{ key: 'logOn' }, { key: 'logOffKeysRemoved', values: ['ODOO_API_KEY'] }]);
 assert.deepEqual(line('app_connected', { was: 'nonsense' }), [{ key: 'logAppOff' }, { key: 'logAppOn' }]);
 assert.deepEqual(line('app_disconnected', {}), [{ key: 'logAppOn' }, { key: 'logAppOff' }]);
 assert.deepEqual([i18n().t('logOnWithKeys', 'K'), i18n().t('logOffKeysRemoved', 'K')], ['On, with the keys K', 'Off, its keys K removed']);
});

// #1021: a keyed command server's connect names its keys, by name only.
test('a command server connected with its keys names them, and nothing but a key name is read from the row', () => {
 const row = describeEntry({ subject: 'company', action: 'app_connected', details: { app: 'odoo', agent_name: 'Writer', keys: ['ODOO_API_KEY', 'GA4_TOKEN', 'not a name', 7] } });
 assert.deepEqual([row.act, row.obj, row.from, row.to], [['logActAppConnectedFor', { text: 'Writer' }], 'Odoo', { key: 'logAppOff' }, { key: 'logAppOnWithKeys', values: ['ODOO_API_KEY, GA4_TOKEN'] }]);
 assert.deepEqual(describeEntry({ subject: 'company', action: 'app_connected', details: { app: 'odoo', keys: [] } }).to, { key: 'logAppOn' });
 assert.deepEqual(i18n().t('logAppOnWithKeys', 'ODOO_API_KEY'), 'Connected, with the keys ODOO_API_KEY');
});

// #1023: a key replaced for an Agent and the keys a turn-off removed are named by key name only.
test('a replaced key and the keys a turn-off removed are named, never a value', () => {
 const replaced = describeEntry({ subject: 'company', action: 'app_keys_replaced', details: { app: 'odoo', agent_name: 'Writer', keys: ['ODOO_API_KEY', 'not a name'] } });
 assert.deepEqual([replaced.act, replaced.obj, replaced.from, replaced.to], [['logActAppKeysReplacedFor', { text: 'Writer' }], 'Odoo', undefined, { key: 'logAppKeysReplaced', values: ['ODOO_API_KEY'] }]);
 assert.deepEqual(describeEntry({ subject: 'company', action: 'app_keys_replaced', details: { app: 'odoo' } }).act, ['logActAppKeysReplaced']);
 const off = describeEntry({ subject: 'company', action: 'app_disconnected', details: { app: 'odoo', agent_name: 'Writer', keys: ['ODOO_API_KEY', 'ODOO_URL'] } });
 assert.deepEqual([off.act, off.from, off.to], [['logActAppDisconnectedFor', { text: 'Writer' }], { key: 'logAppOn' }, { key: 'logAppOffKeysRemoved', values: ['ODOO_API_KEY, ODOO_URL'] }]);
 assert.deepEqual([i18n().t('logActAppKeysReplacedFor', 'Writer'), i18n().t('logAppKeysReplaced', 'ODOO_API_KEY'), i18n().t('logAppOffKeysRemoved', 'ODOO_API_KEY')], ['gave Writer new key values for', 'New values for ODOO_API_KEY', 'Not connected, its keys ODOO_API_KEY removed']);
});

test('a subscription connected or disconnected names ChatGPT or Claude and its state before and after', () => {
 assert.deepEqual(describeEntry({ subject: 'company', action: 'subscription_connected', details: { provider: 'openai-codex' } }),
  { act: ['logActAppConnected'], obj: 'ChatGPT', from: { key: 'logAppOff' }, to: { key: 'logAppOn' }, note: undefined });
 const disconnected = describeEntry({ subject: 'company', action: 'subscription_disconnected', details: { provider: 'anthropic' } });
 assert.deepEqual([disconnected.act, disconnected.obj, disconnected.from, disconnected.to], [['logActAppDisconnected'], 'Claude', { key: 'logAppOn' }, { key: 'logAppOff' }]);
 assert.equal(describeEntry({ subject: 'company', action: 'subscription_connected', details: { provider: 'constructor' } }).obj, 'constructor');
});

// #621: the Engine went on with a request on the next account of one kind; the row names the kind and both accounts.
test('a request moved to the next account names its kind and the two accounts, before and after', () => {
 assert.deepEqual(describeEntry({ subject: 'company', action: 'provider_switched', details: { provider: 'openai-codex', from_name: 'ChatGPT · Said', to_name: 'ChatGPT 2' } }),
  { act: ['logActProviderSwitched'], obj: 'ChatGPT', from: { text: 'ChatGPT · Said' }, to: { text: 'ChatGPT 2' }, note: undefined });
 assert.equal(describeEntry({ subject: 'company', action: 'provider_switched', details: { provider: 'anthropic' } }).obj, 'Claude');
});

// #644: the Engine moved a request to the Company's Fallback model; the row names the model it was to run on and the
// one that answered, by the Engine's model ids.
test('a request moved to the Fallback model names the model it was to run on and the one that answered', () => {
 assert.deepEqual(describeEntry({ subject: 'company', action: 'fallback_model_used', details: { from_provider: 'openai-codex', from_model: 'gpt-5.5', to_provider: 'anthropic', to_model: 'claude-sonnet-4-6' } }),
  { act: ['logActFallbackModelUsed'], obj: undefined, from: { text: 'gpt-5.5' }, to: { text: 'claude-sonnet-4-6' }, note: undefined });
 assert.deepEqual(describeEntry({ subject: 'company', action: 'fallback_model_used', details: {} }).act, ['logActFallbackModelUsed']);
});

test('a day with no zone given follows the runtime zone, also after it changes', async () => {
 const before = process.env.TZ;
 try {
  process.env.TZ = 'UTC';
  assert.equal(dayOf('2026-11-12T23:30:00Z'), '2026-11-12');
  await null; // a device's zone never changes in the middle of one draw
  process.env.TZ = 'Africa/Cairo';
  assert.equal(dayOf('2026-11-12T23:30:00Z'), '2026-11-13');
 } finally { if (before === undefined) delete process.env.TZ; else process.env.TZ = before; }
});

test('the runtime zone is asked once for all that is drawn in one go, and again for the next', async () => {
 const draw = () => ['2026-11-12T10:00:00Z', '2026-11-13T10:00:00Z', '2026-11-14T10:00:00Z'].map(at => dayOf(at));
 draw(); // the day's formatter is built and kept
 await null;
 const Real = Intl.DateTimeFormat;
 let asked = 0;
 Intl.DateTimeFormat = class extends Real { constructor(...given) { super(...given); asked += 1; } };
 try {
  draw();
  assert.equal(asked, 1);
  await null;
  draw();
  assert.equal(asked, 2);
 } finally { Intl.DateTimeFormat = Real; }
});

test('an edit of the Company knowledge names the part by its title, and says when it was cleared', () => {
 const edited = describeEntry({ subject: 'company', action: 'company_knowledge_changed', details: { part: 'banned', cleared: false } });
 const cleared = describeEntry({ subject: 'company', action: 'company_knowledge_changed', details: { part: 'voice', cleared: true } });
 assert.deepEqual([edited.act, cleared.act], [['logActCompanyKnowledge', { key: 'knowBanned' }], ['logActCompanyKnowledgeCleared', { key: 'knowVoice' }]]);
 assert.notEqual(i18n('en').t(edited.act[0], 'x'), i18n('en').t(cleared.act[0], 'x'), 'an edit and a clearing read differently');
 const { t } = i18n();
 assert.ok(t(edited.act[0], t('knowBanned')).includes(t('knowBanned')));
 assert.ok(t(cleared.act[0], t('knowVoice')).includes(t('knowVoice')));
});

test('a Business line made names the line and the slug its Cards carry (#1157)', () => {
 const made = describeEntry({ subject: 'company', action: 'business_line_made', details: { slug: 'pq-learning', name: 'PQ Learning' } });
 assert.deepEqual([made.act, made.obj, made.to], [['logActBusinessLineMade'], 'PQ Learning', { text: 'pq-learning' }]);
 assert.notEqual(i18n().t('logActBusinessLineMade'), 'logActBusinessLineMade');
});

test('a Business line edited names the line, and its old and new names when it was renamed (#1159)', () => {
 const renamed = describeEntry({ subject: 'company', action: 'business_line_edited', details: { slug: 'pq-learning', old_name: 'PQ Learning', name: 'PQ Platform' } });
 assert.deepEqual([renamed.act, renamed.obj, renamed.from, renamed.to], [['logActBusinessLineEdited'], 'PQ Platform', { text: 'PQ Learning' }, { text: 'PQ Platform' }]);
 const described = describeEntry({ subject: 'company', action: 'business_line_edited', details: { slug: 'pq-learning', old_name: 'PQ Platform', name: 'PQ Platform' } });
 assert.deepEqual([described.act, described.obj, described.from, described.to], [['logActBusinessLineEdited'], 'PQ Platform', undefined, undefined]);
 assert.notEqual(i18n().t('logActBusinessLineEdited'), 'logActBusinessLineEdited');
});

test('a Business line removed names the line as it was and the slug its archived Cards keep (#1160)', () => {
 const removed = describeEntry({ subject: 'company', action: 'business_line_removed', details: { slug: 'pq-learning', name: 'PQ Learning' } });
 assert.deepEqual([removed.act, removed.obj, removed.from, removed.to], [['logActBusinessLineRemoved'], 'PQ Learning', undefined, { text: 'pq-learning' }]);
 assert.notEqual(i18n().t('logActBusinessLineRemoved'), 'logActBusinessLineRemoved');
});

test('a board made, renamed, deleted, exported or imported names the board, and a rename shows both its names (#2162)', () => {
 const cases={board_made:'logActBoardMade',board_renamed:'logActBoardRenamed',board_deleted:'logActBoardDeleted',board_archived:'logActBoardArchived',board_edited:'logActBoardEdited',board_exported:'logActBoardExported',board_imported:'logActBoardImported'};
 for(const [action,key] of Object.entries(cases)) {
  const entry=describeEntry({ subject: 'company', action, details: { slug: 'launch', name: 'Launch', ...action==='board_renamed'?{old_name:'Launch one'}:{} } });
  assert.deepEqual(entry.act,[key],action);
  assert.equal(entry.obj,'Launch',action);
  assert.notEqual(i18n().t(key),key,action);
 }
 const renamed=describeEntry({ subject: 'company', action: 'board_renamed', details: { slug: 'launch', old_name: 'Launch one', name: 'Launch' } });
 assert.deepEqual([renamed.from,renamed.to],[{text:'Launch one'},{text:'Launch'}]);
});

test('a hub Skill installed, updated or removed names the Skill, and the Agent it was for or every Agent (#1259)', () => {
 const forOne = describeEntry({ subject: 'company', action: 'skill_hub_installed', details: { skill: 'one-three-one-rule', for: 'agent', agent_name: 'Writer' } });
 assert.deepEqual([forOne.act, forOne.obj], [['logActSkillHubInstalledFor', { text: 'Writer' }], 'one-three-one-rule']);
 const forAll = describeEntry({ subject: 'company', action: 'skill_hub_updated', details: { skill: 'one-three-one-rule', for: 'company' } });
 assert.deepEqual([forAll.act, forAll.obj], [['logActSkillHubUpdatedEvery'], 'one-three-one-rule']);
 const removed = describeEntry({ subject: 'company', action: 'skill_hub_removed', details: { skill: 'one-three-one-rule', for: 'agent', agent_name: 'Writer' } });
 assert.deepEqual(removed.act, ['logActSkillHubRemovedFor', { text: 'Writer' }]);
 for (const act of ['Installed', 'Updated', 'Removed']) for (const who of ['For', 'Every'])
  assert.notEqual(i18n().t(`logActSkillHub${act}${who}`), `logActSkillHub${act}${who}`);
});

test('with no row shown the log says nothing matches while the Company has rows, and that it is empty when it has none', () => {
  assert.equal(logEmptyNote({ companyRows: 12 }), 'noMatch');
  assert.equal(logEmptyNote({ companyRows: 1 }), 'noMatch');
  assert.equal(logEmptyNote({ companyRows: 0 }), 'empty');
  assert.equal(logEmptyNote({ companyRows: null }), 'empty');
});

// #2066: a learned or improved Skill's row knows which Skill of which Agent it names, so a reader may open that Skill's
// page; a removed Skill has no page left, a memory save names none, and a row with no Agent names no page either.
test('a learned or improved Skill is marked as that Agent\'s Skill, and a removed one is not (#2066)', () => {
 const row = (action, details = {}) => describeEntry({ subject: 'agent', action, agent_id: lead, details: { agent_name: 'Lead', ...details } });
 assert.deepEqual(row('agent_skill_learned', { skill: 'faq-tuesday' }).skill, { agent: lead, name: 'faq-tuesday' });
 assert.deepEqual(row('agent_skill_improved', { skill: 'weekly-recap' }).skill, { agent: lead, name: 'weekly-recap' });
 assert.equal(row('agent_skill_removed', { skill: 'old-hashtags' }).skill, undefined);
 assert.equal(row('agent_memory_saved', { store: 'memory' }).skill, undefined);
 assert.equal(row('agent_added').skill, undefined);
 assert.equal(describeEntry({ subject: 'agent', action: 'agent_skill_learned', details: { skill: 'faq-tuesday' } }).skill, undefined);
});

// #370, #3736: a memory, skill or curator change whose Engine answer never confirmed it is logged by the worker's pass, and its row reads
// as asked for, not done, and says it is not confirmed; a confirmed one reads as done.
test('a memory or skill change nobody confirmed reads as asked for and not confirmed, and a confirmed one as done', () => {
 const acts = { memory_reset: 'logActMemoryReset', memory_edit: 'logActMemoryEdit', memory_forget: 'logActMemoryForget', skill_written: 'logActSkillWritten', skill_enabled: 'logActSkillEnabled', skill_disabled: 'logActSkillDisabled', curator_paused: 'logActCuratorPaused', curator_resumed: 'logActCuratorResumed', curator_run: 'logActCuratorRun' };
 for (const [action, act] of Object.entries(acts)) {
  const row = describeEntry({ subject: 'agent', action, agent_id: lead, details: { agent_name: 'Ads', skill: action.startsWith('skill_') ? 'weekly-recap' : undefined, unconfirmed: true } });
  assert.deepEqual([row.act, row.to], [[`${act}Asked`, { text: 'Ads' }], { key: 'logUnconfirmed' }]);
  assert.deepEqual(describeEntry({ subject: 'agent', action, agent_id: lead, details: { agent_name: 'Ads' } }).act, [act, { text: 'Ads' }]);
 }
 assert.deepEqual([i18n().t('logActMemoryEditAsked', 'Ads'), i18n().t('logUnconfirmed')], ['asked to edit a note in the memory of Ads', 'Not confirmed']);
 assert.deepEqual([i18n().t('logActCuratorPaused', 'Ads'), i18n().t('logActCuratorRunAsked', 'Ads')], ['paused Tidying Skills for Ads', 'asked to run Tidying Skills for Ads']);
});

test('a change of an Agent\'s look says which part changed, from what to what, and a reset says it is automatic again (#698)', () => {
 const words = entry => { const { t } = i18n(); const say = value => value && ('key' in value ? t(value.key) : value.text); const [key, ...args] = entry.act; return [t(key, ...args.map(say)), say(entry.from), say(entry.to)]; };
 const colour = describeEntry({ subject: 'agent', action: 'agent_look_changed', agent_id: lead, details: { agent_name: 'Reach', part: 'colour', from: 'violet', to: 'rose', automatic: false } });
 assert.deepEqual(words(colour), ['changed the colour of Reach', 'Violet', 'Rose']);
 const shape = describeEntry({ subject: 'agent', action: 'agent_look_changed', agent_id: lead, details: { agent_name: 'Reach', part: 'shape', from: 'circle', to: 'blob', automatic: false } });
 assert.deepEqual(words(shape), ['changed the shape of Reach', 'Circle', 'Soft blob']);
 const back = describeEntry({ subject: 'agent', action: 'agent_look_changed', agent_id: lead, details: { agent_name: 'Reach', part: 'temperament', from: 'dreamy', to: 'energetic', automatic: true } });
 assert.deepEqual(words(back), ['set the temperament of Reach back to automatic', 'Dreamy', 'Energetic']);
 // A value this version has no words for reads as it was kept, never guessed; a part it does not know reads as a change to the Agent.
 const unknown = describeEntry({ subject: 'agent', action: 'agent_look_changed', agent_id: lead, details: { agent_name: 'Reach', part: 'colour', from: 'violet', to: 'amber' } });
 assert.deepEqual(unknown.to, { text: 'amber' });
 const part = describeEntry({ subject: 'agent', action: 'agent_look_changed', agent_id: lead, details: { agent_name: 'Reach', part: 'size' } });
 assert.deepEqual([part.act, part.obj], [['logActAgentChanged'], 'Reach']);
});

// #873 (spec #866): the Owner's Engine dashboard writes who opened it, each change made there with its page and kind, and
// each refused action. A line reads by its words alone: no key, value or body, and every word.
test('a visit to the Engine dashboard, a change made there and a refused action each read', () => {
 const say = line => { const { t } = i18n(); const [key, ...args] = line.act; return t(key, ...args.map(arg => 'text' in arg ? arg.text : t(arg.key))); };
 const opened = describeEntry({ subject: 'company', action: 'engine_dashboard_opened', details: {} });
 assert.deepEqual(opened.act, ['logActDashboardOpened']);
 assert.equal(say(opened), 'opened the Engine dashboard');
 const saved = describeEntry({ subject: 'company', action: 'engine_dashboard_changed', details: { page: 'keys', change: 'keySaved' } });
 // The page is a name: English keeps its capital inside the sentence.
 assert.deepEqual(saved.act, ['logActDashboardChanged', { key: 'logDashboardChangeKeySaved' }, { key: 'logDashboardPageKeys', proper: true }]);
 assert.equal(say(saved), 'saved a key on the Engine dashboard’s Keys page');
 const installed = describeEntry({ subject: 'company', action: 'engine_dashboard_changed', details: { page: 'plugins', change: 'pluginInstalled' } });
 assert.equal(say(installed), 'installed a plugin on the Engine dashboard’s Plugins page');
 const connected = describeEntry({ subject: 'company', action: 'engine_dashboard_changed', details: { page: 'channels', change: 'platformConnected' } });
 assert.equal(say(connected), 'connected a messaging platform on the Engine dashboard’s Channels page');
 const setting = describeEntry({ subject: 'company', action: 'engine_dashboard_changed', details: { page: 'config', change: 'settingSaved' } });
 assert.equal(say(setting), 'saved a setting on the Engine dashboard’s Config page');
 // A change on a route no page is known for names no page; a page or kind this version has no words for reads plainly.
 const elsewhere = describeEntry({ subject: 'company', action: 'engine_dashboard_changed', details: { page: null, change: 'changed' } });
 assert.equal(say(elsewhere), 'made a change on the Engine dashboard');
 const unknown = describeEntry({ subject: 'company', action: 'engine_dashboard_changed', details: { page: 'later', change: 'later' } });
 assert.deepEqual(unknown.act, ['logActDashboardChangedSomewhere', { key: 'logDashboardChangeChanged' }]);
 for (const [kind, en] of [['engineKey', 'show a key'], ['hermesUpdate', 'update the Engine'],
  ['backupImport', 'import a backup'], ['agentProfile', 'make, rename or delete an Agent']]) {
  const refused = describeEntry({ subject: 'company', action: 'engine_dashboard_refused', details: { refused: kind } });
  // Its words name the Engine or an Agent: English keeps their capitals inside the sentence.
  assert.equal(refused.act[1].proper, true, kind);
  assert.equal(say(refused), `tried to ${en} on the Engine dashboard and was refused`, kind);
 }
 assert.deepEqual(describeEntry({ subject: 'company', action: 'engine_dashboard_refused', details: { refused: 'later' } }).act, ['logActOther']);
 // From the review of #889: a refused action names its page when the line has one, and a change the Engine did not take
 // reads as a change that was not taken.
 const refusedOn = describeEntry({ subject: 'company', action: 'engine_dashboard_refused', details: { page: 'profiles', refused: 'agentProfile' } });
 assert.equal(say(refusedOn), 'tried to make, rename or delete an Agent on the Engine dashboard’s Profiles page and was refused');
 const notTaken = describeEntry({ subject: 'company', action: 'engine_dashboard_rejected', details: { page: 'webhooks', change: 'added' } });
 assert.equal(say(notTaken), 'tried to add something new on the Engine dashboard’s Webhooks page, and it was not taken');
 const notTakenElsewhere = describeEntry({ subject: 'company', action: 'engine_dashboard_rejected', details: { change: 'changed' } });
 assert.equal(say(notTakenElsewhere), 'tried to make a change on the Engine dashboard, and it was not taken');
 // Whatever else a row's details held, the line names none of it.
 const leaky = describeEntry({ subject: 'company', action: 'engine_dashboard_changed', details: { page: 'keys', change: 'keySaved', value: 'sk-secret', body: '{"value":"sk-secret"}' } });
 assert.ok(!JSON.stringify(leaky).includes('sk-secret'));
});

// Spec #1050 (#1165): the word Project leaves the product. An old row from the old board's
// projects changed where a Card's work went: it says so in plain words, and never calls that name a Business line.
test('an old row that changed a Card\'s project says where its work went, never the word Project', () => {
 const row = describeEntry({ subject: 'card', action: 'card_changed', details: { field: 'project_id', old_name: 'Spring', new_name: null } });
 assert.deepEqual([row.act, row.from, row.to], [['logActChanged', { key: 'logCardPlace' }], { text: 'Spring' }, { key: 'logNone' }]);
 assert.deepEqual(i18n().t('logActChanged', i18n().t('logCardPlace')), 'changed where the task’s work goes');
});

// #1258: a Routine's text, its own model or its own Skills changed: the Agent is named in the act, the Routine is the
// object, and what it changed to follows: the parts of its text, the model, the Skills, or the Agent's own put back.
test('a Routine\'s text, model and Skills changed read with the Routine and what it changed to', () => {
 const lead = '6a000000-0000-0000-0000-000000001258';
 const entry = (action, value) => describeEntry({ subject: 'agent', action, agent_id: lead, details: { agent_name: 'Ads', routine: 'Weekly ads', ...(value === undefined ? {} : { new: value }), change: '7a000000-0000-0000-0000-000000001258' } });
 const read = row => [row.act, row.obj, row.to];
 assert.deepEqual(read(entry('routine_text_changed', 'name text')), [['logActRoutineTextChanged', { text: 'Ads' }], 'Weekly ads', { key: 'logRoutineChangedNameText' }]);
 assert.deepEqual(read(entry('routine_text_changed', 'text')).at(2), { key: 'logRoutineChangedText' });
 assert.deepEqual(read(entry('routine_model_changed', 'anthropic/claude-haiku')), [['logActRoutineModelChanged', { text: 'Ads' }], 'Weekly ads', { text: 'anthropic/claude-haiku' }]);
 assert.deepEqual(read(entry('routine_model_changed')).at(2), { key: 'logRoutineAgentModel' });
 assert.deepEqual(read(entry('routine_skills_changed', 'meta-ads, weekly-report')), [['logActRoutineSkillsChanged', { text: 'Ads' }], 'Weekly ads', { text: 'meta-ads, weekly-report' }]);
 assert.deepEqual(read(entry('routine_skills_changed')).at(2), { key: 'logRoutineAgentSkills' });
 assert.deepEqual([i18n().t('logActRoutineModelChanged', 'Ads'), i18n().t('logRoutineAgentSkills')], ['changed the model of a routine of Ads', 'the agent’s own skills']);
});

// #3707, the Routines slice: how a Routine runs changed reads with the parts it changed, never their values; a Routine made
// from a blueprint reads as an add from one, and opens the Routine it made.
test('a Routine\'s run options changed name the parts in words, and a Routine from a blueprint reads as one', () => {
 const lead = '6a000000-0000-0000-0000-000000003707';
 const entry = (action, details) => describeEntry({ subject: 'agent', action, agent_id: lead, details: { agent_name: 'Ads', routine: 'Weekly ads', change: '7a000000-0000-0000-0000-000000003707', routine_id: 'abc123def456', ...details } });
 const options = entry('routine_options_changed', { new: 'repeat effort after' });
 assert.deepEqual([options.act, options.obj], [['logActRoutineOptionsChanged', { text: 'Ads' }], 'Weekly ads']);
 assert.deepEqual(options.to, { key: 'logRoutineOptionPair', values: [{ key: 'logRoutineOption.repeat' }, { key: 'logRoutineOptionPair', values: [{ key: 'logRoutineOption.effort' }, { key: 'logRoutineOption.after' }] }] });
 const { t } = i18n('en');
 const said = value => 'text' in value ? value.text : t(value.key, ...(value.values || []).map(said));
 assert.equal(said(options.to), 'how many times, how hard it thinks, the routines it follows');
 assert.deepEqual(entry('routine_options_changed', { new: 'watch' }).to, { key: 'logRoutineOption.watch' });
 assert.equal(entry('routine_options_changed', { new: 'colour' }).to, undefined, 'a word that names no part says nothing');
 assert.deepEqual(options.link, { kind: 'routine', agent: lead, id: 'abc123def456' });
 const blueprint = entry('routine_blueprint_used', { routine: 'Morning briefing' });
 assert.deepEqual([blueprint.act, blueprint.obj, blueprint.link], [['logActRoutineBlueprintUsed', { text: 'Ads' }], 'Morning briefing', { kind: 'routine', agent: lead, id: 'abc123def456' }]);
 assert.equal(t('logActRoutineBlueprintUsed', 'Ads'), 'added a routine for Ads from a blueprint');
 // #5424: what a Routine starts after, set or removed by the main Agent for an Administrator.
 const after = ['set', 'removed'].map(did => entry(`routine_after_${did}`, {}));
 assert.deepEqual(after.map(one => [t(one.act[0], 'Ads'), one.obj, one.link]), ['set', 'removed'].map(did => [`${did} what a routine of Ads starts after`, 'Weekly ads', { kind: 'routine', agent: lead, id: 'abc123def456' }]));
});

test('GPT-Live turned on or off for the Company names the engine and which way it went (#1496)', () => {
 assert.deepEqual(describeEntry({ subject: 'company', action: 'live_voice_on', details: {} }), { act: ['logActLiveVoiceOn'], obj: 'GPT-Live', from: undefined, to: undefined, note: undefined });
 assert.deepEqual(describeEntry({ subject: 'company', action: 'live_voice_off', details: {} }), { act: ['logActLiveVoiceOff'], obj: 'GPT-Live', from: undefined, to: undefined, note: undefined });
 assert.deepEqual(['logActLiveVoiceOn', 'logActLiveVoiceOff'].map(key => i18n('en').t(key)), ['turned on live voice conversations with', 'turned off live voice conversations with']);
});

// #1547: a Routine the main Agent sent to the team chat for an Administrator is logged as the plugin's two acts, written
// by record_main_agent_routine and record_main_agent_routine_team_chat; the second reads exactly as the row Settings'
// "Send the result to the team chat" writes when turned on (log_routine_change).
test('the main Agent\'s Routine sent to the team chat reads the same line as Settings\' switch turned on', () => {
 const agent = '6a000000-0000-0000-0000-000000001547';
 // As log_agent_event writes Settings' row: the Agent's name, the Routine and the change's key (a null schedule stripped).
 const bySettings = describeEntry({ subject: 'agent', action: 'routine_team_chat_on', agent_id: agent, source: 'hermes_agent_audit', details: { agent_name: 'Reels Ideas', routine: 'Reels ideas', change: '7a000000-0000-0000-0000-000000001547' } });
 const byMainAgent = describeEntry({ subject: 'agent', action: 'routine_team_chat_on', agent_id: agent, source: 'hermes_agent_audit', details: { agent_name: 'Reels Ideas', routine: 'Reels ideas', act: '0123456789abcdef0123456789a11547' } });
 assert.deepEqual(byMainAgent, bySettings);
 assert.deepEqual([byMainAgent.act, byMainAgent.obj], [['logActRoutineTeamChatOn', { text: 'Reels Ideas' }], 'Reels ideas']);
 // A setting, not a send (#3384): turning the switch on says the Routine was set to send its results, and never that
 // results went anywhere.
 const on = i18n('en').t('logActRoutineTeamChatOn', 'Reels Ideas');
 assert.equal(on, 'turned on Team chat results for a routine of Reels Ideas');
 assert.doesNotMatch(on, /sent the results/);
 assert.equal(i18n('en').t('logActRoutineTeamChatOff', 'Reels Ideas'), 'turned off Team chat results for a routine of Reels Ideas');
 const made = describeEntry({ subject: 'agent', action: 'routine_created', agent_id: agent, source: 'hermes_agent_audit', details: { agent_name: 'Reels Ideas', routine: 'Reels ideas', schedule: '0 10 * * 2', act: '0123456789abcdef0123456789a01547' } });
 assert.deepEqual([made.act, made.obj], [['logActRoutineCreated', { text: 'Reels Ideas' }], 'Reels ideas']);
 // A title the row left out because it matches what public.secret_like refuses: the Agent is named and no Routine (#2020).
 const withheld = describeEntry({ subject: 'agent', action: 'routine_paused', agent_id: agent, source: 'hermes_agent_audit', details: { agent_name: 'Reels Ideas', withheld: true, change: '7a000000-0000-0000-0000-000000002020' } });
 assert.deepEqual([withheld.act, withheld.obj], [['logActRoutinePaused', { text: 'Reels Ideas' }], undefined]);
 assert.deepEqual(i18n().t('logActRoutineTeamChatOn', 'Reels Ideas'), 'turned on Team chat results for a routine of Reels Ideas');
});

test('a Task taken back, handed over or a Run ended from the Task window says so (#2159)', () => {
 const task = { subject: 'company', agent_id: lead, details: { title: 'December ads', task: 'abc', change: '7a000000-0000-0000-0000-000000002159' } };
 const reclaimed = describeEntry({ ...task, action: 'task_reclaimed' });
 assert.deepEqual([reclaimed.act, reclaimed.obj], [['logActTaskReclaimed'], 'December ads']);
 const given = describeEntry({ ...task, action: 'task_reassigned', details: { ...task.details, agent_name: 'SEO' } });
 assert.deepEqual(given.act, ['logActTaskReassigned', { text: 'SEO' }]);
 const unassigned = describeEntry({ ...task, action: 'task_reassigned' });
 assert.deepEqual(unassigned.act, ['logActTaskUnassigned']);
 const ended = describeEntry({ ...task, action: 'run_terminated' });
 assert.deepEqual([ended.act, ended.obj], [['logActRunTerminated'], 'December ads']);
 assert.deepEqual([i18n().t('logActTaskReclaimed'), i18n().t('logActTaskReassigned', 'SEO'), i18n().t('logActRunTerminated')], ['took the task back from its Agent', 'gave the task to SEO', 'ended a running run of the task']);
});

// #3339: a Task archived or restored from the board says so under the person, with the Task's title as it was; a
// row with no title still reads, without an object.
test('a Task archived or restored from the board says so with its title (#3339)', () => {
 const archived = describeEntry({ subject: 'company', action: 'task_archived', details: { task: 't_1a2b3c4d', title: 'December ads' } });
 assert.deepEqual([archived.act, archived.obj], [['logActArchived'], 'December ads']);
 const restored = describeEntry({ subject: 'company', action: 'task_restored', details: { task: 't_1a2b3c4d', title: 'December ads' } });
 assert.deepEqual([restored.act, restored.obj], [['logActRestored'], 'December ads']);
 assert.deepEqual(describeEntry({ subject: 'company', action: 'task_archived', details: { task: 't_1a2b3c4d' } }).act, ['logActArchived']);
 assert.deepEqual([i18n().t('logActArchived'), i18n().t('logActRestored')], ['archived the task', 'restored the task']);
});

// #2161: a Task deleted for good names the person and the Task's title as it was.
test('a Task deleted for good says so with its title as it was (#2161)', () => {
 const row = describeEntry({ subject: 'company', action: 'task_deleted', details: { task: 'abc', board: 'default', title: 'December ads', change: '7a000000-0000-0000-0000-000000002161' } });
 assert.deepEqual([row.act, row.obj], [['logActTaskDeleted'], 'December ads']);
 // A row with no title still reads, without an object.
 assert.deepEqual(describeEntry({ subject: 'company', action: 'task_deleted', details: { task: 'abc' } }).act, ['logActTaskDeleted']);
 assert.deepEqual(i18n().t('logActTaskDeleted'), 'deleted the task for good');
});

// #5283: a line about a Task names the Task and its board, so it opens it. A row from before the log kept the board, one
// whose board is no slug the Engine reads, and a deleted Task carry no link.
test('a line about a Task carries its address on its own board (#5283)', () => {
 const acts = { task_archived: 'task', task_restored: 'task', task_reclaimed: 'task', task_reassigned: 'task', run_terminated: 'task', kanban_card_made: 'task_id' };
 for (const [action, id] of Object.entries(acts)) {
  const line = details => describeEntry({ subject: 'company', action, details: { [id]: 't_1a2b3c4d', title: 'December ads', ...details } });
  const { link, obj } = line({ board: 'launch' });
  assert.deepEqual([link, obj], [{ kind: 'task', id: 't_1a2b3c4d', board: 'launch' }, 'December ads'], action);
  assert.equal(activityLogHref('pq', 'viewer', link), '/c/pq/work/kanban?card=t_1a2b3c4d&board=launch');
  assert.equal(line({}).link, undefined, `${action} with no board`);
  assert.equal(line({ board: '../etc' }).link, undefined, `${action} on no board the Engine reads`);
 }
 assert.equal(describeEntry({ subject: 'company', action: 'task_deleted', details: { task: 't_1a2b3c4d', board: 'launch', title: 'December ads' } }).link, undefined);
});

// #2157: a Task made from the board names its maker, its title and the Engine's column it landed in.
test('a Task made from the board reads as created, with its title and column', () => {
 const row = describeEntry({ subject: 'company', action: 'kanban_card_made', details: { task_id: 't_1a2b3c4d', title: 'December ad copy', column: 'triage' } });
 assert.deepEqual([row.act, row.obj, row.to], [['logActCardCreated'], 'December ad copy', { key: 'boardColTriage' }]);
 assert.deepEqual(i18n().t('logActCardCreated'), 'created the task');
 // A row something left a column out of reads without the change, never as an empty line.
 assert.deepEqual(describeEntry({ subject: 'company', action: 'kanban_card_made', details: { title: 'A task' } }), { act: ['logActCardCreated'], obj: 'A task', from: undefined, to: undefined, note: undefined });
});

test('an Agent\'s name a row left out because it matches the secret check reads as Withheld (#2297)', () => {
 const names = { agentName: () => 'Desk password: hunter2hunter2', withheld: 'Withheld' };
 // The Agent's name now is stored and exempt, but it is never read back into a row that marks its name withheld.
 const setting = describeEntry({ subject: 'agent', action: 'agent_setting_changed', agent_id: lead, details: { field: 'about', withheld_agent_name: true } }, names);
 assert.deepEqual(setting.act, ['logActSettingChanged', { key: 'logFieldAbout' }, { text: 'Withheld' }]);
 // A rename's name before it, left out of the row, reads as Withheld beside the new name.
 const renamed = describeEntry({ subject: 'agent', action: 'agent_setting_changed', agent_id: lead, details: { agent_name: 'Docs Desk', field: 'name', withheld_old: true, new: 'Docs Desk' } }, names);
 assert.deepEqual([renamed.from, renamed.to], [{ key: 'logWithheld' }, { text: 'Docs Desk' }]);
 // A row that names its Agent by its name only for some acts reads as that act with the word, never as unnamed.
 const app = describeEntry({ subject: 'company', action: 'app_connected', agent_id: lead, details: { withheld_agent_name: true } }, names);
 assert.deepEqual(app.act, ['logActAppConnectedFor', { text: 'Withheld' }]);
 const hub = describeEntry({ subject: 'company', action: 'skill_hub_installed', details: { skill: 'seo', withheld_agent_name: true } }, names);
 assert.deepEqual(hub.act, ['logActSkillHubInstalledFor', { text: 'Withheld' }]);
 const keys = describeEntry({ subject: 'company', action: 'app_keys_replaced', details: { app: 'klaviyo', withheld_agent_name: true } }, names);
 assert.deepEqual(keys.act, ['logActAppKeysReplacedFor', { text: 'Withheld' }]);
 // A row that does not mark it is named as before.
 const plain = describeEntry({ subject: 'agent', action: 'agent_setting_changed', agent_id: lead, details: { agent_name: 'Ads', field: 'about' } }, names);
 assert.deepEqual(plain.act, ['logActSettingChanged', { key: 'logFieldAbout' }, { text: 'Ads' }]);
 // The line as a person reads it (the page passes its word for a withheld name).
 const { t } = i18n();
 const row = describeEntry({ subject: 'agent', action: 'agent_setting_changed', agent_id: lead, details: { field: 'about', withheld_agent_name: true } }, { ...names, withheld: t('logWithheld') });
 assert.equal(t(row.act[0], t(row.act[1].key), row.act[2].text), 'changed the description in the settings of Withheld');
 assert.deepEqual(i18n().t('logWithheld'), 'Withheld');
});

// #2983 (vault decision 0192): a Skill renamed off a name gtmworks reserves for a shared Skill reads as gtmworks renaming the
// Agent's (or the Company's shared) Skill so every Agent reads the shared one, with its name before and after.
test('a Skill renamed off a reserved name says whose it was, why, and its two names', () => {
 const row = (subject, details) => ({ subject, action: 'reserved_skill_renamed', actor_kind: 'system', actor_id: null, agent_id: subject === 'agent' ? 'a-1' : null, details });
 const agentRow = describeEntry(row('agent', { skill: 'task-drafts', renamed_to: 'task-drafts-own', agent_name: 'Faye', private: 'owners' }));
 assert.deepEqual([agentRow.act, agentRow.from, agentRow.to], [['logActReservedSkillRenamed', { text: 'Faye' }], { text: 'task-drafts' }, { text: 'task-drafts-own' }]);
 const spaceRow = describeEntry(row('company', { skill: 'task-drafts', renamed_to: 'task-drafts-own', private: 'owners' }));
 assert.deepEqual([spaceRow.act, spaceRow.from, spaceRow.to], [['logActReservedSharedSkillRenamed'], { text: 'task-drafts' }, { text: 'task-drafts-own' }]);
 for (const words of ['logActReservedSkillRenamed', 'logActReservedSharedSkillRenamed']) assert.ok(i18n().t(words, 'Faye').trim() && i18n().t(words, 'Faye') !== words, `${words}`);
 assert.match(i18n('en').t('logActReservedSkillRenamed', 'Faye'), /^renamed a skill of Faye, since a shared skill has its name:$/);
});

// #5331: a webhook's secret, or its address, put into a Vercel project by the main Agent for an Administrator.
test('a webhook\'s secret put into Vercel names the project, the variable and its environments, and leaves out a name the row withheld', () => {
 const row = (did, details) => describeEntry({ subject: 'agent', action: `agent_webhook_${did}`, details: { agent_name: 'Desk', webhook: 'payments', environments: ['production', 'preview'], act: 'a'.repeat(32), ...details } });
 const line = row('secret_sent', { project: 'shop', variable: 'WEBHOOK_SECRET' });
 assert.deepEqual([line.act, line.obj], [['logActWebhookSecretSent', { text: 'Desk' }], 'payments']);
 const { t } = i18n(), said = part => part.text ?? t(part.key, ...(part.values ?? []).map(said));
 assert.equal(said(line.to), 'shop, WEBHOOK_SECRET, production, preview');
 assert.equal(said(row('address_sent', { project: 'shop', withheld: true }).to), 'shop, production, preview');
 for (const did of ['secret_sent', 'address_sent']) assert.match(t(row(did).act[0], 'Desk'), /into Vercel for Desk .*webhook$/, did);
 for (const did of ['secret_unsure', 'address_unsure']) assert.match(t(row(did).act[0], 'Desk'), /to Vercel for Desk, with no answer, .*webhook$/, did);
});

// #4203: an outside system's event that started a Run names the Agent and the webhook it came through.
test('an event that started a Run says whose Run and through which webhook', () => {
 const line = describeEntry({ subject: 'agent', action: 'agent_event_run', actor_kind: 'system', actor_id: null, agent_id: 'a-1', details: { webhook: 'new-lead', agent_name: 'Lead' } });
 assert.deepEqual([line.act, line.obj], [['logActAgentEventRun', { text: 'Lead' }], 'new-lead']);
 const routine = describeEntry({ subject: 'agent', action: 'agent_event_run', actor_kind: 'system', actor_id: null, agent_id: 'a-1', details: { webhook: 'payment', agent_name: 'Lead', routine: true } });
 assert.deepEqual([routine.act, routine.obj], [['logActAgentEventRoutine', { text: 'Lead' }], 'payment']);
 assert.equal(i18n('en').t('logActAgentEventRoutine', 'Lead'), 'passed an outside event to a routine of Lead, through the webhook');
 assert.equal(i18n('en').t('logActAgentEventRun', 'Lead'), 'started a run of Lead for an outside event, through the webhook');
});

// #4564: a plugin of Hermes's catalogue on an Agent, by the person who pressed, or by gtmworks when it did not run.
test('a plugin given to an Agent, switched, removed or switched off by itself names the Agent and the plugin', () => {
 const words = { installed: 'gave Mona the plugin', on: 'switched on for Mona the plugin', off: 'switched off for Mona the plugin', removed: 'took from Mona the plugin', stopped: 'switched off for Mona, since it didn’t run, the plugin' };
 for (const [act, said] of Object.entries(words)) {
  const line = describeEntry({ subject: 'agent', action: `agent_plugin_${act}`, actor_kind: act === 'stopped' ? 'system' : 'person', actor_id: act === 'stopped' ? null : 'p-1', agent_id: 'a-1', details: { plugin: 'paper-stamp', agent_name: 'Mona' } });
  assert.equal(line.obj, 'paper-stamp'); assert.equal(i18n('en').t(line.act[0], 'Mona'), said);
 }
});

// #3370: the period is read from the address as calendar days in the reader's zone, and the kind is the acts it holds.
test('the period reads today, the last 7 or 30 days, or the two days chosen, in the reader\'s zone (#3370)', () => {
 const now = new Date('2026-12-14T10:00:00Z');
 assert.deepEqual(parseLogPeriod({}, now), { key: 'all' });
 assert.deepEqual(parseLogPeriod({ period: 'today', tz: 'UTC' }, now),
  { key: 'today', zone: 'UTC', fromDay: '2026-12-14', toDay: '2026-12-14', from: '2026-12-14T00:00:00.000Z', to: '2026-12-15T00:00:00.000Z' });
 assert.deepEqual([parseLogPeriod({ period: '7', tz: 'UTC' }, now).fromDay, parseLogPeriod({ period: '7', tz: 'UTC' }, now).toDay], ['2026-12-08', '2026-12-14']);
 assert.equal(parseLogPeriod({ period: '30', tz: 'UTC' }, now).fromDay, '2026-11-15');
 // Cairo is two hours ahead in December, so at 23:30 UTC the reader is already on the 15th, and the day starts at 22:00 UTC.
 const cairo = parseLogPeriod({ period: 'today', tz: 'Africa/Cairo' }, new Date('2026-12-14T23:30:00Z'));
 assert.deepEqual([cairo.fromDay, cairo.from, cairo.to], ['2026-12-15', '2026-12-14T22:00:00.000Z', '2026-12-15T22:00:00.000Z']);
 // A chosen range is both days, in either order; a day that does not exist, an unknown period or zone is the whole log or UTC.
 const range = parseLogPeriod({ from: '2026-12-03', to: '2026-12-01', tz: 'UTC' }, now);
 assert.deepEqual([range.key, range.fromDay, range.toDay, range.from, range.to], ['range', '2026-12-01', '2026-12-03', '2026-12-01T00:00:00.000Z', '2026-12-04T00:00:00.000Z']);
 assert.deepEqual(parseLogPeriod({ from: '2026-02-30', to: '2026-12-01', period: 'later', tz: 'Mars/Olympus' }, now), { key: 'all' });
 assert.equal(parseLogPeriod({ period: '7', tz: 'Mars/Olympus' }, now).zone, 'UTC');
 // A midnight a daylight-saving jump skips still ends the day at its first instant: Santiago's 2026-09-06 starts at 01:00.
 const santiago = parseLogPeriod({ from: '2026-09-05', to: '2026-09-05', tz: 'America/Santiago' }, now);
 assert.deepEqual([santiago.from, santiago.to], ['2026-09-05T04:00:00.000Z', '2026-09-06T04:00:00.000Z']);
 // A far-east zone's day starts at the UTC moment before it: Kiritimati is UTC+14.
 const kiritimati = parseLogPeriod({ period: '7', tz: 'Pacific/Kiritimati' }, new Date('2026-12-14T10:00:00Z'));
 assert.deepEqual([kiritimati.fromDay, kiritimati.toDay, kiritimati.from], ['2026-12-09', '2026-12-15', '2026-12-08T10:00:00.000Z']);
});

test('the kind filter names the kinds the log holds, and each act is one kind (#3370)', () => {
 assert.deepEqual(logKinds, ['apps', 'agents', 'routines', 'skills', 'members', 'settings', 'tasks', 'conversations']);
 for (const kind of logKinds) {
  assert.ok(actionsOfKind(kind)?.length, kind);
  assert.notEqual(i18n().t(logKindLabels[kind]), logKindLabels[kind], `${kind}`);
 }
 assert.equal(parseKind('apps'), 'apps');
 assert.equal(parseKind('nope'), 'all');
 assert.equal(parseKind(undefined), 'all');
 for (const [kind, action] of [['apps', 'app_connected'], ['agents', 'agent_setting_changed'], ['routines', 'routine_changed'],
  ['skills', 'reserved_skill_renamed'], ['members', 'member_changed'], ['settings', 'provider_key_set'], ['tasks', 'card_changed'],
  ['conversations', 'conversation_deleted']]) assert.ok(actionsOfKind(kind).includes(action), `${action} is ${kind}`);
 const all = logKinds.flatMap(kind => actionsOfKind(kind));
 assert.equal(new Set(all).size, all.length, 'no act is read by two kinds');
});

// #3370: a line says what it can open, and a thing that is gone (a deleted Routine, a removed Member, an App this version
// no longer knows) keeps its own words and no link.
test('an App, a Routine, an Agent setting or a Member line says what it opens, and a gone thing says so with no link (#3370)', () => {
 const agent = 'a0000000-0000-0000-0000-000000003370', member = '20000000-0000-0000-0000-000000003370';
 assert.deepEqual(describeEntry({ subject: 'company', action: 'app_connected', details: { app: 'klaviyo' } }).link, { kind: 'app', key: 'klaviyo' });
 assert.deepEqual(describeEntry({ subject: 'company', action: 'app_keys_replaced', details: { app: 'odoo' } }).link, { kind: 'app', key: 'odoo' });
 assert.equal(describeEntry({ subject: 'company', action: 'app_connected', details: { app: 'gone-app' } }).link, undefined, 'an App the catalogue no longer holds');
 // A Routine's line opens the Engine's own id of it (#3384), so a rename keeps the line and a same-named Routine is
 // never opened in its place; a row written before the id was kept stays plain text.
 const routine = describeEntry({ subject: 'agent', action: 'routine_changed', agent_id: agent, details: { agent_name: 'Lead', routine: 'Weekly report', routine_id: 'aa00000000b1' } });
 assert.deepEqual(routine.link, { kind: 'routine', agent, id: 'aa00000000b1' });
 assert.equal(describeEntry({ subject: 'agent', action: 'routine_changed', agent_id: agent, details: { agent_name: 'Lead', routine: 'Weekly report' } }).link, undefined, 'a row written before its id was kept');
 assert.equal(describeEntry({ subject: 'agent', action: 'routine_deleted', agent_id: agent, details: { agent_name: 'Lead', routine: 'Weekly report', routine_id: 'aa00000000b1' } }).link, undefined, 'a deleted Routine');
 const setting = describeEntry({ subject: 'agent', action: 'agent_setting_changed', agent_id: agent, details: { agent_name: 'Lead', setting: 'memory.memory_enabled', old: true, new: false } });
 assert.deepEqual(setting.link, { kind: 'agent', id: agent, tab: 'advanced', inAct: 'Lead' });
 assert.deepEqual(describeEntry({ subject: 'agent', action: 'agent_setting_changed', agent_id: agent, details: { agent_name: 'Lead', field: 'about' } }).link, { kind: 'agent', id: agent, inAct: 'Lead' });
 // The name in the act is the normalized one the line draws, so the link finds it even with repeated spaces.
 assert.deepEqual(describeEntry({ subject: 'agent', action: 'agent_setting_changed', agent_id: agent, details: { agent_name: 'Daily  Reports', field: 'about' } }).link, { kind: 'agent', id: agent, inAct: 'Daily Reports' });
 const changed = describeEntry({ subject: 'member', action: 'member_changed', person_id: member, details: { person_name: 'Nour', old_role: 'viewer', new_role: 'manager' } });
 assert.deepEqual(changed.link, { kind: 'member', id: member });
 assert.equal(describeEntry({ subject: 'member', action: 'member_removed', person_id: member, details: { person_name: 'Nour' } }).link, undefined, 'a removed Member');
});

test('an automatic line says more only where the reader may act (#3370, #4463)', () => {
 assert.equal(automaticLineKey('fallback_model_used'), 'logAutoFallbackUsed');
 assert.equal(automaticLineKey('password_link_made'), 'logAutoPasswordLinkMade');
 for (const action of ['reserved_skill_renamed', 'provider_switched', 'channel_card_added', 'app_connected']) assert.equal(automaticLineKey(action), undefined, action);
 // The Fallback line names the model whose accounts ran out and what to do, and a password link's line never claims the
 // link still works (review of #3370).
 assert.match(i18n('en').t('logAutoFallbackUsed'), /usual model’s accounts ran out\. To keep using that model, add another/);
 assert.match(i18n('en').t('logAutoPasswordLinkMade'), /may have ended/);
});

test('a sign-in saved for the Company\'s Agents (#5402) names the site it is for', () => {
 const row = details => describeEntry({ subject: 'agent', action: 'agent_sign_in_saved', agent_id: lead, details }, { agentName: () => 'Mona' });
 assert.deepEqual(row({ site: 'https://shop.example' }).act, ['logActSignInSaved', { text: 'Mona' }]);
 assert.equal(row({ site: 'https://shop.example' }).obj, 'https://shop.example');
 assert.equal(row({}).obj, undefined);
 assert.ok(actionsOfKind('agents').includes('agent_sign_in_saved'));
});

test('a saved sign-in changed in Settings (#5403) names what was done and the site, and nothing else', () => {
 for (const [action, act] of [['sign_in_added', 'logActSignInAdded'], ['sign_in_changed', 'logActSignInChanged'], ['sign_in_removed', 'logActSignInRemoved']]) {
  const line = describeEntry({ subject: 'company', action, details: { site: 'https://shop.example' } }, {});
  assert.deepEqual([line.act, line.obj], [[act], 'https://shop.example']);
  assert.ok(actionsOfKind('settings').includes(action));
 }
});

test('a build an Agent asked for (#5027) names the issue by its repository, number and title, and whether the person allowed it', () => {
 const row = (action, build) => describeEntry({ subject: 'agent', action, agent_id: lead, details: { build } }, { agentName: () => 'Ads' });
 const issue = { repository: 'shop/site', number: 512, title: 'Add a size guide' };
 assert.deepEqual(row('agent_build_allowed', issue).act, ['logActBuildAllowed', { text: 'Ads' }]);
 assert.deepEqual(row('agent_build_refused', issue).act, ['logActBuildRefused', { text: 'Ads' }]);
 assert.equal(row('agent_build_allowed', issue).obj, 'shop/site#512 Add a size guide');
 assert.equal(row('agent_build_allowed', { repository: 7 }).obj, undefined, 'a row this version cannot read keeps its act alone');
 assert.ok(actionsOfKind('agents').includes('agent_build_allowed') && actionsOfKind('agents').includes('agent_build_refused'));
});

test('a change to archive after one day reads in the singular', () => {
 const line = describeEntry({ subject: 'agent', action: 'agent_setting_changed', details: { agent_name: 'Lead', field: 'archive', old: 'off', new: '1' } });
 assert.deepEqual(line.to, { key: 'logArchiveAfterOne', values: ['1'] });
 assert.equal(i18n('en').t(line.to.key, ...line.to.values), 'after 1 day');
});

test('a Pause of the Agents and its lift are lines of their own, with the reason, for the team and for one Agent (#5938)', () => {
 const said = (subject, action, details) => { const { act, obj, note, to } = describeEntry({ subject, action, details }); return { act, obj, note, to }; };
 assert.deepEqual(said('company', 'agents_paused', { act: 'x', reason: 'Wrong prices' }), { act: ['logActAgentsPaused'], obj: undefined, note: undefined, to: { text: 'Wrong prices' } });
 assert.deepEqual(said('company', 'agents_resumed', { act: 'x' }), { act: ['logActAgentsResumed'], obj: undefined, note: undefined, to: undefined });
 assert.deepEqual(said('agent', 'agent_paused', { act: 'x', agent_name: 'Ads', withheld: true }), { act: ['logActAgentPaused'], obj: 'Ads', note: undefined, to: { key: 'logWithheld' } });
 assert.deepEqual(said('agent', 'agent_resumed', { act: 'x', agent_name: 'Ads' }).act, ['logActAgentResumed']);
 for (const action of ['agents_paused', 'agents_resumed', 'agent_paused', 'agent_resumed']) assert.ok(actionsOfKind('agents').includes(action));
});
