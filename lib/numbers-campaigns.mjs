import { throughEngine } from './numbers-spend.mjs';
import { campaignTable } from './numbers-table.mjs';

// The Company's campaigns for Numbers (#4200): each one's spend from its Meta Ads app beside its leads and sales from its Odoo
// app, asked of its own Engine as its ad spend is (numbers-spend.mjs) and joined by exact name (numbers-table.mjs). Who may ask
// is the routes' (app/api/numbers/campaigns), from lib/route-permissions.mjs.

/** @param {any} db @param {{company:string,days:7|30,zone?:string}} asked @returns {Promise<import('./numbers-table.mjs').CampaignTable>} */
export const readCompanyCampaigns=(db,{company,days,zone})=>throughEngine(db,company,async(main,profiles)=>campaignTable(...await Promise.all([
 main.ads.campaigns({profiles,days,zone}),main.sales.campaigns({profiles,days,zone})])));
/** @param {any} db @param {{company:string,days:7|30,campaign:string,zone?:string}} asked @returns {Promise<import('./engine/ad-spend.mjs').CampaignAds>} */
export const readCompanyCampaignAds=(db,{company,days,campaign,zone})=>throughEngine(db,company,(main,profiles)=>main.ads.campaignAds({profiles,days,campaign,zone}));
