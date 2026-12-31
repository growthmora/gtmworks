// The cookies that keep the panels beside a page as the person left them on this device: the side panel folded or open
// (#3701), one for the Work pages, folded unless the person opened it, and one for every other page, open unless they folded
// it. They are read to draw the first frame (app/c/[slug]/frame-read.ts), so a reload moves nothing, and the frame writes them when
// the person changes one (app/frame.tsx).
// `details` keeps the Agent's details beside a chat as the person left it (#4171), one choice for every chat, open by default;
// app/details-panel.tsx writes it.
export const panelCookies={rest:'gw-panel',work:'gw-panel-work',details:'gw-details'} as const;

/** Whether a person has tabs open above the page (#5171), by the person's id, for the Company's own pages: the tabs are the browser's
 * alone (app/chat-tabs-store.ts), and the server draws the strip's place from it on a page that is neither a chat nor a board, so nothing
 * moves as they are read. */
export const tabsCookie='gw-tabs';

/** The panels a person drags to a width (#4436, #5146), each with the cookie that keeps it, the property the stylesheets lay
 * it out by, how narrow and how wide its edge drags it, in px, and its own width until it is dragged. `side`: the side panel;
 * `details`: the Agent's details; `beside`: a whiteboard or a page the Agent made, beside the chat, which leaves the chat as
 * much as its own least and so has no most of its own, and is three parts of five until dragged, so its `own` is only what its edge says before it is measured; `dock`: Lead's dock. The least, the most and the own width are tokens
 * (DESIGN.md), which app/shell/frame.css and app/conversation/turn-cards.css use. */
export const panelParts={
 side:{cookie:'gw-panel-width',property:'--gw-panel-kept',least:248,most:420,own:300},
 details:{cookie:'gw-details-width',property:'--gw-details-kept',least:264,most:480,own:320},
 beside:{cookie:'gw-beside-width',property:'--gw-beside-kept',least:360,most:null,own:360},
 dock:{cookie:'gw-dock-width',property:'--gw-dock-kept',least:320,most:640,own:360},
} as const;
export type PanelPart=keyof typeof panelParts;
/** The width each panel is dragged to, null for its own. */
export type PanelWidths=Record<PanelPart,number|null>;
export const partNames=Object.keys(panelParts) as PanelPart[];
export const ownWidths:PanelWidths={side:null,details:null,beside:null,dock:null};
export const withinPart=(part:PanelPart,width:number)=>Math.round(Math.max(panelParts[part].least,Math.min(panelParts[part].most??9999,width)));
/** The widths the cookies keep, by a cookie's name; null where one keeps none. */
export const keptWidths=(read:(name:string)=>string|undefined)=>Object.fromEntries(partNames.map(part=>{ const value=read(panelParts[part].cookie)??''; return [part,/^\d{1,4}$/.test(value)?withinPart(part,Number(value)):null]; })) as PanelWidths;
