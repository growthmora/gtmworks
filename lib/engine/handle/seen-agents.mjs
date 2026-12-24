import { isUuid } from '../../uuid.mjs';
import { once } from '../../shared-reads.mjs';

/**
 * The Agents the reader sees in a Company, each with the profile it runs on, as the database answers for the reader's
 * own session (company_app_agents): an Agent hidden from them is not among them. Null when the database does not answer.
 * This is the one place the question is asked.
 * @param {any} db the reader's session @param {string} company
 * @returns {Promise<{agent:string,name:string,profile:string,main?:boolean,own?:boolean,connection?:string,[field:string]:unknown}[]|null>}
 */
export async function seenAgents(db,company) {
 if(!isUuid(company)) return null;
 const {data,error}=await once(db,`agents:${company}`,async()=>await db.rpc('company_app_agents',{c:company}));
 return error||!Array.isArray(data)?null:data.filter(row=>typeof row?.agent==='string');
}
