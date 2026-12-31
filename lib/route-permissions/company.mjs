export const company = {
  routes: {
    'app/api/company-name/route.ts': { POST: 'owner' },
    // The Company's default thinking level for a new Agent (#3986): only an Administrator, which set_company_default_effort
    // checks again; every Member reads it with the Company's row.
    'app/api/company-effort/route.ts': { POST: 'owner' },
    // The Company's short name, website and description, its logo and its Company-wide AI switch (#3704, Settings › Company): the
    // Owner's alone to change, as its name is; every Member reads the logo. Each database function checks the Owner again.
    'app/api/company-profile/route.ts': { POST: 'owner' },
    'app/api/company-ai/route.ts': { POST: 'owner' },
    'app/api/company-alerts/route.ts': { GET: 'owner', POST: 'owner' },
    'app/api/company-logo/route.ts': { GET: 'viewer', PUT: 'owner', DELETE: 'owner' },
  },
  actions: {
    // First run's one question (#9): only the Company's Owner answers it, once (choose_work_mode checks both again).
    chooseWorkMode: 'owner',
    // A part of the Company knowledge (#27): Owner and Manager; check_company_knowledge and log_company_knowledge check it again.
    saveCompanyKnowledge: 'manager',
    // A Business line (#1157): an Administrator alone; check_business_line and log_business_line check it again.
    makeBusinessLine: 'owner',
    // A Business line's name and description edited (#1159): an Administrator alone, checked again by the same functions.
    editBusinessLine: 'owner',
    // A Business line removed, and the count of its Cards asked first (#1160): an Administrator alone, checked again by
    // check_business_line_removal and log_business_line_removal.
    countBusinessLineCards: 'owner',
    removeBusinessLine: 'owner',
  },
};
