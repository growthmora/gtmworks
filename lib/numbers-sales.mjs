import { throughEngine } from './numbers-spend.mjs';

// The Company's leads, sales and revenue for Numbers, and the rule they are counted by (#4199), asked of its own Engine as
// its ad spend is (numbers-spend.mjs). Who may ask is the route's (app/api/numbers/sales), from lib/route-permissions.mjs.

/** @param {any} db @param {{company:string,days:7|30,fresh?:boolean,zone?:string}} asked @returns {Promise<import('./engine/sales.mjs').SalesRead>} */
export const readCompanySales=(db,{company,days,fresh,zone})=>throughEngine(db,company,(main,profiles)=>main.sales.read({profiles,days,fresh,zone}));
/** @param {any} db @param {{company:string,rule:import('./engine/sales.mjs').SalesRule,was?:import('./engine/sales.mjs').SalesRule,zone?:string}} asked @returns {Promise<import('./engine/sales.mjs').RuleSaved>} */
export const saveCompanySalesRule=(db,{company,rule,was,zone})=>throughEngine(db,company,(main,profiles)=>main.sales.rule({profiles,rule,was,zone}));
