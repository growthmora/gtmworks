// Apart from what a notification says (note-words.js), as gtmworks's bell loads those words only once it is opened.
/**
 * The address a notification opens under the Plan board: its card's, at the comment it is about (comments.js), which on a
 * phone is some screens below the card's top; or its board's.
 * @param {{board:{id:string},card:{id:string}|null,about?:Record<string,any>}} note
 */
export const notePath = note => note.card ? `c/${note.card.id}${/^[0-9a-f-]{36}$/i.test(note.about?.comment ?? '') ? `#comment-${note.about?.comment}` : ''}` : `b/${note.board.id}`;
