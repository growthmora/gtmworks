import { companyEngine } from './engine/handle.mjs';

// The Company's ad spend for Numbers (#4198): asked of its own Engine, on its main profile, through its own profiles alone
// (company_engine_target answers no other Company's). A Company whose Engine this install cannot reach is unread, never
// zero. Who may ask is the routes' (app/api/numbers), from lib/route-permissions.mjs.

/** @template T @param {any} db the reader's session @param {string} company @param {(main:any,profiles:string[])=>Promise<T>} work @returns {Promise<T|{state:'unread'}>} */
export async function throughEngine(db,company,work) {
 const target=await companyEngine(company,{reader:db});
 const main=target?.profile?target.on(target.profile):null;
 return main&&target?work(main,target.profiles):{state:'unread'};
}
/** @param {any} db @param {{company:string,days:7|30,fresh?:boolean,zone?:string}} asked @returns {Promise<import('./engine/ad-spend.mjs').AdSpend>} */
export const readCompanyAdSpend=(db,{company,days,fresh,zone})=>throughEngine(db,company,(main,profiles)=>main.ads.spend({profiles,days,fresh,zone}));
/** @param {any} db @param {{company:string}} asked @returns {Promise<import('./engine/ad-spend.mjs').AdAccounts>} */
export const readCompanyAdAccounts=(db,{company})=>throughEngine(db,company,(main,profiles)=>main.ads.accounts({profiles}));
/** @param {any} db @param {{company:string,accounts:string[],was?:string[]}} asked @returns {Promise<{state:'saved'|'unknown'|'no_app'|'unread'|'older'}>} */
export const pickCompanyAdAccounts=(db,{company,accounts,was})=>throughEngine(db,company,(main,profiles)=>main.ads.pick({profiles,accounts,was}));
