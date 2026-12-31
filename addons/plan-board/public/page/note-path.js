// Apart from what a notification says (note-words.js), as gtmworks's bell loads those words only once it is opened.
/**
 * A comment's address under the Plan board, as every link to it is given (#5006): its id is in the query, which a server
 * is told, so sign-in comes back to it. The page inside gtmworks's frame has it as `#comment-<id>` (plan-frame.tsx).
 * @param {string} card @param {string} comment
 */
export const commentPath = (card, comment) => `c/${card}?comment=${comment}`;
const isId = value => /^[0-9a-f-]{36}$/i.test(value ?? '');
/**
 * The address a notification opens under the Plan board: its card's, at the comment it is about (comments.js), which on a
 * phone is some screens below the card's top; or its board's, with a request to join it open (sharing.js, #5189); or, of
 * content submitted for review, the board's Review content at that piece (content-feed.js, #5809).
 * @param {{kind?:string,board:{id:string},card:{id:string}|null,about?:Record<string,any>}} note
 */
export const notePath = note => note.kind === 'contentSubmitted' ? `b/${note.board.id}/content${isId(note.about?.submission) ? `?piece=${note.about?.submission}` : ''}`
  : !note.card ? `b/${note.board.id}${note.kind === 'joinAsked' ? '?requests' : ''}`
  : isId(note.about?.comment) ? commentPath(note.card.id, note.about?.comment) : `c/${note.card.id}`;
