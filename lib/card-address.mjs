/** A Card's own address: it opens over the board (#835). `board` is named when the Card is opened from a place that reads
 * every board (#3338), so it opens on its own board and not the one this browser chose.
 * @param {string} slug @param {string} id @param {string} [board] */
export const cardAddress=(slug,id,board)=>`/c/${slug}/work/kanban?card=${encodeURIComponent(id)}${board?`&board=${encodeURIComponent(board)}`:''}`;
/** A Kanban board's own address (#5171), which names it, so that each board has its tab and a copied link opens the same one.
 * @param {string} slug @param {string} board */
export const boardAddress=(slug,board)=>`/c/${slug}/work/kanban?board=${encodeURIComponent(board)}`;
