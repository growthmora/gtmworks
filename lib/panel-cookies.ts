// The cookies that keep the side panel folded or open (#3701): one for the Work pages, folded unless the person opened it,
// and one for every other page, open unless they folded it. The Shell reads them to draw the first frame (app/shell.tsx),
// and the frame writes them when the panel is toggled (app/frame.tsx).
export const panelCookies={rest:'gw-panel',work:'gw-panel-work'} as const;
