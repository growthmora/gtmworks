import { throughEngine } from './numbers-spend.mjs';

// The Company's spend, leads and sales by day and by channel for Numbers (#4201), asked of its own Engine as its figures are
// (numbers-spend.mjs). Who may ask is the route's (app/api/numbers/charts), from lib/route-permissions.mjs.

/** @param {any} db @param {{company:string,of:'spend'|'sales',days:7|30,zone?:string}} asked @returns {Promise<import('./engine/charts.mjs').Charts>} */
export const readCompanyCharts=(db,{company,of,days,zone})=>throughEngine(db,company,(main,profiles)=>of==='spend'?main.ads.charts({profiles,days,zone}):main.sales.charts({profiles,days,zone}));
