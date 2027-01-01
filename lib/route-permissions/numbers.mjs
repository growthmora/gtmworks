export const numbers = {
  routes: {
    // A whole screen (#5781, ADR 0115): its read decides who is answered what, as its page does.
    'app/api/screens/numbers/route.ts': { GET: 'public' },
    // Numbers' ad spend (#4198), read from the Company's Meta Ads app: money, so an Administrator's and a Manager's alone. Which
    // ad accounts are the Company's is an Administrator's to pick, and the App's list of them, which may name other
    // businesses the sign-in sees, an Administrator's to read.
    'app/api/numbers/spend/route.ts': { GET: 'manager' },
    'app/api/numbers/accounts/route.ts': { GET: 'owner', POST: 'owner' },
    // Its leads, sales and revenue (#4199), from the Company's Odoo app: read as the spend is. What counts as a sale and as a
    // lead is an Administrator's to set.
    'app/api/numbers/sales/route.ts': { GET: 'manager', POST: 'owner' },
    // The same spend, leads and sales by day and by channel (#4201): read as the figures are.
    'app/api/numbers/charts/route.ts': { GET: 'manager' },
    // The campaigns table and a campaign's ads (#4200), from the same two Apps: money, so read as the spend is.
    'app/api/numbers/campaigns/route.ts': { GET: 'manager' },
    'app/api/numbers/campaigns/ads/route.ts': { GET: 'manager' },
    // Which Google Analytics property the campaigns' visits are read from (#5160): an Administrator's, as the ad accounts are.
    'app/api/numbers/property/route.ts': { GET: 'owner', POST: 'owner' },
    // The Company's Saved figures and its Targets (#5940): money, so read as the spend is. What makes a figure count, its Target and who
    // looks after it is an Administrator's press. The same figures for an Agent's tool, which only reads, proposes, checks and doubts.
    'app/api/numbers/figures/route.ts': { GET: 'manager', POST: 'owner' },
    'app/api/agent-figures/route.ts': { POST: 'companyKey' },
    // How the Company lays out those figures' tiles (#4202): for the same people, who alone see them.
    'app/api/numbers/layout/route.ts': { POST: 'manager' },
  },
};
