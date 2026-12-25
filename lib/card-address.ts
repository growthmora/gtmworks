/** A Card's own address: it opens over the board (#835). `board` is named when the Card is opened from a place that reads
 * every board (#3338), so it opens on its own board and not the one this browser chose. */
export const cardAddress=(slug:string,id:string,board?:string)=>`/c/${slug}/work/kanban?card=${encodeURIComponent(id)}${board?`&board=${encodeURIComponent(board)}`:''}`;
/** A Kanban board's own address (#5171), which names it, so that each board has its tab and a copied link opens the same one. */
export const boardAddress=(slug:string,board:string)=>`/c/${slug}/work/kanban?board=${encodeURIComponent(board)}`;
