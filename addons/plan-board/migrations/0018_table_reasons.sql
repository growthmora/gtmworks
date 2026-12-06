-- Each table's reason, as the table's comment (#1821): scripts/register.mjs reads every Plan board table's reason from the
-- Add-on's migrations (tests/register.test.mjs), so a feature that makes a table says why in its own migration, beside
-- its `create table`, with a `comment on table` of its own, and edits no shared register. These are the reasons of the
-- tables made before, as supabase/register.json held them.

comment on table plan_board.migrations is 'Which of the Add-on''s own migrations its database already holds, so its container applies each once when it starts.';
comment on table plan_board.boards is 'Each Plan board of a Company: its name, who made it and when (#1367). People''s own organisation of their work (ADR 0045).';
comment on table plan_board.lists is 'The lists of a Plan board, named and ordered by the people who use it, and whether one is archived (#1368).';
comment on table plan_board.cards is 'The Plan cards of a list: their name and their place in it, made and moved by people (#1368), and the description people write in Markdown (#1373).';
comment on table plan_board.list_watchers is 'Who watches a list of a Plan board, each person their own (#1380), for the notifications they are sent about it.';
comment on table plan_board.comments is 'What people write on a Plan card, its Markdown and the board members it mentions, with who wrote it and when it was last edited (#1376): about people (ADR 0045).';
comment on table plan_board.comment_reactions is 'The emoji each person reacted to a Plan card''s comment with, one of a fixed set (#1376).';
comment on table plan_board.card_watchers is 'Who watches a Plan card, each person their own (#1376), for the reminders and notifications they are sent about it.';
comment on table plan_board.activity is 'Every change people make on a Plan board, with who made it, when, and the values before and after (#1368): the board''s activity, a card''s history, notifications and undo are read from it.';
comment on table plan_board.card_members is 'The people on a Plan card, its owners, and who added each and when (#1372).';
comment on table plan_board.labels is 'A Plan board''s labels, each one of thirty colours with a name that may be empty, made and changed by people (#1372).';
comment on table plan_board.card_labels is 'Which of its board''s labels each Plan card carries (#1372).';
comment on table plan_board.card_votes is 'Who voted on a Plan card, one vote each, on a board with Voting on (#1379).';
comment on table plan_board.reminders is 'Each reminder of a Plan card''s due date that came due, once per due date, with the people it is for (#1372); each reaches them as a notification (#1377).';
comment on table plan_board.person_settings is 'A person''s own choices on the Plan board: colour-blind mode (#1372).';
comment on table plan_board.files is 'The images people put on a Plan card from its description''s editor (#1373), pasted, dropped or chosen, which the description names by address; the card''s attachments (#1375) are its files too.';
comment on table plan_board.companies is 'The Companies that have Plan boards, by id alone, so the Add-on''s reminder loop visits each in a transaction that names it (#1372).';
comment on table plan_board.members is 'Who is on each Plan board and their role on it, Admin, Member or Observer (#1370): who may see and change a board, about people (ADR 0045).';
comment on table plan_board.invite_links is 'A Plan board''s invite link and the role it gives whoever joins by it (#1370): who may come onto a board.';
comment on table plan_board.join_requests is 'Members of the Company who asked to be on a Plan board, until one of its Admins answers (#1370).';
comment on table plan_board.guest_invitations is 'The board and role a Guest link of gtmworks''s was made for, kept until the Guest who claims it lands on that board (#1371).';
comment on table plan_board.board_stars is 'Which Plan boards each person starred (#1381), their own, so their starred boards come first in their list of boards.';
comment on table plan_board.board_watchers is 'Who watches a Plan board, each person their own (#1381), for the notifications they are sent about it.';
comment on table plan_board.attachments is 'The files and links people attach to a Plan card, with who attached each and when (#1375); a file''s bytes are in the install''s storage, under the Company.';
comment on table plan_board.sticker_uploads is 'The stickers a person uploaded to place on Plan cards, theirs alone to place and delete (#1375); the image is in the install''s storage, under the Company.';
comment on table plan_board.card_stickers is 'The stickers people placed on a Plan card''s front, where each stands and how it is turned, and who placed it (#1375).';
comment on table plan_board.checklists is 'A Plan card''s checklists, named and ordered by the people who use them (#1374).';
comment on table plan_board.checklist_items is 'The items of a Plan card''s checklist, in order, each ticked or not, with its own member and due date, set by people (#1374).';
comment on table plan_board.item_reminders is 'Each reminder of a Plan checklist item''s due date that came due, once per due date, with the people it is for (#1374), recorded until notifications (#1377) deliver it.';
comment on table plan_board.focus_blocks is 'A person''s focus time on their own Planner: a block of their time for a Plan card, a checklist item or a title of their own, theirs alone (#1394).';
comment on table plan_board.collections is 'The Company''s board collections: a name its Members group Plan boards under, with who made it (#1383).';
comment on table plan_board.collection_boards is 'Which Plan boards are in each board collection, and who put each there (#1383).';
comment on table plan_board.calendar_links is 'Each person''s own calendar link to a Plan board (#1383): who and which board, its id named in the link with a mark of the install''s gate key, so the row alone opens nothing.';
comment on table plan_board.notifications is 'What reaches a person about what someone else did on a Plan board they read, a mention, being put on a card, a change of a card they follow, a due date coming, and whether they read it (#1377): who is told what, about people (ADR 0045).';
comment on table plan_board.push_subscriptions is 'The browsers a person allowed to show their Plan board notifications on their desktop or phone, by the browser''s own push, and the language they allowed it in (#1377).';
