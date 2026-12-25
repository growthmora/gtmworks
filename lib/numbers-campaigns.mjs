import { throughEngine } from './numbers-spend.mjs';
import { campaignTable } from './numbers-table.mjs';

// The Company's campaigns for Numbers (#4200): each one's spend from its Meta Ads app beside its leads and sales from its Odoo
// app and its visits from its Google Analytics app (#5160), asked of its own Engine as its ad spend is (numbers-spend.mjs) and
// joined in numbers-table.mjs. Who may ask is the routes' (app/api/numbers/campaigns and property), from
// lib/route-permissions.mjs.

/** How long the visits are waited for once the spend and the sales are in (ms): a test shortens it. A slower Google Analytics
 * leaves its own columns unread, not the table empty; the Engine keeps what it reads meanwhile, for the next ask. */
export const visitsWait={ms:10_000};
/** @param {any} db @param {{company:string,days:7|30,zone?:string}} asked @returns {Promise<import('./numbers-table.mjs').CampaignTable>} */
export const readCompanyCampaigns=(db,{company,days,zone})=>throughEngine(db,company,async(main,profiles)=>{
 const visits=main.analytics.campaigns({profiles,days,zone});
 const [spend,sales]=await Promise.all([main.ads.campaigns({profiles,days,zone}),main.sales.campaigns({profiles,days,zone})]);
 /** @type {ReturnType<typeof setTimeout>|undefined} */ let timer;
 const late=new Promise(resolve=>{ timer=setTimeout(resolve,visitsWait.ms,{state:'unread'}); });
 return campaignTable(spend,sales,await Promise.race([visits,late]).finally(()=>clearTimeout(timer)));
});
/** @param {any} db @param {{company:string,days:7|30,campaign:string,zone?:string}} asked @returns {Promise<import('./engine/ad-spend.mjs').CampaignAds>} */
export const readCompanyCampaignAds=(db,{company,days,campaign,zone})=>throughEngine(db,company,(main,profiles)=>main.ads.campaignAds({profiles,days,campaign,zone}));
/** @param {any} db @param {{company:string}} asked @returns {Promise<import('./engine/visits.mjs').Properties>} */
export const readCompanyProperties=(db,{company})=>throughEngine(db,company,(main,profiles)=>main.analytics.properties({profiles}));
/** @param {any} db @param {{company:string,property:string}} asked @returns {Promise<{state:'saved'|'unknown'|'no_app'|'unread'|'older'}>} */
export const pickCompanyProperty=(db,{company,property})=>throughEngine(db,company,(main,profiles)=>main.analytics.pick({profiles,property}));
