-- A Plan card's cover from the install's photo library (#1775, spec #1365 story 46): the photo gtmworks's gate read from
-- the library with the install owner's key, as contract.mjs photoOf keeps it, with whom it is by. It is one of the card's
-- image attachments, a colour of the board's (0011_attachments.sql) or a photo, never two of them.
alter table plan_board.cards
 add column cover_photo jsonb check (jsonb_typeof(cover_photo)='object'),
 drop constraint cards_one_cover,
 add constraint cards_one_cover check (num_nonnulls(cover_attachment,cover_colour,cover_photo)<=1);
