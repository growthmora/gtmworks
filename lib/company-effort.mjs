import { companyEffortOf } from './engine-effort.mjs';

// The Company's default thinking level for a new Agent (#3986, ADR 0073): gtmworks keeps it on the Company's row because
// the Engine has no setting that gives a new profile a level. Every Member reads it (the Company's row); the Owner alone
// changes it through public.set_company_default_effort (app/api/company-effort). The Owner mark of the main Agent's
// Conversation and the settings screen read it here, and a new Agent's profile is given it when it is made.
/** The Company's default level, or null when its row could not be read. @param {any} db @param {string} company */
export async function readCompanyEffort(db,company) {
 try {
  const {data,error}=await db.from('companies').select('default_effort').eq('id',company).maybeSingle();
  return error||!data?null:companyEffortOf(data.default_effort);
 } catch { return null; }
}
