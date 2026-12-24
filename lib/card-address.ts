/** A Card's own address: it opens over the board (#835). `board` is named when the Card is opened from a place that reads
 * every board (#3338), so it opens on its own board and not the one this browser chose. */
export const cardAddress=(slug:string,id:string,board?:string)=>`/c/${slug}/work/kanban?card=${encodeURIComponent(id)}${board?`&board=${encodeURIComponent(board)}`:''}`;
