import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { load } from 'js-yaml';
import nextConfig from '../next.config.mjs';
import { owner } from '../lib/repository.mjs';

// The tree is published as a public repository (#324); these checks keep it fit to be read by anyone.
// Patterns naming private places are assembled from pieces so this file does not match itself.
const piece = (...parts) => parts.join('');

const tracked = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' })
 .split('\0').filter(path => path && existsSync(path) && statSync(path).isFile());
const texts = new Map();
for (const path of tracked) {
 const bytes = readFileSync(path);
 if (!bytes.subarray(0, 8000).includes(0)) texts.set(path, bytes.toString('utf8'));
}

function offenders(pattern, keep = () => true) {
 const found = [];
 for (const [path, text] of texts) {
  if (!keep(path)) continue;
  text.split('\n').forEach((line, index) => { if (pattern.test(line)) found.push(`${path}:${index + 1}: ${line.trim().slice(0, 160)}`); });
 }
 return found;
}

test('the scan sees the tree', () => {
 assert.ok(texts.size > 100, `only ${texts.size} text files found`);
 assert.ok(texts.has('AGENTS.md') && texts.has('tests/public-tree.test.mjs'));
});

// #5601: the tree is in English, as if any company had written it (AGENTS.md, "This repository is public"). Each check
// takes the tree as a map of path to text, so the made-up tree below shows it failing, and answers `file:line` alone:
// what it found is not for a public log.

// The files that are about Arabic writing, each with its reason in a few words.
const aboutArabic = new Map([
 ['addons/plan-board/migrations/0016_drawer_planner.sql', 'a migration that has run is never edited'],
 ['addons/plan-board/public/folded.mjs', 'the letters a search reads as one'],
 ['addons/plan-board/public/key-of.mjs', 'the question mark of an Arabic keyboard'],
 ['addons/plan-board/public/meant.mjs', 'the keys of an Arabic keyboard'],
 ['addons/plan-board/public/titled.mjs', 'a sentence ends at an Arabic question mark'],
 ['addons/plan-board/store/email.mjs', 'the reply and forward words of an Arabic subject'],
 ['app/conversation-composer.tsx', 'an Arabic question mark opens quick help'],
 ['components/agent-face.tsx', 'the mark on the face of an Agent with no name'],
 ['desktop/tests/waiting.spec.ts', 'a long Arabic title in the list of what waits'],
 ['docs/engine-probes/arabic-pdfs.md', 'what a reader makes of an Arabic PDF'],
 ['docs/engine-probes/ask-a-colleague/probe.mjs', 'asks for an Agent by an Arabic name'],
 ['docs/engine-probes/carried-boards/probe.mjs', 'a board named in Arabic is kept as written'],
 ['docs/engine-probes/engine-dashboard.md', 'the Engine dashboard shown in Arabic'],
 ['docs/engine-probes/listen/probe.mjs', 'a voice note with an Arabic name'],
 ['docs/engine-probes/session-read/probe.mjs', 'a question that ends in an Arabic question mark'],
 ['docs/engine-probes/team-chat-file-read.md', 'a file with an Arabic name'],
 ['docs/engine-probes/team-chat-file-read/probe.mjs', 'a file with an Arabic name'],
 ['lib/agent-questions/words.mjs', 'the comma of an Arabic sentence'],
 ['lib/agent-reports.mjs', 'words read whatever way Arabic writes them'],
 ['lib/arabic-search.mjs', 'the letters a search reads as one'],
 ['lib/bidi.tsx', 'where an address ends in an Arabic sentence'],
 ['lib/card-description.mjs', 'which way a line runs'],
 ['lib/engine/gtmworks-plugin/arabic_pdfs.py', 'an Arabic PDF read as it is written'],
 ['lib/engine/gtmworks-plugin/handed.py', 'where a path ends in an Arabic sentence'],
 ['lib/engine/gtmworks-plugin/session_reads.py', 'a sentence ends at an Arabic question mark'],
 ['lib/engine/gtmworks-plugin/whiteboards.py', 'the headings of an Arabic whiteboard'],
 ['lib/library-files.mjs', 'the words Arabic file names carry'],
 ['lib/media-tags.mjs', 'where a path ends in an Arabic sentence'],
 ['lib/messages/apps.en.json', 'the Arabic words an App is searched by'],
 ['lib/messages/ready-made.en.json', 'the Arabic names a ready-made Agent is searched by'],
 ['lib/plain-line.mjs', 'a mark before an Arabic question mark'],
 ['lib/reply-speech.mjs', 'a sentence ends at an Arabic question mark'],
 ['lib/routine-sentence.mjs', 'a Routine asked for in Arabic'],
 ['lib/voice-live-session.ts', 'a sentence ends at an Arabic question mark'],
 ['lib/whiteboards/levels.mjs', 'the headings of an Arabic whiteboard'],
 ['sandbox/check/arabic.html', 'Arabic drawn in the work sandbox'],
 ['sandbox/check/measure-arabic.mjs', 'Arabic drawn in the work sandbox'],
 ['sandbox/check/render.mjs', 'Arabic drawn in a video'],
 ['scripts/check-engine-commands.py', 'an Arabic folder name and an Arabic PDF'],
 ['scripts/check-engine-store.py', 'search reads two spellings as one'],
 ['scripts/check-i18n.mjs', 'the headings of an Arabic whiteboard, which are no interface text'],
 ['scripts/check-work-sandbox.mjs', 'Arabic drawn, printed and read in the work sandbox'],
 ['supabase/schema.sql', 'generated from the migrations'],
 ['supabase/tests/all_conversations.sql', 'search reads two spellings as one'],
 ['supabase/tests/channels.sql', 'the Arabic comma ends a mention'],
 ['supabase/tests/company_knowledge.sql', 'a password told in an Arabic sentence'],
 ['supabase/tests/team_channels.sql', "the general Channel's name is kept in Arabic too"],
 ['tests/agent-answer-push.test.mjs', "a long Arabic name in a notification's direction"],
 ['tests/agent-files.test.mjs', "an Arabic file's name, and an Arabic letter cut in two"],
 ['tests/agent-made-page.spec.ts', 'an Arabic page an Agent makes, and a file named in Arabic'],
 ['tests/agent-questions.spec.ts', "a long Arabic question's room on a phone"],
 ['tests/agent-reply-notice.test.mjs', "a long Arabic reply, cut or escaped in the Engine's notice"],
 ['tests/agent-reports.test.mjs', 'a Member named in Arabic, and Arabic digits, in a report'],
 ['tests/agent-voice.test.mjs', 'an Agent that speaks Arabic'],
 ['tests/all-conversations.spec.ts', 'search reads two spellings as one'],
 ['tests/app-catalogue.test.mjs', 'an App found by its Arabic name'],
 ['tests/app-skills.test.mjs', 'search reads two spellings as one'],
 ['tests/app.spec.ts', 'the bundled face draws Arabic'],
 ['tests/arabic-search.test.mjs', 'search reads two spellings as one'],
 ['tests/attachments.test.mjs', "an Arabic file's name in a header"],
 ['tests/board-face.test.mjs', 'an age said in Arabic, for a reader of Arabic'],
 ['tests/board-put.spec.ts', 'a reply in Arabic put on a whiteboard, read from the right'],
 ['tests/board-tabs.spec.ts', "an Arabic keyboard's keys, and a long Arabic title"],
 ['tests/business-lines.spec.ts', "an Arabic name's slug, and Arabic counted by its letters"],
 ['tests/business-lines.test.mjs', "an Arabic name's slug, and Arabic counted by its letters"],
 ['tests/card-archive-list.spec.ts', 'search reads two spellings as one'],
 ['tests/card-description.test.mjs', 'the direction of a line'],
 ['tests/chat-tabs.spec.ts', 'a long Arabic title in the strip of tabs'],
 ['tests/chats-left.spec.ts', 'a question that ends in the Arabic question mark'],
 ['tests/cites.spec.ts', 'a quote that crosses an Arabic run in an English line'],
 ['tests/cites.test.mjs', 'a quote and a comment in Arabic, kept as written'],
 ['tests/command-search.spec.ts', 'a message found by its Arabic words'],
 ['tests/command-search.test.mjs', 'search reads two spellings as one'],
 ['tests/company-apps.test.mjs', 'a name written in Arabic letters alone leaves no key'],
 ['tests/company-board-archive.test.mjs', 'search reads two spellings as one'],
 ['tests/components/add-member-section.test.tsx', "an Arabic name's place in a list"],
 ['tests/components/agent-face.test.tsx', "an Arabic name's first letter, held apart"],
 ['tests/components/agent-file-preview.test.tsx', 'the direction of a table'],
 ['tests/components/agent-library.test.tsx', "the direction of an Arabic file's name"],
 ['tests/components/agent-made-page.test.tsx', 'the bundled face draws Arabic'],
 ['tests/components/agent-memory.test.tsx', 'search reads two spellings as one'],
 ['tests/components/bidi.test.tsx', 'the direction of a line, a mark and a digit'],
 ['tests/components/board-moves.test.tsx', "an Arabic keyboard's keys"],
 ['tests/components/card-window.test.tsx', 'the direction of a line'],
 ['tests/components/card-words-direction.test.tsx', 'the direction of a line'],
 ['tests/components/chat-stands-still.test.tsx', 'a name selected in an Arabic line'],
 ['tests/components/chat-tabs.test.tsx', "an Arabic keyboard's keys"],
 ['tests/components/chats-left.test.tsx', "the direction of a question's words"],
 ['tests/components/cites.test.tsx', 'a quote that crosses runs of two directions'],
 ['tests/components/command-search.test.tsx', "words typed on an Arabic keyboard's keys"],
 ['tests/components/company-knowledge-editor.test.tsx', 'the Enter key in an Arabic list'],
 ['tests/components/conversation-first-page.test.tsx', 'the direction of a line'],
 ['tests/components/conversation.test.tsx', 'the direction of a message'],
 ['tests/components/cut-line-direction.test.tsx', 'the direction of a cut line'],
 ['tests/components/menu-keys.test.tsx', "an Arabic keyboard's keys"],
 ['tests/components/message-box-input.test.tsx', "an Arabic message's direction, and an Arabic keyboard's undo"],
 ['tests/components/message-box.test.tsx', 'an Agent found by its Arabic name'],
 ['tests/components/new-chat-commands.test.tsx', "words typed on an Arabic keyboard's keys"],
 ['tests/components/new-chat-key.test.tsx', "an Arabic keyboard's keys"],
 ['tests/components/numbers-campaigns.test.tsx', "the direction of a campaign's name"],
 ['tests/components/question-card.test.tsx', 'the direction of a question and its choices'],
 ['tests/components/question-cards.test.tsx', 'long Arabic questions on a phone'],
 ['tests/components/ready-made.test.tsx', 'a ready-made role found by its Arabic name'],
 ['tests/components/reply-markdown.test.tsx', 'the direction of a line and a table'],
 ['tests/components/reply-media.test.tsx', "the direction of a voice note's words"],
 ['tests/components/screen-typing.test.tsx', 'a letter of any script typed on the Screen'],
 ['tests/components/settings-apps.test.tsx', 'a name written in Arabic letters alone leaves no key'],
 ['tests/components/settings-capabilities.test.tsx', 'an Arabic name held apart in a line'],
 ['tests/components/settings-find.test.tsx', "an Arabic keyboard's keys"],
 ['tests/components/settings-info.test.tsx', "an Arabic label's help, read from the right"],
 ['tests/components/settings-providers-status.test.tsx', 'a long Arabic name on a phone'],
 ['tests/components/team-chat-answers.test.tsx', 'the direction of a quoted line'],
 ['tests/components/team-chat-mentions.test.tsx', 'a mention inside Arabic words, and an Arabic keyboard'],
 ['tests/components/team-chat-shelf.test.tsx', 'the direction of a line'],
 ['tests/components/thinking-block.test.tsx', 'the direction of a line'],
 ['tests/components/toast.test.tsx', "an Arabic name's direction in a line"],
 ['tests/components/turn-cards.test.tsx', "the direction of a changed file's line"],
 ['tests/components/turn-work.test.tsx', 'a search in Arabic keeps its own direction in its row'],
 ['tests/components/unsent-draft.test.tsx', 'an Arabic draft comes back as written'],
 ['tests/components/whiteboard-came-back.test.tsx', 'the direction of a result'],
 ['tests/components/whiteboard-levels.test.tsx', "a whiteboard's headings in Arabic"],
 ['tests/components/whiteboard-map.test.tsx', "an Arabic keyboard's keys, and an Arabic map's side"],
 ['tests/components/whiteboard-node.test.tsx', "the direction of a node's details"],
 ['tests/components/whiteboard-tasks.test.tsx', "long Arabic titles, and a whiteboard's headings in Arabic"],
 ['tests/components/whiteboard-walk.test.tsx', "a whiteboard's headings in Arabic"],
 ['tests/components/whiteboards-list.test.tsx', 'search reads two spellings as one'],
 ['tests/composer-mentions.test.mjs', 'a mention of an Arabic name'],
 ['tests/composer-undo.test.mjs', "an Arabic keyboard's keys"],
 ['tests/conversation-choice.spec.ts', "a long Arabic message's room beside Send on a phone"],
 ['tests/conversation-search.test.mjs', 'Arabic words reach the Engine as typed'],
 ['tests/conversation-seven-tasks.spec.ts', 'a message dictated in Arabic'],
 ['tests/conversation-shelf.spec.ts', 'the direction of a line'],
 ['tests/conversation-turn-cards.spec.ts', "the direction of a changed file's line"],
 ['tests/conversation-voice-and-reactions.spec.ts', 'a voice note in Arabic, its words read from the right'],
 ['tests/cut-names.test.mjs', "the Arabic letters' dots and feet a cut name lost"],
 ['tests/emoji-shortcodes.test.mjs', 'a shortcode beside Arabic letters and marks'],
 ['tests/engine-commands.test.mjs', 'a joiner inside a word, and Arabic digits in an interval'],
 ['tests/engine-name.test.mjs', "the Engine's name spelled in Arabic letters"],
 ['tests/fake-hermes.mjs', "Hermes's own dashboard in Arabic"],
 ['tests/first-run-migration.mjs', "an Arabic Company name's slug"],
 ['tests/fixtures/plan-board-plain-board.json', "an outline of a page with a card's Arabic name"],
 ['tests/fixtures/agent-reply-notice.json', "a long Arabic reply, escaped in the Engine's notice"],
 ['tests/hand-over.spec.ts', 'the direction of a line'],
 ['tests/hand-over.test.mjs', 'Arabic words quoted as they are'],
 ['tests/kanban-face.spec.ts', 'search reads two spellings as one'],
 ['tests/kanban-task-window.spec.ts', 'a right-to-left line stays in sight above long code'],
 ['tests/language.spec.ts', 'the direction of a title and its numbers'],
 ['tests/layout-walk.spec.ts', 'long Arabic names in a narrow window'],
 ['tests/library-files.test.mjs', "a kind read from an Arabic file's name, and two spellings read as one"],
 ['tests/meant.test.mjs', "words typed on an Arabic keyboard's keys"],
 ['tests/mentioned-agent.test.mjs', 'the Arabic comma ends a mention'],
 ['tests/page-press.test.mjs', 'a joiner inside a word is kept'],
 ['tests/phone-overlay.spec.ts', "an Arabic keyboard's keys"],
 ['tests/plan-board-board.spec.ts', "the direction of a table and a title, and an Arabic keyboard's keys"],
 ['tests/plan-board-content-comments.spec.ts', 'comments that quote and are written in Arabic, English and both'],
 ['tests/plan-board-content-parts.test.mjs', 'words of an Arabic and mixed text read back letter for letter'],
 ['tests/plan-board-content-plain.spec.ts', "a card's Arabic name, drawn as before"],
 ['tests/plan-board-content-platforms.spec.ts', 'long channel names in Arabic and English'],
 ['tests/plan-board-content-reasons.spec.ts', 'reasons written in Arabic among English ones'],
 ['tests/plan-board-content-section.spec.ts', "a channel's name and text written in Arabic beside one in English"],
 ['tests/plan-board-content.spec.ts', "the direction of a post's words, and a note in two languages"],
 ['tests/plan-board-email.test.mjs', "Arabic in a letter's subject, its sender's name and its lines' direction"],
 ['tests/plan-board-faces.test.mjs', "an Arabic name's initials stand apart"],
 ['tests/plan-board-filter.spec.ts', 'search reads two spellings as one, and an Arabic keyboard'],
 ['tests/plan-board-filter.test.mjs', 'search reads two spellings as one'],
 ['tests/plan-board-focus.spec.ts', 'cards and lists found by their Arabic words'],
 ['tests/plan-board-key-of.test.mjs', "an Arabic keyboard's keys"],
 ['tests/plan-board-list-menu.spec.ts', 'Arabic names in the order they are read'],
 ['tests/plan-board-markdown.test.mjs', 'the direction of a list, a table and a quote'],
 ['tests/plan-board-notifications.test.mjs', 'an Arabic name held apart in a sentence, and Arabic cut by whole letters'],
 ['tests/plan-board-review-rules-page.spec.ts', 'list, card and channel names written in Arabic beside English ones'],
 ['tests/plan-board-review-rules.spec.ts', 'a ready-made set on a list with an Arabic name'],
 ['tests/plan-board-roles.spec.ts', 'search reads two spellings as one'],
 ['tests/plan-board-shortcuts.spec.ts', "an Arabic keyboard's keys"],
 ['tests/plan-board-stages.spec.ts', 'a long list name in Arabic and English'],
 ['tests/plan-board-titled.test.mjs', "a title read from an Arabic comment's first line"],
 ['tests/plan-board-work-opens.spec.ts', 'a long Arabic name, cut at its side'],
 ['tests/plugin-arabic-pdfs.test.mjs', 'an Arabic PDF read as it is written'],
 ['tests/plugin-charts.test.mjs', 'a day written in Arabic digits'],
 ['tests/plugin-plan-member.test.mjs', 'Arabic with its marks, approved and kept as written'],
 ['tests/plugin-session-reads.test.mjs', 'a question that ends in the Arabic question mark'],
 ['tests/plugin-session-search.test.mjs', 'search reads two spellings as one'],
 ['tests/plugin-voice-note.test.mjs', 'a voice note in Arabic'],
 ['tests/plugin-webhooks.test.mjs', "an event's Arabic words, escaped and cut by the Engine"],
 ['tests/plugin-whiteboards.test.mjs', "a whiteboard's headings in Arabic, and two spellings read as one"],
 ['tests/ready-made-roles.spec.ts', 'a ready-made role found by its Arabic name'],
 ['tests/reply-embeds.test.mjs', 'a file named from an Arabic title'],
 ['tests/reply-files.test.mjs', "Arabic files' names in an Arabic reply"],
 ['tests/reply-html.test.mjs', 'the direction of a line and a table'],
 ['tests/reply-speech.test.mjs', 'speech cut at the Arabic question mark'],
 ['tests/routine-options.spec.ts', "a Routine's long Arabic name on a phone"],
 ['tests/routine-sentence.test.mjs', 'a Routine said in Arabic'],
 ['tests/same-name.test.mjs', 'a username held apart beside an Arabic name'],
 ['tests/secret-text.test.mjs', 'a password told in an Arabic sentence'],
 ['tests/settings-apps.spec.ts', 'an App found by its Arabic name'],
 ['tests/settings-list.test.mjs', 'search reads two spellings as one, and Arabic names in order'],
 ['tests/settings-page.test.mjs', 'a cost with no Arabic sign of a currency, for a reader of Arabic'],
 ['tests/settings-sign-ins.spec.ts', 'Arabic names in a sign-in, read from the right'],
 ['tests/sidebar-waiting.spec.ts', 'a question that ends in the Arabic question mark'],
 ['tests/sidebar.test.mjs', 'Arabic names in the order they are read'],
 ['tests/sign-in-box.spec.ts', 'the direction of a username'],
 ['tests/skill-text.test.mjs', 'an Arabic line keeps its letters without its marks'],
 ['tests/skills-page.test.mjs', 'search reads two spellings as one'],
 ['tests/team-chat-agents.spec.ts', "a long Arabic reply, escaped in the Engine's notice"],
 ['tests/team-chat-marks.test.mjs', 'the Arabic comma after a mention'],
 ['tests/team-chat-mentions.spec.ts', 'two people mentioned in one Arabic sentence'],
 ['tests/team-chat-mentions.test.mjs', "an Arabic name held apart in a notification's title"],
 ['tests/team-chat-search.spec.ts', 'long Arabic names, and a match inside an Arabic line'],
 ['tests/team-chat-search.test.mjs', 'a match on a word with the Arabic article'],
 ['tests/team-chat-shelf.spec.ts', 'the direction of a line'],
 ['tests/ui-words.mjs', "the Engine's name and removed Roles, spelled in Arabic letters"],
 ['tests/unit.test.mjs', 'Arabic words the glossary and the interface refuse'],
 ['tests/updates.test.mjs', 'the Arabic an older release note carries is not read'],
 ['tests/webhook-box.spec.ts', "Arabic words held apart in a webhook's line"],
 ['tests/webhook-words.test.mjs', "Arabic words held apart in a webhook's line"],
 ['tests/whiteboard-agent.test.mjs', "a whiteboard's headings in Arabic, and two spellings read as one"],
 ['tests/whiteboard-details.test.mjs', "a whiteboard's headings in Arabic"],
 ['tests/whiteboard-levels.test.mjs', "a whiteboard's headings in Arabic"],
 ['tests/whiteboard-map.test.mjs', "a map's side, by its title's direction"],
 ['tests/whiteboard-permissions.spec.ts', 'long Arabic names on a phone'],
 ['tests/whiteboard-tasks.test.mjs', 'the longest Arabic a Task may hold'],
 ['tests/whiteboard-walk.test.mjs', "a whiteboard's headings in Arabic"],
 ['tests/whiteboards-agreement.spec.ts', 'a Decision written and agreed in Arabic'],
 ['tests/whiteboards-came-back.spec.ts', 'an Arabic result, read from the right'],
 ['tests/whiteboards-levels.spec.ts', "a whiteboard's headings in Arabic, and a card's direction"],
 ['tests/whiteboards-node.spec.ts', "the direction of a node's details"],
 ['tests/whiteboards-tasks.spec.ts', 'long Arabic titles on a phone'],
 ['tests/whiteboards-things.spec.ts', 'the direction of each line in one note'],
 ['tests/whiteboards-walk.spec.ts', 'a board written in Arabic, walked from right to left'],
 ['tests/whiteboards-work.spec.ts', 'long Arabic titles on a card'],
 ['tests/whiteboards.spec.ts', 'search reads two spellings as one'],
 ...['20261106000000_work.sql',
  '20261107000000_approvals.sql',
  '20261110000000_agent_roles.sql',
  '20261117000000_card_requests.sql',
  '20261206000000_board_columns.sql',
  '20261211000000_team_work.verify.sql',
  '20261217000000_agent_rules.sql',
  '20261227000000_team_channels.sql',
  '20270326000000_channel_invitees.sql',
  '20270415999993_all_conversations.sql',
  '20270415999993_all_conversations.verify.sql',
  '20270426000000_email_invitations_end.sql',
  '20270621019260_password_in_a_sentence.sql'].map(name => [`supabase/migrations/${name}`, 'a migration that has run is never edited']),
]);
const arabicLetter = /\p{Script=Arabic}/gu;
// In base64, so neither this file nor a failure says one. A space stands for anything but a letter or a digit, or for
// nothing; a name starts a word, or follows an escape such as \n in a string or %20 in an address.
const businessNames = ['cnMgbGVhcm5pbmc', 'cnMgYWNhZGVteQ', 'ciBzIGNvbnN1bHQ', 'YWxlZW0'].map(name => Buffer.from(name, 'base64').toString('utf8'));
const namesPattern = names => new RegExp(`(?:(?<![\\p{L}\\p{N}])|(?<=\\\\[nrt]|%[0-9a-f]{2}))(?:${names.map(name => name.replaceAll(' ', '[^\\p{L}\\p{N}]*')).join('|')})`, 'giu');

const trackedPictures = paths => paths.filter(path => path.startsWith('design/compare/'));
function places(tree, pattern, keep) {
 const found = new Set();
 for (const [path, text] of tree) {
  if (keep(path)) for (const match of text.matchAll(pattern)) found.add(`${path}:${text.slice(0, match.index).split('\n').length}`);
 }
 return [...found];
}
const arabicOutside = tree => places(tree, arabicLetter, path => !aboutArabic.has(path));
// The files on the list with nothing Arabic left in them. A mark that several scripts share, such as the question mark, is a
// reason to be on it too, though the check above looks for letters alone.
const noLongerArabic = (tree, list = aboutArabic) => [...list.keys()].filter(path => !/\p{Script_Extensions=Arabic}/u.test(tree.get(path) ?? ''));
const namesOutside = (tree, names = businessNames) => places(tree, namesPattern(names), () => true);
const none = (found, instead) => assert.equal(found.length, 0, `${instead}\n${found.join('\n')}`);

test('no picture of a pull request is tracked', () => {
 none(trackedPictures(execFileSync('git', ['ls-files', '-z', 'design/compare'], { encoding: 'utf8' }).split('\0')),
  'Take these out of the head and show them in the pull request from the commit that holds them (docs/agents/pull-requests.md, "Pictures in a pull request"):');
});

test('no Arabic letter stands outside the files about Arabic writing', () => {
 none(arabicOutside(texts), 'Write these in English. A file that is about Arabic writing goes on `aboutArabic` in this test, with its reason:');
 for (const [path, reason] of aboutArabic) assert.ok(reason.trim(), `${path} says why it holds Arabic`);
 assert.deepEqual(noLongerArabic(texts), [], 'These hold no Arabic any more: take them off `aboutArabic`');
});

test('no name of a real business', () => {
 none(namesOutside(texts), 'These lines name a real business. Say "a Company", or use the seed\'s made-up names (supabase/seed.sql), such as PQ Learning:');
});

test('each of the three finds its fault in a made-up tree, and says the place and never the words', () => {
 const arabic = String.fromCodePoint(0x628, 0x627, 0x628), names = ['z q bakery', 'quuxco'];
 assert.deepEqual(trackedPictures(['design/README.md', 'design/compare/1/a.png']), ['design/compare/1/a.png']);
 const tree = new Map([
  ['README.md', `One line.\nA word: ${arabic}, and ${arabic} again.\n`],
  ['design-reference/app.js', `// ${arabic}`],
  ['lib/whats-new/1.json', `{\n "ar": "${arabic}"\n}`], ['lib/whats-new.json', arabic],
  ['lib/search.mjs', arabic], ['GLOSSARY.md', arabic], ['lib/arabic-search.mjs', arabic], ['tests/a.test.mjs', arabic], ['PRODUCT.md', 'Plain English.'],
 ]);
 assert.deepEqual(arabicOutside(tree), ['README.md:2', 'design-reference/app.js:1', 'lib/whats-new/1.json:2', 'lib/whats-new.json:1', 'lib/search.mjs:1', 'GLOSSARY.md:1', 'tests/a.test.mjs:1']);
 assert.deepEqual(noLongerArabic(tree, new Map([['lib/search.mjs', 'x'], ['PRODUCT.md', 'x'], ['gone.mjs', 'x']])), ['PRODUCT.md', 'gone.mjs']);
 const named = new Map([
  ['ROADMAP.md', 'First.\nFor Z&Q Bakery.\nAt zqbakery.example.\nzq-bakery\nZ.Q.\nBakery'], ['PRODUCT.md', "'a\\nQuuxCo'"], ['SECURITY.md', 'example.com/a%20quuxco'],
  ['README.md', 'Jazz q bakery, aquuxco.'], ['lib/whats-new/2.json', 'Quuxco'], ['tests/a.test.mjs', 'Quuxco'],
 ]);
 assert.deepEqual(namesOutside(named, names), ['ROADMAP.md:2', 'ROADMAP.md:3', 'ROADMAP.md:4', 'ROADMAP.md:5', 'PRODUCT.md:1', 'SECURITY.md:1', 'lib/whats-new/2.json:1', 'tests/a.test.mjs:1']);
 // The names themselves: four, each read back whole.
 assert.deepEqual(namesOutside(new Map(businessNames.map((name, index) => [`${index}.md`, name.toUpperCase()]))), ['0.md:1', '1.md:1', '2.md:1', '3.md:1']);
 for (const found of [arabicOutside(tree), namesOutside(named, names)]) {
  assert.throws(() => none(found, 'Fix:'), error => !new RegExp(`${arabic}|quuxco|bakery`, 'i').test(`${error.message}${error.stack}`) && error.message.includes(found[0]));
 }
});

test('superseded decision records and every sentence about subscription tokens are gone', () => {
 for (const record of ['0001-ai-runs-on-company-subscription-tokens.md', '0003-ai-runs-worker-decrypts-one-container-per-run.md',
  '0005-dashboard-runs-no-ai-hermes-writes-through-an-api.md']) assert.equal(existsSync(`docs/adr/${record}`), false, record);
 const decisions = path => path.startsWith('docs/') || path === 'GLOSSARY.md';
 for (const pattern of [/subscription tokens?/i, /session tokens?/i, /against .* terms/i, /risk is accepted/i,
  /\bADRs?\s+(\d{4},?\s+(and\s+)?)*000[135]\b/i, /\b000[135]-(ai|dashboard)-/]) {
  assert.deepEqual(offenders(pattern, decisions), [], String(pattern));
 }
});

test('the retired merge gate is gone and no workflow names its secrets', () => {
 for (const path of ['.github/workflows/merge-gate.yml', '.github/workflows/merge-gate-reconcile.yml', 'gate']) {
  assert.equal(existsSync(path), false, path);
 }
 const pattern = new RegExp(piece('CLAUDE_CODE_', 'OAUTH_TOKEN', '|HERMES_MERGE_', 'GATE_'));
 assert.deepEqual(offenders(pattern, path => path.startsWith('.github/')), []);
});

test('the public tree deploys nothing of ours', () => {
 for (const path of ['.github/workflows/deploy-db.yml', 'docker-compose.prod.yml', 'scripts/deploy-db.sh', 'scripts/deploy-db-needed.mjs',
  'docs/deploy-db.md', 'tests/deploy-db-needed.test.mjs']) assert.equal(existsSync(path), false, path);
 const workflows = [...texts.keys()].filter(path => path.startsWith('.github/workflows/'));
 assert.ok(workflows.includes('.github/workflows/ci.yml'), 'the scan sees the workflows');
 const inWorkflows = path => path.startsWith('.github/workflows/');
 assert.deepEqual(offenders(new RegExp(piece('self-', 'hosted')), inWorkflows), [], 'self-hosted runner');
 assert.deepEqual(offenders(new RegExp(piece('\\benvironment', ':')), inWorkflows), [], 'deployment environment');
 assert.deepEqual(offenders(new RegExp(piece('\\bsecrets', '\\.(?!GITHUB_TOKEN\\b)')), inWorkflows), [], 'secret other than GITHUB_TOKEN');
 const ci = load(texts.get('.github/workflows/ci.yml'));
 for (const job of ['changes', 'fast', 'node', 'image', 'sandbox-image', 'database', 'smoke', 'boot', 'plugin-before', 'budgets', 'integration', 'specs', 'chat-open', 'cloud-verify', 'install', 'edit-code-result', 'check']) assert.ok(ci.jobs[job], job);
 for (const job of ['deploy', 'deploy-db']) assert.equal(ci.jobs[job], undefined, job);
 assert.deepEqual(ci.jobs.check.needs, ['changes', 'fast', 'node', 'image', 'sandbox-image', 'database', 'smoke', 'boot', 'plugin-before', 'integration', 'chat-open', 'cloud-verify', 'specs', 'area-specs', 'flaky-repeat', 'install', 'edit-code-result']);
});

// Playwright's own reporters and retries replace our CI tooling around it (#81). The one exception records a test
// Playwright's own report marks flaky (#1220).
test('CI keeps no tooling of its own around Playwright', () => {
 const ci = load(texts.get('.github/workflows/ci.yml'));
 for (const job of ['compare-failures', 'flaky-tests']) assert.equal(ci.jobs[job], undefined, job);
 for (const path of ['scripts/compare-failures.mjs', 'scripts/flaky-tests.mjs', 'scripts/playwright-journal.mjs',
  'scripts/playwright-journal-reporter.mjs', 'docs/ci-test-journal.md']) assert.equal(existsSync(path), false, path);
 const upload = ci.jobs.integration.steps.find(step => step.name === 'upload Playwright report');
 assert.equal(upload.with.path, 'playwright-report/html/');
});

// A test that passed only on its retry is recorded on main and in the merge queue, never from a pull request's own run,
// and the recording cannot change the required check: `check` does not wait for it and its step may fail (#1220). It goes
// to the flaky test ledger, and an issue opens only when the test is due (#2902). It reads
// the browser shards and the queue's smoke set alike (#2800).
test('a flaky browser test is recorded outside a pull request and outside the required check', () => {
 const ci = load(texts.get('.github/workflows/ci.yml'));
 const job = ci.jobs['flaky-record'];
 assert.ok(job, 'the flaky-record job');
 assert.deepEqual(job.needs, ['integration', 'smoke', 'chat-open']);
 assert.match(job.if, /github\.event_name == 'push' \|\| github\.event_name == 'merge_group'/);
 assert.doesNotMatch(job.if, /pull_request/);
 assert.deepEqual(ci.on.push.branches, ['main']);
 assert.ok(!ci.jobs.check.needs.includes('flaky-record'));
 assert.equal(job['continue-on-error'], true);
 const record = job.steps.find(step => step.name === 'write each flaky test to the ledger, and open its issue when it is due');
 assert.equal(record['continue-on-error'], true);
 assert.match(record.run, /node scripts\/flaky-record\.mjs record /);
 // The retry stays.
 assert.match(readFileSync('playwright.config.ts', 'utf8'), /retries: process\.env\.CI \? 1 : 0/);
});

test('no identifier of our own hosted instance', () => {
 assert.deepEqual(offenders(new RegExp(piece('veejdgl', 'tjyslfjdplqgf'))), [], 'Supabase project ref');
 assert.deepEqual(offenders(new RegExp(piece('services/', 'gtmworks'))), [], 'server deploy script path');
 assert.deepEqual(offenders(new RegExp(piece('~omar', '/'))), [], 'server home path');
 // The hosted domain is ours; examples use example.com, which is reserved for documentation.
 assert.deepEqual(offenders(new RegExp(piece('gtmworks', '\\.cloud\\b'))), [], 'hosted domain');
});

test('the install guide\'s Install, Update, Backup and Restore are the only way described to run gtmworks', () => {
 const pattern = new RegExp(piece('deploy', '-db|production environment|supabase cloud'), 'i');
 const docs = path => path === 'README.md' || path.startsWith('docs/');
 const outsideDecisions = offenders(pattern, docs).filter(line => !line.startsWith('docs/adr/'));
 assert.deepEqual(outsideDecisions, []);
 const guide = texts.get('docs/install.md');
 assert.ok(guide, 'docs/install.md is part of the tree');
 for (const heading of ['Install', 'Update', 'Backup', 'Restore']) assert.match(guide, new RegExp(`^## ${heading}$`, 'm'), heading);
 assert.ok(texts.get('README.md').includes('](docs/install.md)'), 'README links the install guide');
});

test('no link to a private place', () => {
 for (const pattern of [new RegExp(piece(`${owner}/`, 'aios-saas')), new RegExp(piece('kit', 'chen|hermes-', 'system|rs-', 'aios'), 'i')]) {
  assert.deepEqual(offenders(pattern), [], String(pattern));
 }
 // Issues and pull requests numbered below 284 belong to the private archive, whatever repository they are in.
 const old = /github\.com\/[\w.-]+\/[\w.-]+\/(?:issues|pull)\/(\d+)|\b[\w.-]+\/[\w.-]+#(\d+)\b/g;
 const links = [];
 for (const [path, text] of texts) {
  for (const match of text.matchAll(old)) if (Number(match[1] ?? match[2]) < 284) links.push(`${path}: ${match[0]}`);
 }
 assert.deepEqual(links, []);
});

test('no build-host detail', () => {
 // The Hermes address tests document private-range and tailnet literals on purpose: they prove such addresses are refused or allowed.
 const fixtures = new Set(['lib/engine/transport.mjs', 'tests/hermes-address.test.mjs', 'tests/fake-hermes.mjs']);
 const keep = path => !fixtures.has(path);
 for (const pattern of [
  new RegExp(piece('/home/', 'omar')),
  /[\w-]+\.ts\.net\b/,
  /\bsrv\d{4,}\b/,
 ]) assert.deepEqual(offenders(pattern, keep), [], String(pattern));
 // The sandbox exit's rules, its test and the install proof's probes name shared addresses on purpose: they prove the exit
 // refuses them (#394). So do a link card's guard and its test: the server reads no page there (#1489), and the Plan
 // board's push and its test: no notification is sent there (#1377). They are exempt from this one pattern alone.
 const sharedRange = /\b100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}\b/;
 const exitProofs = new Set(['sandbox/exit.py', 'tests/sandbox-exit.test.mjs', 'scripts/ci-install-check.sh', 'lib/link-card.mjs', 'tests/link-card.test.mjs',
  'addons/plan-board/push.mjs', 'tests/plan-board-notifications.test.mjs']);
 assert.deepEqual(offenders(sharedRange, path => keep(path) && !exitProofs.has(path)), [], String(sharedRange));
});

test('the old evidence directory is gone with every reference to it', () => {
 assert.equal(existsSync('evidence'), false);
 assert.deepEqual(offenders(new RegExp(piece('evi', 'dence/'))), []);
});

test('no phone number or personal email address', () => {
 // An international number (+country code, then 8 or more digits) or an Egyptian mobile number with or without its code.
 const phone = /(?<![\w)\]])\+\d{1,3}[\s-]?\(?\d{2,4}\)?[\s-]?\d{3,4}[\s-]?\d{3,4}\b|\b(?:20)?01[0125]\d{8}\b|\b201[0125]\d{8}\b/;
 const personalEmail = /@(?:g(?:oogle)?mail|yahoo|hotmail|outlook|live|msn|icloud|me|aol|proton(?:mail)?|pm|ymail|gmx|yandex|zoho)\.[a-z]{2,}/i;
 assert.deepEqual(offenders(phone), [], 'phone');
 assert.deepEqual(offenders(personalEmail), [], 'personal email');
});

// Next writes this file, one way in `next dev` and another in `next build`, so a tracked copy changes by use alone and
// enters pull requests about something else (#4622). git check-ignore exits 1 for a tracked file, whatever .gitignore says.
test("Next's own next-env.d.ts is ignored, never tracked", () => {
 assert.equal(execFileSync('git', ['ls-files', 'next-env.d.ts'], { encoding: 'utf8' }), '', 'next-env.d.ts is tracked: git rm --cached next-env.d.ts');
 assert.equal(spawnSync('git', ['check-ignore', '-q', 'next-env.d.ts']).status, 0, '.gitignore names next-env.d.ts');
});

// The `next dev` command ends AGENTS.md with two blocks of Next's own rules, and its block tells the reader to commit them:
// a session that commits every changed file would put rules nobody here wrote into every session's (#4623).
test('Next writes none of its own rules into AGENTS.md', () => {
 assert.equal(nextConfig.agentRules, false, 'agentRules in next.config.mjs');
 assert.equal(nextConfig.experimental.agentUpgrade, false, 'experimental.agentUpgrade in next.config.mjs');
 assert.doesNotMatch(texts.get('AGENTS.md'), /BEGIN:nextjs-agent/);
});
