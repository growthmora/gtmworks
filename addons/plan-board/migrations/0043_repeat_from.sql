-- #4178: the due date a card's repeat was set on (dates.mjs nextDue), whose day of the month and time of day each later due
-- date goes back to: a card of the 31st is due on 28 February and then on 31 March again. Empty for a repeat set before
-- this column, which counts from the due date the card has.
alter table plan_board.cards add column repeat_from timestamptz;
