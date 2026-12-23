'use client';
import { BackendPick } from './settings-backend-pick';

// Settings › Tools' "Web search uses" (#3707, the Tools and safety slice; design-reference-layout/app/settings-engine.js):
// what every Agent searches the web with, applied to every Agent at once and never stored (lib/web-search.mjs). A backend
// appears here once its key is given in the group below, or when it needs none.
export const WebSearchUses=({company,asked}:{company:string,asked:number})=><BackendPick company={company} asked={asked} part="webSearch" route="/api/web-search" id="ws" words="webSearch"/>;

// Settings › Tools' "Videos are made with" (#3707, the Models slice): what every Agent makes videos with, applied to every
// Agent at once and never stored (lib/video-provider.mjs). A backend appears here once its key is given in the group below.
export const VideosMadeWith=({company,asked}:{company:string,asked:number})=><BackendPick company={company} asked={asked} part="videoBackend" route="/api/video-provider" id="vb" words="videoBackend"/>;
