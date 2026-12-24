// The cookies that keep the side panel as the person left it on this device: folded or open (#3701), one for the Work pages,
// folded unless the person opened it, and one for every other page, open unless they folded it; and `width`, how wide they
// dragged it (#4436). The Shell reads them to draw the first frame (app/shell.tsx), so a reload moves nothing, and the frame
// writes them when the person changes one (app/frame.tsx).
// `details` keeps the Agent's details beside a chat as the person left it (#4171), one choice for every chat, open by default;
// app/details-panel.tsx writes it.
export const panelCookies={rest:'gw-panel',work:'gw-panel-work',width:'gw-panel-width',details:'gw-details'} as const;
/** How narrow and how wide the panel's edge drags it, in px, and how wide it is on a wide window until it is dragged: the
 * tokens gw-panel-w, gw-panel-most-w and gw-panel-wide-w, which app/shell/frame.css lays it out by. */
export const panelWidths={least:248,most:420,wide:300} as const;
export const withinPanel=(width:number)=>Math.round(Math.max(panelWidths.least,Math.min(panelWidths.most,width)));
/** The width a cookie keeps, or null when it keeps none. */
export const keptPanelWidth=(value:string|undefined)=>/^\d{1,4}$/.test(value??'')?withinPanel(Number(value)):null;
