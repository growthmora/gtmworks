import * as webhooks from '../webhooks.mjs';
import * as quickCommands from '../quick-commands.mjs';
import * as engineOps from '../engine-ops.mjs';
import * as adSpend from '../ad-spend.mjs';
import * as looks from '../routine-looks.mjs';
import { readRoutinePrints } from '../routine-prints.mjs';
import * as routines from '../routines.mjs';
import * as salesReads from '../sales.mjs';
import * as visits from '../visits.mjs';
import * as figures from '../figures.mjs';
import * as charts from '../charts.mjs';
import { readWorkFaults } from '../work-faults.mjs';

// The Engine's surfaces and operations (#3707 closing slice): incoming webhooks that wake this Agent, its alias quick
// commands, and the install owner's Engine logs, host stats, hooks and diagnostic actions. Kept apart from
// lib/engine/handle.mjs, whose capability table stays under the Conversation shape's 600-line bound.
// How a Routine runs beyond its schedule, of the handle's `routines`: its options, where its result may go and the Engine's
// blueprints (#3707), that it runs only when something is new, with what there is to choose from (#4204), and a print of what each runs (#5427).
/** @param {any} c */
export const routineOptions=c=>({
 /** @param {Parameters<typeof routines.setRoutineOptions>[1]} change */ options:change=>routines.setRoutineOptions(c,change),
 targets:()=>routines.readDeliveryTargets(c),
 prints:()=>readRoutinePrints(c),
 blueprints:()=>routines.readBlueprints(c),
 /** @param {Parameters<typeof routines.instantiateBlueprint>[1]} use */ fromBlueprint:use=>routines.instantiateBlueprint(c,use),
 /** @param {{id:string,look:any}} change */ look:change=>routines.setRoutineLook(c,change),
 /** @param {Parameters<typeof routines.setRoutineStarts>[1]} change */ startAfter:change=>routines.setRoutineStarts(c,change),
 /** @param {{source:string}} asked */ lookKinds:asked=>looks.readLookKinds(c,asked),
 /** @param {{source:string,kind:string}} asked */ lookFields:asked=>looks.readLookFields(c,asked),
});
/** @param {any} c */
export function surfaceCapabilities(c) {
 return {
  // Incoming webhooks that wake this Agent (#3707): the Engine's own webhook routes on its profile, and
  // gtmworks's plugin, which makes the Engine's one listener answer for them (#4203).
  webhooks:{
   read:()=>webhooks.readWebhooks(c),
   /** @param {{name:string,events:string[],prompt:string,description?:string}} input */ create:input=>webhooks.createWebhook(c,input),
   /** @param {{name:string,enabled:boolean}} change */ toggle:change=>webhooks.toggleWebhook(c,change.name,change.enabled),
   /** @param {string} name */ remove:name=>webhooks.removeWebhook(c,name),
   // An outside system's event, passed to the Engine's webhook listener as it came (#4203, lib/agent-events.mjs).
   /** @param {{name:string,headers:Record<string,string>,body:Uint8Array}} event */ deliver:event=>webhooks.deliverEvent(c,event),
  },
  // An Agent's quick commands (#3707 closing slice): aliases only, kept in the Engine profile's own config.
  quickCommands:{
   read:()=>quickCommands.readQuickCommands(c),
   /** @param {{name:string,target:string}} input */ add:input=>quickCommands.addQuickCommand(c,input),
   /** @param {string} name */ remove:name=>quickCommands.removeQuickCommand(c,name),
  },
  // What the Company's ad accounts spent, read from its Meta Ads app with no model (#4198): asked on its main profile.
  ads:{
   /** @param {{profiles:string[],days:7|30,fresh?:boolean,zone?:string}} asked */ spend:asked=>adSpend.readAdSpend(c,asked),
   /** @param {{profiles:string[],days:7|30,zone?:string}} asked */ campaigns:asked=>adSpend.readAdCampaigns(c,asked),
   /** @param {{profiles:string[],days:7|30,campaign:string,zone?:string}} asked */ campaignAds:asked=>adSpend.readCampaignAds(c,asked),
   /** @param {{profiles:string[]}} asked */ accounts:asked=>adSpend.readAdAccounts(c,asked),
   /** @param {{profiles:string[],accounts:string[]}} asked */ pick:asked=>adSpend.pickAdAccounts(c,asked),
   /** @param {{profiles:string[],days:7|30,zone?:string}} asked */ charts:asked=>charts.readSpendCharts(c,asked),
  },
  // What the Company sold and the leads it got, and the rule they are counted by, from its Odoo app (#4199).
  sales:{
   /** @param {{profiles:string[],days:7|30,fresh?:boolean,zone?:string}} asked */ read:asked=>salesReads.readSales(c,asked),
   /** @param {{profiles:string[],days:7|30,zone?:string}} asked */ campaigns:asked=>salesReads.readSalesCampaigns(c,asked),
   /** @param {{profiles:string[],rule:import('../sales.mjs').SalesRule,zone?:string}} asked */ rule:asked=>salesReads.saveSalesRule(c,asked),
   /** @param {{profiles:string[],days:7|30,zone?:string}} asked */ charts:asked=>charts.readSalesCharts(c,asked),
  },
  // Its campaigns' visits and started checkouts, and which property is its own, from its Google Analytics app (#5160).
  analytics:{
   /** @param {{profiles:string[],days:7|30,zone?:string}} asked */ campaigns:asked=>visits.readCampaignVisits(c,asked),
   /** @param {{profiles:string[]}} asked */ properties:asked=>visits.readProperties(c,asked),
   /** @param {{profiles:string[],property:string}} asked */ pick:asked=>visits.pickProperty(c,asked),
  },
  // Its Saved figures and its Targets (#5940): what the page shows, what an Agent asks or does, and what an Administrator presses.
  figures:{
   /** @param {{profiles:string[],fresh?:string,zone?:string}} asked */ read:asked=>figures.readFigures(c,asked),
   /** @param {{profiles:string[],by:string,ask:Record<string,unknown>}} asked */ agent:asked=>figures.askAsAgent(c,asked),
   /** @param {{profiles:string[],press:string,act:import('../figures.mjs').Press,zone?:string}} asked */ press:asked=>figures.pressFigure(c,asked),
  },
  // What stands failed in the work of these profiles (#4440): Apps, Routines and outside requests, in one call.
  work:{
   /** @param {Record<string,string[]>} asked */ faults:asked=>readWorkFaults(c,asked),
  },
  // The Engine's own operations (#3707 closing slice): its logs, host stats, hooks and diagnostic actions.
  ops:{
   /** @param {{file?:string,level?:string,lines?:number}} [asked] */ logs:asked=>engineOps.readEngineLogs(c,asked),
   system:()=>engineOps.readEngineSystem(c),
   hooks:()=>engineOps.readEngineHooks(c),
   /** @param {'doctor'|'audit'|'prompt'} action */ action:action=>engineOps.runEngineAction(c,action),
  },
 };
}
